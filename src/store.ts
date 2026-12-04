import fs from "node:fs";
import path from "node:path";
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

/**
 * Tiny JSON-file store for sites and call sessions.
 * Keeps everything in memory and persists to data/db.json (debounced).
 * Good enough for a hackathon demo; swap for a real DB later.
 */
class Store {
  private sites = new Map<string, SiteData>();
  private calls = new Map<string, CallSession>();
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.load();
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
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const data: DbShape = { sites: [...this.sites.values()], calls: [...this.calls.values()] };
      fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error("[store] failed to persist db.json:", e);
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
