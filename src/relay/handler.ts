import type { WebSocket } from "ws";
import { Agent } from "../agent/gemini";
import { store } from "../store";
import { notifyCallEvent } from "../routes/dashboard";

interface SetupMsg {
  type: "setup";
  sessionId?: string;
  callSid: string;
  from: string;
  to: string;
  forwardedFrom?: string;
  customParameters?: Record<string, string>;
}

interface PromptMsg {
  type: "prompt";
  voicePrompt: string;
  lang?: string;
  last?: boolean;
}

interface InterruptMsg {
  type: "interrupt";
  utteranceUntilInterrupt?: string;
}

interface DtmfMsg {
  type: "dtmf";
  digit: string;
}

/**
 * One ConversationRelay WebSocket connection = one phone call.
 * Twilio sends: setup, prompt (transcribed speech), interrupt, dtmf, error.
 * We send back: text tokens ({ type: "text", token, last }).
 */
export function handleRelayConnection(ws: WebSocket): void {
  let callSid = "";
  let from = "";
  let agent: Agent | null = null;
  let turnRunning = false;
  let currentCancel: (() => void) | null = null;

  const sendText = (token: string, last: boolean): void => {
    if (ws.readyState !== ws.OPEN) return;
    ws.send(JSON.stringify({ type: "text", token, last }));
  };

  const recordCaller = (text: string): void => {
    const call = store.getCall(callSid);
    if (!call) return;
    call.transcript.push({ role: "caller", text, at: new Date().toISOString() });
    store.saveCall(call);
    notifyCallEvent({ callSid, kind: "transcript", role: "caller", text });
  };

  const recordAgent = (text: string): void => {
    if (!text) return;
    const call = store.getCall(callSid);
    if (!call) return;
    call.transcript.push({ role: "agent", text, at: new Date().toISOString() });
    store.saveCall(call);
    notifyCallEvent({ callSid, kind: "transcript", role: "agent", text });
  };

  const recordTool = (name: string, args: unknown, result: unknown): void => {
    const call = store.getCall(callSid);
    if (!call) return;
    call.toolCalls.push({ name, args, result, at: new Date().toISOString() });
    store.saveCall(call);
    notifyCallEvent({ callSid, kind: "tool-call", name, args, result });
  };

  ws.on("message", async (raw) => {
    let msg: { type?: string } & Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as typeof msg;
    } catch {
      return;
    }

    if (msg.type === "setup") {
      const s = msg as unknown as SetupMsg;
      callSid = s.callSid || `test-${Date.now()}`;
      from = s.from || "";
      store.newCall(callSid, from, s.to || "");
      agent = new Agent({ callSid, from });
      notifyCallEvent({ callSid, kind: "started", from, to: s.to || "" });
      console.log(`[relay] call started ${callSid} from ${from}`);
      // Opening question — the welcomeGreeting in TwiML already said hello.
      const opening = "To start, what's the name of your business, and what do you sell?";
      agent.addModelText(opening);
      sendText(opening, true);
      recordAgent(opening);
      return;
    }

    if (msg.type === "prompt") {
      const p = msg as unknown as PromptMsg;
      if (p.last === false) return; // interim transcript — wait for the final one
      const text = (p.voicePrompt || "").trim();
      if (!text || !agent) return;
      if (turnRunning) {
        console.log(`[relay ${callSid}] prompt while a turn is running, ignored: ${text}`);
        return;
      }
      turnRunning = true;
      recordCaller(text);
      // Hold back the last token so it can be sent with last:true.
      let pending: string | null = null;
      let cancelled = false;
      currentCancel = () => {
        cancelled = true;
      };
      try {
        const spoken = await agent.handleUserText(text, {
          onToken: (t) => {
            if (pending !== null) sendText(pending, false);
            pending = t;
          },
          onToolCall: (name, args, result) => recordTool(name, args, result),
        });
        // Close the utterance with the last token (unless the caller interrupted).
        if (!cancelled && pending !== null) sendText(pending, true);
        recordAgent(spoken);
      } catch (e) {
        console.error(`[relay ${callSid}] turn failed:`, e);
        const fallback = "Sorry, something went wrong on my side. Could you say that again?";
        if (!cancelled) sendText(fallback, true);
        recordAgent(fallback);
      } finally {
        currentCancel = null;
        turnRunning = false;
      }
      return;
    }

    if (msg.type === "interrupt") {
      const m = msg as unknown as InterruptMsg;
      console.log(`[relay ${callSid}] interrupted${m.utteranceUntilInterrupt ? `: "${m.utteranceUntilInterrupt}"` : ""}`);
      agent?.abort();
      currentCancel?.();
      return;
    }

    if (msg.type === "dtmf") {
      const m = msg as unknown as DtmfMsg;
      console.log(`[relay ${callSid}] dtmf: ${m.digit}`);
      return;
    }

    if (msg.type === "error") {
      console.error(`[relay ${callSid}] error:`, msg.description || msg);
      return;
    }
  });

  ws.on("close", () => {
    const call = store.getCall(callSid);
    if (call && call.status === "active") {
      call.status = "ended";
      call.endedAt = new Date().toISOString();
      store.saveCall(call);
      notifyCallEvent({ callSid, kind: "ended" });
      console.log(`[relay] call ended ${callSid}`);
    }
  });

  ws.on("error", (e) => {
    console.error(`[relay ${callSid}] ws error:`, e);
  });
}
