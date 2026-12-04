/**
 * Simulates a full ConversationRelay session over WebSocket — no real phone
 * call, no Twilio, no Gemini key needed (the server runs in MOCK_AGENT mode).
 *
 * Flow: setup → caller describes the bakery → interrupt mid-reply + "make it
 * blue, add a menu" → "text me the preview link" → checks the site was built
 * and updated, and the preview page renders it.
 *
 * Run: npm run test:relay
 */
import { spawn, type ChildProcess } from "node:child_process";
import WebSocket from "ws";

const PORT = Number(process.env.TEST_PORT || 3101);
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/ws`;
const CALL_SID = "CAtest0000000000000000000000000001";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(timeoutMs = 30_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  throw new Error("server did not become healthy in time");
}

interface CheckResult {
  name: string;
  ok: boolean;
  detail?: string;
}

async function main(): Promise<number> {
  const checks: CheckResult[] = [];
  const check = (name: string, ok: boolean, detail?: string) => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  };

  const server: ChildProcess = spawn("npx", ["tsx", "src/server.ts"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), MOCK_AGENT: "true", PUBLIC_BASE_URL: BASE },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (d) => process.stdout.write(`[server] ${d}`));
  server.stderr?.on("data", (d) => process.stderr.write(`[server:err] ${d}`));

  try {
    await waitForHealth();
    check("server starts in MOCK_AGENT mode", true);

    const tokens: string[] = [];
    const ws = new WebSocket(WS_URL);
    await new Promise<void>((resolve, reject) => {
      ws.on("open", () => resolve());
      ws.on("error", (e) => reject(e));
    });
    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString()) as { type?: string; token?: string; last?: boolean };
        if (msg.type === "text" && typeof msg.token === "string") tokens.push(msg.token);
      } catch {
        // ignore non-JSON frames
      }
    });
    const send = (obj: unknown) => ws.send(JSON.stringify(obj));

    // 1. Call setup (what Twilio sends when the call connects).
    send({ type: "setup", sessionId: "test-session-1", callSid: CALL_SID, from: "+15551234567", to: "+15550000000" });
    await sleep(1000);
    check("opening question streamed after setup", tokens.join("").includes("name of your business"));

    // 2. Caller describes the business; interrupt mid-reply to test the abort path.
    send({
      type: "prompt",
      voicePrompt: "Hi, my business is called Sunny Bakery. We sell fresh bread and cakes in Austin, Texas.",
      lang: "en-US",
      last: true,
    });
    await sleep(300);
    send({ type: "interrupt", utteranceUntilInterrupt: "Love it" });
    await sleep(3500);

    // 3. Caller asks for edits.
    send({
      type: "prompt",
      voicePrompt: "Make it blue and add a menu section with sourdough for five dollars.",
      lang: "en-US",
      last: true,
    });
    await sleep(4000);

    // 4. Caller asks for the link.
    send({ type: "prompt", voicePrompt: "Text me the preview link please.", lang: "en-US", last: true });
    await sleep(3000);
    ws.close();

    // 5. Verify the call + site through the dashboard API.
    const callsRes = await fetch(`${BASE}/dashboard/api/calls`);
    const { calls } = (await callsRes.json()) as {
      calls: Array<{
        callSid: string;
        siteId?: string;
        transcript: Array<{ role: string; text: string }>;
        toolCalls: Array<{ name: string; result?: { ok?: boolean } }>;
      }>;
    };
    const call = calls.find((c) => c.callSid === CALL_SID);
    check("call recorded in dashboard API", !!call);
    const siteId = call?.siteId;
    check("site created for the call", !!siteId, siteId ? `/site/${siteId}` : "no siteId");

    const toolNames = (call?.toolCalls || []).map((t) => t.name);
    check("create_site tool ran", toolNames.includes("create_site"));
    check("update_site tool ran", toolNames.includes("update_site"));
    check(
      "send_preview_sms tool ran and ok",
      (call?.toolCalls || []).some((t) => t.name === "send_preview_sms" && t.result?.ok === true),
    );
    const roles = (call?.transcript || []).map((t) => t.role);
    check("transcript has caller + agent turns", roles.includes("caller") && roles.includes("agent"));

    if (siteId) {
      const pageRes = await fetch(`${BASE}/site/${siteId}`);
      const html = await pageRes.text();
      check("preview page loads (200)", pageRes.ok);
      check("preview shows business name", html.includes("Sunny Bakery"));
      check("preview shows menu item + price", html.includes("Sourdough") && html.includes("$5"));
      check("preview has live-update badge", html.includes("Built live on a phone call"));
    }

    check("agent streamed spoken tokens", tokens.length > 0, `${tokens.length} tokens`);
  } catch (e) {
    console.error("Test error:", e);
    check("test ran without errors", false, e instanceof Error ? e.message : String(e));
  } finally {
    server.kill();
  }

  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\n${checks.length - failed}/${checks.length} checks passed.`);
  return failed === 0 ? 0 : 1;
}

main().then((code) => process.exit(code));
