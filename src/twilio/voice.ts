import { Router } from "express";
import { validateRequest } from "twilio";
import { config, relayWsUrl } from "../config";

const WELCOME_GREETING =
  "Hi! I'm your AI website builder. Let's build your business a website, right now on this call.";

/**
 * POST /voice — Twilio calls this webhook when someone dials the number.
 * Returns TwiML that hands the call to ConversationRelay over WebSocket.
 */
export function voiceRouter(): Router {
  const r = Router();

  r.post("/voice", (req, res) => {
    const isProduction = process.env.NODE_ENV === "production";
    // In production the webhook must be authenticated — fail closed without a token.
    if (isProduction && !config.twilioAuthToken) {
      console.error("[voice] TWILIO_AUTH_TOKEN not set in production — refusing webhook");
      return res.status(503).type("text/plain").send("Service not configured.");
    }
    // Validate the Twilio signature so only Twilio can trigger this webhook.
    // In production validation is always enforced, even if the flag is off.
    const enforce = config.validateTwilioSignature || isProduction;
    if (enforce && config.twilioAuthToken) {
      const signature = req.headers["x-twilio-signature"] as string | undefined;
      const url = config.publicBaseUrl
        ? `${config.publicBaseUrl}/voice`
        : `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const valid = signature ? validateRequest(config.twilioAuthToken, signature, url, req.body || {}) : false;
      if (!valid) {
        console.warn("[voice] rejected call with invalid Twilio signature for", url);
        return res.status(403).type("text/plain").send("Forbidden: invalid Twilio signature.");
      }
    } else if (!config.twilioAuthToken) {
      console.warn("[voice] TWILIO_AUTH_TOKEN not set — skipping signature validation (dev only).");
    }

    // Prefer the configured public URL; fall back to this request's origin
    // so the TwiML never points at ws://localhost in production.
    const requestOrigin = `${req.protocol}://${req.get("host")}`;
    const wsUrl = relayWsUrl(requestOrigin);
    const twiml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Response><Connect><ConversationRelay url="${wsUrl}" welcomeGreeting="${WELCOME_GREETING}" /></Connect></Response>`;
    return res.type("text/xml").send(twiml);
  });

  // Sanity check in a browser.
  r.get("/voice", (_req, res) => res.type("text/plain").send("SiteOnCall voice webhook. Twilio POSTs here."));

  return r;
}
