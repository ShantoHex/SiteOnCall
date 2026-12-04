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
    // Validate the Twilio signature so only Twilio can trigger this webhook.
    if (config.validateTwilioSignature && config.twilioAuthToken) {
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

    const wsUrl = relayWsUrl();
    const twiml =
      `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Response><Connect><ConversationRelay url="${wsUrl}" welcomeGreeting="${WELCOME_GREETING}" /></Connect></Response>`;
    return res.type("text/xml").send(twiml);
  });

  // Sanity check in a browser.
  r.get("/voice", (_req, res) => res.type("text/plain").send("SiteOnCall voice webhook. Twilio POSTs here."));

  return r;
}
