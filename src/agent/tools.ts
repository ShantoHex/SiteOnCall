import { Type, type FunctionDeclaration } from "@google/genai";
import { siteUrl } from "../config";
import { store } from "../store";
import { applyChanges, defaultSite, type ContactInfo, type ThemeName } from "../sites/schema";
import { sendSms } from "../twilio/sms";
import { notifySiteUpdated } from "../routes/site";
import { notifyCallEvent } from "../routes/dashboard";

export interface ToolContext {
  callSid: string;
  /** The caller's phone number (the call's From) — used for the preview SMS. */
  from: string;
}

export interface ToolResult {
  ok: boolean;
  summary: string;
  data?: unknown;
}

const serviceItemSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    description: { type: Type.STRING },
    price: { type: Type.STRING, description: "Price as shown to customers, e.g. '$5'." },
  },
  required: ["name"],
};

const sectionItemSchema = {
  type: Type.OBJECT,
  properties: {
    name: { type: Type.STRING },
    description: { type: Type.STRING },
    price: { type: Type.STRING },
    quote: { type: Type.STRING },
    author: { type: Type.STRING },
    label: { type: Type.STRING },
    icon: { type: Type.STRING, description: "One of: star, sparkle, leaf, cup, cake, wrench, shop, heart." },
  },
};

/** Function declarations the LLM can call (Gemini tool calling). */
export const toolDeclarations: FunctionDeclaration[] = [
  {
    name: "create_site",
    description:
      "Build the first version of the business website from what the caller told you. Call this as soon as you know the business name and what they sell.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        businessName: { type: Type.STRING, description: "Name of the business." },
        tagline: { type: Type.STRING, description: "Short catchy line under the business name." },
        description: { type: Type.STRING, description: "One or two sentences about the business." },
        services: { type: Type.ARRAY, description: "Products or services the business offers.", items: serviceItemSchema },
        contact: {
          type: Type.OBJECT,
          properties: {
            phone: { type: Type.STRING },
            email: { type: Type.STRING },
            address: { type: Type.STRING },
            hours: { type: Type.STRING, description: "Opening hours, e.g. 'Mon-Sat 8am-6pm'." },
          },
        },
        colorTheme: { type: Type.STRING, description: "One of: ocean, sunset, forest, lavender, ember, slate." },
      },
      required: ["businessName"],
    },
  },
  {
    name: "update_site",
    description:
      "Edit the website: change text, colors, contact details, or add/remove sections. Use this whenever the caller asks for a change.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: { type: Type.STRING, description: "The site id returned by create_site." },
        changes: {
          type: Type.OBJECT,
          description: "Only include the fields that should change.",
          properties: {
            businessName: { type: Type.STRING },
            headline: { type: Type.STRING, description: "New main headline on the hero section." },
            tagline: { type: Type.STRING },
            description: { type: Type.STRING },
            colorTheme: { type: Type.STRING, description: "One of: ocean, sunset, forest, lavender, ember, slate." },
            contact: {
              type: Type.OBJECT,
              properties: {
                phone: { type: Type.STRING },
                email: { type: Type.STRING },
                address: { type: Type.STRING },
                hours: { type: Type.STRING },
                mapLink: { type: Type.STRING, description: "Google Maps link for the business." },
              },
            },
            services: { type: Type.ARRAY, items: serviceItemSchema },
            addSections: {
              type: Type.ARRAY,
              description:
                "Sections to add. Each has a type and its fields: menu/services need items [{name, description, price}]; about needs text; testimonials need items [{quote, author}]; gallery needs items [{icon, label}].",
              items: {
                type: Type.OBJECT,
                properties: {
                  type: { type: Type.STRING, description: "One of: about, services, menu, testimonials, gallery." },
                  title: { type: Type.STRING },
                  text: { type: Type.STRING },
                  headline: { type: Type.STRING },
                  items: { type: Type.ARRAY, items: sectionItemSchema },
                },
                required: ["type"],
              },
            },
            removeSections: {
              type: Type.ARRAY,
              description: "Section types to remove, e.g. ['testimonials']. Hero and contact cannot be removed.",
              items: { type: Type.STRING },
            },
            updateSection: {
              type: Type.OBJECT,
              description: "Replace one section of the given type with new content (same shape as an addSections entry).",
              properties: {
                type: { type: Type.STRING },
                title: { type: Type.STRING },
                text: { type: Type.STRING },
                headline: { type: Type.STRING },
                items: { type: Type.ARRAY, items: sectionItemSchema },
              },
            },
          },
        },
      },
      required: ["siteId", "changes"],
    },
  },
  {
    name: "send_preview_sms",
    description: "Text the live preview link to the caller's phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: { type: Type.STRING, description: "The site id returned by create_site." },
      },
      required: ["siteId"],
    },
  },
  {
    name: "get_site_summary",
    description: "Read back what is currently on the website, so you can answer when the caller asks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        siteId: { type: Type.STRING, description: "The site id returned by create_site." },
      },
      required: ["siteId"],
    },
  },
];

function asServices(raw: unknown): { name: string; description?: string; price?: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s) => s && typeof s === "object" && typeof (s as Record<string, unknown>).name === "string")
    .map((s) => {
      const it = s as Record<string, unknown>;
      return {
        name: String(it.name),
        description: typeof it.description === "string" ? it.description : undefined,
        price: typeof it.price === "string" ? it.price : undefined,
      };
    });
}

/** Execute one tool call from the LLM. Never throws — failures come back as a result. */
export async function executeTool(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  try {
    switch (name) {
      case "create_site":
        return await createSite(args, ctx);
      case "update_site":
        return await updateSite(args, ctx);
      case "send_preview_sms":
        return await sendPreviewSms(args, ctx);
      case "get_site_summary":
        return getSiteSummary(args);
      default:
        return { ok: false, summary: `Unknown tool: ${name}` };
    }
  } catch (e) {
    return { ok: false, summary: `Tool ${name} failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

async function createSite(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const site = defaultSite({
    businessName:
      typeof args.businessName === "string" && args.businessName.trim() ? args.businessName.trim() : "My Business",
    tagline: typeof args.tagline === "string" ? args.tagline : undefined,
    description: typeof args.description === "string" ? args.description : undefined,
    services: asServices(args.services),
    contact: (args.contact as ContactInfo) || {},
    colorTheme: typeof args.colorTheme === "string" ? (args.colorTheme as ThemeName) : undefined,
    callSid: ctx.callSid,
    callerNumber: ctx.from,
  });
  store.saveSite(site);
  const call = store.getCall(ctx.callSid);
  if (call) {
    call.siteId = site.id;
    store.saveCall(call);
  }
  notifySiteUpdated(site.id);
  notifyCallEvent({ callSid: ctx.callSid, kind: "site", siteId: site.id });
  return {
    ok: true,
    summary: `Created a website for ${site.businessName}. Preview: ${siteUrl(site.id)}`,
    data: { siteId: site.id, previewUrl: siteUrl(site.id) },
  };
}

async function updateSite(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const siteId = typeof args.siteId === "string" ? args.siteId : "";
  const site = store.getSite(siteId);
  if (!site) return { ok: false, summary: `No site found with id ${siteId}.` };
  const changes = (args.changes || {}) as Record<string, unknown>;
  const { summary } = applyChanges(site, changes);
  store.saveSite(site);
  notifySiteUpdated(site.id);
  return { ok: true, summary, data: { siteId: site.id, previewUrl: siteUrl(site.id) } };
}

async function sendPreviewSms(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const siteId = typeof args.siteId === "string" ? args.siteId : "";
  const site = store.getSite(siteId);
  if (!site) return { ok: false, summary: `No site found with id ${siteId}.` };
  const url = siteUrl(site.id);
  const body = `Your website for ${site.businessName} is live: ${url} — built on your call with SiteOnCall.`;
  const res = await sendSms(ctx.from, body);
  if (!res.ok) {
    return { ok: false, summary: `Could not send the SMS: ${res.error || "unknown error"}. The preview link is ${url}.` };
  }
  return {
    ok: true,
    summary: res.simulated
      ? `SMS simulated (no Twilio credentials configured). Link: ${url}`
      : `Texted the preview link to ${ctx.from}.`,
    data: { to: ctx.from, previewUrl: url, sid: res.sid },
  };
}

function getSiteSummary(args: Record<string, unknown>): ToolResult {
  const siteId = typeof args.siteId === "string" ? args.siteId : "";
  const site = store.getSite(siteId);
  if (!site) return { ok: false, summary: "No site found." };
  const sections = site.sections.map((s) => s.type).join(", ");
  const contact = site.contact.phone || site.contact.email || site.contact.address || "none given";
  return {
    ok: true,
    summary:
      `The site for ${site.businessName} (theme: ${site.colorTheme}) has these sections: ${sections}. ` +
      `Tagline: ${site.tagline || "none"}. Contact: ${contact}. Preview: ${siteUrl(site.id)}`,
  };
}
