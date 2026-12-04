import twilio from "twilio";
import { config } from "../config";

export interface SmsResult {
  ok: boolean;
  sid?: string;
  /** True when no Twilio credentials are configured and the SMS was only logged. */
  simulated?: boolean;
  error?: string;
}

/** Send an SMS via Twilio. Without credentials it logs the message and reports simulated. */
export async function sendSms(to: string, body: string): Promise<SmsResult> {
  if (!config.twilioAccountSid || !config.twilioAuthToken || !config.twilioPhoneNumber) {
    console.log(`[sms] (simulated — no Twilio credentials) to ${to}: ${body}`);
    return { ok: true, simulated: true };
  }
  try {
    const client = twilio(config.twilioAccountSid, config.twilioAuthToken);
    const msg = await client.messages.create({ from: config.twilioPhoneNumber, to, body });
    return { ok: true, sid: msg.sid };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
