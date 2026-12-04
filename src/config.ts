import "dotenv/config";

/** All configuration comes from environment variables (see .env.example). */
export const config = {
  port: Number(process.env.PORT || 3000),
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID || "",
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN || "",
  twilioPhoneNumber: process.env.TWILIO_PHONE_NUMBER || "",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, ""),
  /** When true the agent answers from built-in rules instead of calling Gemini (test script). */
  mockAgent: process.env.MOCK_AGENT === "true",
  validateTwilioSignature: process.env.TWILIO_VALIDATE_SIGNATURE !== "false",
};

/** Public origin of this server. `origin` is the request's own origin (ngrok/local fallback). */
export function publicOrigin(origin?: string): string {
  return config.publicBaseUrl || origin || `http://localhost:${config.port}`;
}

/** Public WebSocket URL for ConversationRelay (wss://.../ws). */
export function relayWsUrl(origin?: string): string {
  return publicOrigin(origin).replace(/^http/, "ws") + "/ws";
}

/** Public URL of a site's live preview page. */
export function siteUrl(siteId: string, origin?: string): string {
  return `${publicOrigin(origin)}/site/${siteId}`;
}
