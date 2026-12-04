import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type { SiteData } from "./sites/schema";

/** One entry of a call's transcript (what the caller said / what the agent spoke). */
export interface TranscriptEntry {
  role: "caller" | "agent";
  text: string;
  at: string;
}

/** One tool call the agent made during a call, with its result. */
export interface ToolCallRecord {
  name: string;
  args: unknown;
  result: unknown;
  at: string;
}

/** One phone call session. */
export interface CallSession {
  callSid: string;
  from: string;
  to: string;
  startedAt: string;
  endedAt?: string;
  status: "active" | "ended";
  transcript: TranscriptEntry[];
  toolCalls: ToolCallRecord[];
  siteId?: string;
}

interface DbShape {
  sites: SiteData[];
  calls: CallSession[];
}

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
const DATABASE_URL = process.env.DATABASE_URL || "";

/**
 * Store for sites and call sessions.
 *
 * - When DATABASE_URL is set (Render free PostgreSQL), data lives in Postgres
 *   and survives restarts and redeploys. Render's free tier has an ephemeral
 *   filesystem, so a local file would be wiped on every deploy.
 * - Otherwise (local dev, tests) it uses a JSON file in data/db.json.
 *
 * Reads/writes stay synchronous in-memory; persistence is a debounced
 * write-through, so the rest of the app never awaits the store.
 */
class Store {
  private sites = new Map<string, SiteData>();
  private calls = new Map<string, CallSession>();
  private saveTimer: NodeJS.Timeout | null = null;
  private pool: Pool | null = null;
  private dbReady = false;
  private useDb = DATABASE_URL.length > 0;

  constructor() {
    if (!this.useDb) this.load();
  }

  /** Call once at startup. Loads from Postgres when DATABASE_URL is set. */
  async init(): Promise<void> {
    if (!this.useDb) return;
    try {
      this.pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS sites (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
      );
      await this.pool.query(
        `CREATE TABLE IF NOT EXISTS calls (call_sid TEXT PRIMARY KEY, data JSONB NOT NULL, started_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
      );
      const siteRows = await this.pool.query(`SELECT data FROM sites`);
      for (const row of siteRows.rows as { data: SiteData }[]) this.sites.set(row.data.id, row.data);
      const callRows = await this.pool.query(`SELECT data FROM calls`);
      for (const row of callRows.rows as { data: CallSession }[]) this.calls.set(row.data.callSid, row.data);
      this.dbReady = true;
      console.log(`[store] loaded ${this.sites.size} sites, ${this.calls.size} calls from Postgres`);
    } catch (e) {
      console.error("[store] Postgres init failed — running memory-only (data will not persist):", e);
      this.pool = null;
      this.dbReady = false;
    }
  }

  private load(): void {
    try {
      if (!fs.existsSync(DB_PATH)) return;
      const raw = JSON.parse(fs.readFileSync(DB_PATH, "utf8")) as DbShape;
      for (const s of raw.sites || []) this.sites.set(s.id, s);
      for (const c of raw.calls || []) this.calls.set(c.callSid, c);
    } catch (e) {
      console.error("[store] failed to load db.json:", e);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persist();
    }, 250);
  }

  persist(): void {
    if (this.useDb) {
      if (this.dbReady) this.persistToDb().catch((e) => console.error("[store] failed to persist to Postgres:", e));
      return;
    }
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const data: DbShape = { sites: [...this.sites.values()], calls: [...this.calls.values()] };
      fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error("[store] failed to persist db.json:", e);
    }
  }

  private async persistToDb(): Promise<void> {
    if (!this.pool) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const site of this.sites.values()) {
        await client.query(
          `INSERT INTO sites (id, data, updated_at) VALUES ($1, $2, now())
           ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
          [site.id, JSON.stringify(site)],
        );
      }
      for (const call of this.calls.values()) {
        await client.query(
          `INSERT INTO calls (call_sid, data, started_at) VALUES ($1, $2, $3)
           ON CONFLICT (call_sid) DO UPDATE SET data = EXCLUDED.data`,
          [call.callSid, JSON.stringify(call), call.startedAt],
        );
      }
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  getSite(id: string): SiteData | undefined {
    return this.sites.get(id);
  }

  saveSite(site: SiteData): void {
    site.updatedAt = new Date().toISOString();
    this.sites.set(site.id, site);
    this.scheduleSave();
  }

  listSites(): SiteData[] {
    return [...this.sites.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getCall(callSid: string): CallSession | undefined {
    return this.calls.get(callSid);
  }

  saveCall(call: CallSession): void {
    this.calls.set(call.callSid, call);
    this.scheduleSave();
  }

  listCalls(limit = 20): CallSession[] {
    return [...this.calls.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit);
  }

  newCall(callSid: string, from: string, to: string): CallSession {
    const call: CallSession = {
      callSid,
      from,
      to,
      startedAt: new Date().toISOString(),
      status: "active",
      transcript: [],
      toolCalls: [],
    };
    this.saveCall(call);
    return call;
  }
}

export const store = new Store();
