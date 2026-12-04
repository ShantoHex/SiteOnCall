/**
 * Structured site schema.
 * The LLM never writes HTML — it only fills this JSON, and render.ts turns it
 * into a valid page. That keeps every generated site well-formed.
 */

export type ThemeName = "ocean" | "sunset" | "forest" | "lavender" | "ember" | "slate";

export const THEME_NAMES: ThemeName[] = ["ocean", "sunset", "forest", "lavender", "ember", "slate"];

export function isTheme(value: unknown): value is ThemeName {
  return typeof value === "string" && (THEME_NAMES as string[]).includes(value);
}

export interface ServiceItem {
  name: string;
  description?: string;
  price?: string;
}

export interface HeroSection {
  type: "hero";
  headline: string;
  subheadline?: string;
  ctaText?: string;
}

export interface AboutSection {
  type: "about";
  title: string;
  text: string;
}

export interface ServicesSection {
  type: "services";
  title: string;
  items: ServiceItem[];
}

export interface MenuSection {
  type: "menu";
  title: string;
  items: ServiceItem[];
}

export interface TestimonialItem {
  quote: string;
  author: string;
}

export interface TestimonialsSection {
  type: "testimonials";
  title: string;
  items: TestimonialItem[];
}

export interface GalleryItem {
  /** Icon key (abstract shape) — never a photo of a person. */
  icon: string;
  label: string;
}

export interface GallerySection {
  type: "gallery";
  title: string;
  items: GalleryItem[];
}

export interface ContactSection {
  type: "contact";
  title: string;
}

export type Section =
  | HeroSection
  | AboutSection
  | ServicesSection
  | MenuSection
  | TestimonialsSection
  | GallerySection
  | ContactSection;

export interface ContactInfo {
  phone?: string;
  email?: string;
  address?: string;
  hours?: string;
  mapLink?: string;
}

export interface SiteData {
  id: string;
  businessName: string;
  tagline?: string;
  description?: string;
  colorTheme: ThemeName;
  sections: Section[];
  contact: ContactInfo;
  createdAt: string;
  updatedAt: string;
  callSid?: string;
  callerNumber?: string;
}

export function newSiteId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export interface CreateSiteInput {
  businessName: string;
  tagline?: string;
  description?: string;
  services?: ServiceItem[];
  contact?: ContactInfo;
  colorTheme?: ThemeName;
  callSid?: string;
  callerNumber?: string;
}

/** Build a first version of a site from the interview answers. */
export function defaultSite(input: CreateSiteInput): SiteData {
  const now = new Date().toISOString();
  const sections: Section[] = [
    {
      type: "hero",
      headline: input.businessName,
      subheadline: input.tagline || input.description || "",
      ctaText: "Contact us",
    },
  ];
  if (input.description) {
    sections.push({ type: "about", title: `About ${input.businessName}`, text: input.description });
  }
  if (input.services && input.services.length > 0) {
    sections.push({ type: "services", title: "What we offer", items: input.services });
  }
  sections.push({ type: "contact", title: "Visit us" });
  return {
    id: newSiteId(),
    businessName: input.businessName,
    tagline: input.tagline,
    description: input.description,
    colorTheme: input.colorTheme && isTheme(input.colorTheme) ? input.colorTheme : "ocean",
    sections,
    contact: input.contact || {},
    createdAt: now,
    updatedAt: now,
    callSid: input.callSid,
    callerNumber: input.callerNumber,
  };
}

function asItems(raw: unknown): ServiceItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((i) => i && typeof i === "object" && typeof (i as Record<string, unknown>).name === "string")
    .map((i) => {
      const it = i as Record<string, unknown>;
      const item: ServiceItem = { name: String(it.name) };
      if (typeof it.description === "string") item.description = it.description;
      if (typeof it.price === "string") item.price = it.price;
      return item;
    });
}

/** Turn a loose LLM-produced section object into a typed Section (null if unknown). */
export function normalizeSection(raw: unknown): Section | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const type = typeof r.type === "string" ? r.type : "";
  const title = typeof r.title === "string" && r.title.trim() ? r.title : undefined;
  switch (type) {
    case "hero":
      return {
        type: "hero",
        headline: typeof r.headline === "string" && r.headline.trim() ? r.headline : "Welcome",
        subheadline: typeof r.subheadline === "string" ? r.subheadline : undefined,
        ctaText: typeof r.ctaText === "string" ? r.ctaText : "Contact us",
      };
    case "about":
      return { type: "about", title: title || "About us", text: typeof r.text === "string" ? r.text : "" };
    case "services":
      return { type: "services", title: title || "What we offer", items: asItems(r.items) };
    case "menu":
      return { type: "menu", title: title || "Menu", items: asItems(r.items) };
    case "testimonials": {
      const items = Array.isArray(r.items)
        ? r.items
            .filter((i) => i && typeof i === "object" && typeof (i as Record<string, unknown>).quote === "string")
            .map((i) => {
              const it = i as Record<string, unknown>;
              return {
                quote: String(it.quote),
                author: typeof it.author === "string" ? String(it.author) : "Happy customer",
              };
            })
        : [];
      return { type: "testimonials", title: title || "What customers say", items };
    }
    case "gallery": {
      const items = Array.isArray(r.items)
        ? r.items
            .filter((i) => i && typeof i === "object" && typeof (i as Record<string, unknown>).label === "string")
            .map((i) => {
              const it = i as Record<string, unknown>;
              return {
                icon: typeof it.icon === "string" ? String(it.icon) : "sparkle",
                label: String(it.label),
              };
            })
        : [];
      return { type: "gallery", title: title || "Gallery", items };
    }
    case "contact":
      return { type: "contact", title: title || "Visit us" };
    default:
      return null;
  }
}

function heroOf(site: SiteData): HeroSection {
  let hero = site.sections.find((s): s is HeroSection => s.type === "hero");
  if (!hero) {
    hero = { type: "hero", headline: site.businessName, ctaText: "Contact us" };
    site.sections.unshift(hero);
  }
  return hero;
}

/** Apply an update_site `changes` object to a site. Returns a short summary for the agent. */
export function applyChanges(site: SiteData, changes: Record<string, unknown>): { summary: string } {
  const notes: string[] = [];

  if (typeof changes.businessName === "string" && changes.businessName.trim()) {
    site.businessName = changes.businessName.trim();
    notes.push(`business name is now ${site.businessName}`);
  }
  if (typeof changes.headline === "string" && changes.headline.trim()) {
    heroOf(site).headline = changes.headline.trim();
    notes.push("headline updated");
  }
  if (typeof changes.tagline === "string") {
    site.tagline = changes.tagline;
    heroOf(site).subheadline = changes.tagline;
    notes.push("tagline updated");
  }
  if (typeof changes.description === "string" && changes.description.trim()) {
    site.description = changes.description;
    const about = site.sections.find((s): s is AboutSection => s.type === "about");
    if (about) about.text = changes.description;
    else site.sections.splice(1, 0, { type: "about", title: `About ${site.businessName}`, text: changes.description });
    notes.push("description updated");
  }
  if (typeof changes.colorTheme === "string" && isTheme(changes.colorTheme)) {
    site.colorTheme = changes.colorTheme;
    notes.push(`color theme is now ${changes.colorTheme}`);
  }
  if (changes.contact && typeof changes.contact === "object") {
    site.contact = { ...site.contact, ...(changes.contact as ContactInfo) };
    notes.push("contact details updated");
  }
  if (Array.isArray(changes.services)) {
    const items = asItems(changes.services);
    const svc = site.sections.find((s): s is ServicesSection => s.type === "services");
    if (svc) svc.items = items;
    else site.sections.push({ type: "services", title: "What we offer", items });
    notes.push(`services list updated (${items.length} items)`);
  }
  if (Array.isArray(changes.addSections)) {
    for (const raw of changes.addSections) {
      const section = normalizeSection(raw);
      if (!section) continue;
      // Replace an existing section of the same type instead of duplicating it.
      const idx = site.sections.findIndex((s) => s.type === section.type);
      if (idx >= 0 && section.type !== "hero") site.sections[idx] = section;
      else site.sections.push(section);
      notes.push(`added ${section.type} section`);
    }
  }
  if (Array.isArray(changes.removeSections)) {
    for (const raw of changes.removeSections) {
      const type = String(raw);
      if (type === "hero" || type === "contact") continue; // hero + contact always stay
      const before = site.sections.length;
      site.sections = site.sections.filter((s) => s.type !== type);
      if (site.sections.length < before) notes.push(`removed ${type} section`);
    }
  }
  if (changes.updateSection && typeof changes.updateSection === "object") {
    const raw = changes.updateSection as Record<string, unknown>;
    const type = typeof raw.type === "string" ? raw.type : "";
    const idx = site.sections.findIndex((s) => s.type === type);
    if (idx >= 0) {
      const merged = normalizeSection({ ...site.sections[idx], ...raw });
      if (merged) {
        site.sections[idx] = merged;
        notes.push(`updated ${type} section`);
      }
    }
  }

  site.updatedAt = new Date().toISOString();
  return { summary: notes.length > 0 ? `Updated: ${notes.join("; ")}.` : "No changes were applied." };
}
