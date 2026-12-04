import { FunctionCallingConfigMode, GoogleGenAI, type Content, type FunctionCall, type Part } from "@google/genai";
import { config } from "../config";
import { executeTool, toolDeclarations } from "./tools";
import { SYSTEM_PROMPT } from "./prompt";

export interface AgentContext {
  callSid: string;
  from: string;
}

export interface TurnCallbacks {
  /** Called for every streamed token the caller should hear. */
  onToken: (token: string) => void;
  /** Called after each tool the agent executed, with its result. */
  onToolCall: (name: string, args: unknown, result: unknown) => void;
}

const MAX_TOOL_ROUNDS = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One agent per call. Holds the conversation history and runs the
 * Gemini streaming + tool-calling loop for each caller utterance.
 *
 * Interrupt handling: abort() stops the current generation. The history keeps
 * only what was actually spoken, so the next turn stays consistent.
 */
export class Agent {
  private ai: GoogleGenAI | null = null;
  private contents: Content[] = [];
  private aborted = false;
  private siteId?: string;

  constructor(private ctx: AgentContext) {
    if (!config.mockAgent && config.geminiApiKey) {
      this.ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
    }
  }

  abort(): void {
    this.aborted = true;
  }

  getSiteId(): string | undefined {
    return this.siteId;
  }

  /** Record a line the agent already spoke (e.g. the opening question). */
  addModelText(text: string): void {
    this.contents.push({ role: "model", parts: [{ text }] });
  }

  /** Handle one caller utterance. Returns everything the agent spoke this turn. */
  async handleUserText(text: string, cbs: TurnCallbacks): Promise<string> {
    this.aborted = false;
    this.contents.push({ role: "user", parts: [{ text }] });
    if (config.mockAgent || !this.ai) {
      return this.handleMock(text, cbs);
    }
    return this.handleGemini(cbs);
  }

  private async handleGemini(cbs: TurnCallbacks): Promise<string> {
    let spoken = "";
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (this.aborted) break;
      const stream = await this.ai!.models.generateContentStream({
        model: config.geminiModel,
        contents: this.contents,
        config: {
          systemInstruction: SYSTEM_PROMPT,
          tools: [{ functionDeclarations: toolDeclarations }],
          toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
        },
      });

      let turnText = "";
      const calls: FunctionCall[] = [];
      for await (const chunk of stream) {
        if (this.aborted) break;
        const t = chunk.text;
        if (t) {
          turnText += t;
          spoken += t;
          cbs.onToken(t);
        }
        if (chunk.functionCalls && chunk.functionCalls.length > 0) {
          calls.push(...chunk.functionCalls);
        }
      }

      if (this.aborted) {
        // Keep history consistent with what was actually spoken.
        if (turnText) this.contents.push({ role: "model", parts: [{ text: turnText }] });
        return spoken;
      }

      // Tool call with no spoken lead-in: give the caller a quick filler first.
      if (calls.length > 0 && !turnText) {
        turnText = "Got it, building that now.";
        spoken += turnText;
        cbs.onToken(turnText);
      }

      const parts: Part[] = [];
      if (turnText) parts.push({ text: turnText });
      for (const c of calls) parts.push({ functionCall: { name: c.name, args: c.args } });
      if (parts.length > 0) this.contents.push({ role: "model", parts });

      if (calls.length === 0) return spoken;

      const fnParts: Part[] = [];
      for (const c of calls) {
        if (this.aborted) break;
        const name = c.name || "";
        const args = (c.args || {}) as Record<string, unknown>;
        const result = await executeTool(name, args, this.ctx);
        if (name === "create_site" && result.ok) {
          const data = result.data as { siteId?: string } | undefined;
          if (data?.siteId) this.siteId = data.siteId;
        }
        cbs.onToolCall(name, args, result);
        fnParts.push({ functionResponse: { name, response: { result: JSON.stringify(result) } } });
      }
      if (this.aborted) return spoken;
      this.contents.push({ role: "function", parts: fnParts });
      // Loop: the model now replies to the tool results with spoken text.
    }
    return spoken;
  }

  /**
   * Rule-based stand-in for Gemini (MOCK_AGENT=true). Exercises the same tool
   * path so the test script works without an API key or a real phone call.
   */
  private async handleMock(text: string, cbs: TurnCallbacks): Promise<string> {
    const lower = text.toLowerCase();
    const toolCalls: { name: string; args: Record<string, unknown> }[] = [];
    let reply: string;

    if (!this.siteId) {
      const nameMatch = text.match(/(?:business is called|called|named)\s+([A-Z][\w'&-]*(?:\s+[A-Z][\w'&-]*)*)/);
      const name = (nameMatch?.[1] || "Sunny Bakery").trim();
      const bakery = /(bread|cake|bakery)/i.test(text);
      const locMatch = text.match(/\bin\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
      toolCalls.push({
        name: "create_site",
        args: {
          businessName: name,
          tagline: bakery ? "Fresh bread and cakes, baked daily." : "Local, friendly, and made with care.",
          description: bakery
            ? `${name} is a local bakery serving fresh bread and cakes.`
            : `${name} is a local business.`,
          services: bakery
            ? [
                { name: "Fresh Bread", description: "Baked every morning." },
                { name: "Cakes", description: "Made to order for any occasion." },
              ]
            : [{ name: "Signature service", description: "Our most popular offering." }],
          contact: locMatch ? { address: locMatch[1] } : {},
          colorTheme: "ocean",
        },
      });
      reply = `Love it. I'm building the first version of the ${name} website now.`;
    } else if (/(blue|ocean)/.test(lower) || /menu/.test(lower)) {
      if (/(blue|ocean)/.test(lower)) {
        toolCalls.push({ name: "update_site", args: { siteId: this.siteId, changes: { colorTheme: "ocean" } } });
      }
      if (/menu/.test(lower)) {
        toolCalls.push({
          name: "update_site",
          args: {
            siteId: this.siteId,
            changes: {
              addSections: [
                { type: "menu", title: "Menu", items: [{ name: "Sourdough", description: "Fresh daily.", price: "$5" }] },
              ],
            },
          },
        });
      }
      reply = "Done. I switched it to the blue ocean theme and added a menu section with sourdough.";
    } else if (/(text|sms|preview|link|send)/.test(lower)) {
      toolCalls.push({ name: "send_preview_sms", args: { siteId: this.siteId } });
      reply = "Sent. Check your phone for the preview link.";
    } else if (/(headline|title)/.test(lower)) {
      toolCalls.push({
        name: "update_site",
        args: { siteId: this.siteId, changes: { headline: "Fresh from the oven, every morning." } },
      });
      reply = "Headline updated.";
    } else {
      reply = "Got it. What would you like to change next?";
    }

    for (const tc of toolCalls) {
      if (this.aborted) break;
      const result = await executeTool(tc.name, tc.args, this.ctx);
      if (tc.name === "create_site" && result.ok) {
        const data = result.data as { siteId?: string } | undefined;
        if (data?.siteId) this.siteId = data.siteId;
      }
      cbs.onToolCall(tc.name, tc.args, result);
    }
    if (this.aborted) return "";

    // Stream the reply in small chunks to simulate token streaming.
    // On interrupt, return only what was actually spoken so far.
    let spokenSoFar = "";
    for (const token of reply.split(/(?<=\s)/)) {
      if (this.aborted) break;
      spokenSoFar += token;
      cbs.onToken(token);
      await sleep(30);
    }
    if (!this.aborted) this.contents.push({ role: "model", parts: [{ text: reply }] });
    return spokenSoFar;
  }
}
