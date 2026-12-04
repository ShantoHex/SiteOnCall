import type { Section, SiteData } from "./schema";
import { themeOf } from "./themes";

/** Render a SiteData object into a clean, responsive one-page site. No raw HTML from the LLM. */

function esc(s: string | undefined): string {
  return (s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Small inline SVG icons / abstract shapes — never photos of people or faces. */
function icon(name: string, cls = "w-6 h-6"): string {
  const paths: Record<string, string> = {
    star: '<path d="M12 2l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.2 1.3-6.6L2.5 9l6.6-.8z"/>',
    sparkle: '<path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z"/>',
    leaf: '<path d="M20 4C10 4 4 10 4 20c10 0 16-6 16-16zM6 18C9 13 12 10 17 8"/>',
    cup: '<path d="M5 9h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V9zm12 1h2.5a2.5 2.5 0 0 1 0 5H17"/>',
    cake: '<path d="M4 21h16v-7H4v7zm2-7V9h4v5h4V9h4v5"/>',
    wrench: '<path d="M14.5 6.5a4 4 0 0 0-5.6 4.9L4 16.3V20h3.7l4.9-4.9a4 4 0 0 0 4.9-5.6L14 13l-3-3 3.5-3.5z"/>',
    shop: '<path d="M4 9l1-5h14l1 5v11H4V9zm3 0a3 3 0 0 1 6 0"/>',
    heart: '<path d="M12 21C7 16.5 3 13 3 8.5 3 6 5 4 7.5 4c1.7 0 3.3.9 4.5 2.5C13.2 4.9 14.8 4 16.5 4 19 4 21 6 21 8.5c0 4.5-4 8-9 12.5z"/>',
    phone: '<path d="M6.6 3h3l1.5 4.5-2 1.5a12 12 0 0 0 6 6l1.5-2L21 14.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5 2 2 0 0 1 6.6 3z"/>',
    mail: '<path d="M3 5h18v14H3V5zm2 2l7 6 7-6"/>',
    pin: '<path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/>',
    clock: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 10.6l4 2.4-1 1.6-5-3V7h2v5.6z"/>',
  };
  const p = paths[name] || paths.sparkle;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${p}</svg>`;
}

function sectionTitle(title: string): string {
  return `<h2 class="text-2xl sm:text-3xl font-bold tracking-tight" style="color:var(--ink)">${esc(title)}</h2>`;
}

function renderSection(site: SiteData, section: Section): string {
  switch (section.type) {
    case "hero": {
      const tel = site.contact.phone ? `href="tel:${esc(site.contact.phone.replace(/[^+0-9]/g, ""))}"` : "";
      return `<header class="text-white" style="background:linear-gradient(135deg,var(--primary),var(--accent))">
        <div class="max-w-4xl mx-auto px-5 py-16 sm:py-24 text-center">
          <div class="inline-flex items-center gap-2 bg-white/20 rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase">${icon("sparkle", "w-4 h-4")} ${esc(site.businessName)}</div>
          <h1 class="mt-5 text-4xl sm:text-6xl font-extrabold leading-tight">${esc(section.headline)}</h1>
          ${section.subheadline ? `<p class="mt-4 text-lg sm:text-xl opacity-90 max-w-2xl mx-auto">${esc(section.subheadline)}</p>` : ""}
          ${tel ? `<a ${tel} class="inline-block mt-8 bg-white font-bold px-6 py-3 rounded-full shadow" style="color:var(--primary)">${esc(section.ctaText || "Contact us")}</a>` : ""}
        </div>
      </header>`;
    }
    case "about":
      return `<section class="max-w-4xl mx-auto px-5 py-12">
        ${sectionTitle(section.title)}
        <p class="mt-4 text-lg leading-relaxed" style="color:var(--muted)">${esc(section.text)}</p>
      </section>`;
    case "services":
      return `<section class="max-w-4xl mx-auto px-5 py-12">
        ${sectionTitle(section.title)}
        <div class="mt-6 grid gap-4 sm:grid-cols-2">
          ${section.items
            .map(
              (it) => `<div class="rounded-2xl p-5 shadow-sm border" style="background:var(--card);border-color:#e2e8f0">
                <div style="color:var(--primary)">${icon("sparkle")}</div>
                <h3 class="mt-3 font-bold text-lg" style="color:var(--ink)">${esc(it.name)}</h3>
                ${it.description ? `<p class="mt-1 text-sm" style="color:var(--muted)">${esc(it.description)}</p>` : ""}
                ${it.price ? `<p class="mt-2 font-bold" style="color:var(--primary)">${esc(it.price)}</p>` : ""}
              </div>`,
            )
            .join("")}
        </div>
      </section>`;
    case "menu":
      return `<section class="max-w-4xl mx-auto px-5 py-12">
        ${sectionTitle(section.title)}
        <div class="mt-6 rounded-2xl shadow-sm border overflow-hidden" style="background:var(--card);border-color:#e2e8f0">
          ${section.items
            .map(
              (it, i) => `<div class="flex items-start justify-between gap-4 px-5 py-4 ${i > 0 ? "border-t" : ""}" style="border-color:#e2e8f0">
                <div>
                  <p class="font-bold" style="color:var(--ink)">${esc(it.name)}</p>
                  ${it.description ? `<p class="text-sm" style="color:var(--muted)">${esc(it.description)}</p>` : ""}
                </div>
                ${it.price ? `<p class="font-bold whitespace-nowrap" style="color:var(--primary)">${esc(it.price)}</p>` : ""}
              </div>`,
            )
            .join("")}
        </div>
      </section>`;
    case "testimonials":
      return `<section class="max-w-4xl mx-auto px-5 py-12">
        ${sectionTitle(section.title)}
        <div class="mt-6 grid gap-4 sm:grid-cols-2">
          ${section.items
            .map(
              (it) => `<figure class="rounded-2xl p-5 shadow-sm border" style="background:var(--card);border-color:#e2e8f0">
                <div class="flex gap-1" style="color:var(--accent)">${icon("star", "w-4 h-4")}${icon("star", "w-4 h-4")}${icon("star", "w-4 h-4")}${icon("star", "w-4 h-4")}${icon("star", "w-4 h-4")}</div>
                <blockquote class="mt-3 leading-relaxed" style="color:var(--ink)">&ldquo;${esc(it.quote)}&rdquo;</blockquote>
                <figcaption class="mt-3 text-sm font-semibold" style="color:var(--muted)">— ${esc(it.author)}</figcaption>
              </figure>`,
            )
            .join("")}
        </div>
      </section>`;
    case "gallery":
      return `<section class="max-w-4xl mx-auto px-5 py-12">
        ${sectionTitle(section.title)}
        <div class="mt-6 grid grid-cols-2 sm:grid-cols-3 gap-4">
          ${section.items
            .map(
              (it) => `<div class="rounded-2xl p-6 text-center shadow-sm border" style="background:var(--card);border-color:#e2e8f0">
                <div class="flex justify-center" style="color:var(--primary)">${icon(it.icon, "w-10 h-10")}</div>
                <p class="mt-3 font-semibold" style="color:var(--ink)">${esc(it.label)}</p>
              </div>`,
            )
            .join("")}
        </div>
      </section>`;
    case "contact": {
      const c = site.contact;
      const row = (ic: string, label: string, value: string, href?: string) =>
        `<div class="flex items-center gap-3">
          <span style="color:var(--primary)">${icon(ic)}</span>
          <div><p class="text-xs uppercase tracking-wide" style="color:var(--muted)">${esc(label)}</p>
          ${href ? `<a href="${esc(href)}" class="font-semibold" style="color:var(--ink)">${esc(value)}</a>` : `<p class="font-semibold" style="color:var(--ink)">${esc(value)}</p>`}</div>
        </div>`;
      return `<section class="max-w-4xl mx-auto px-5 py-12">
        ${sectionTitle(section.title)}
        <div class="mt-6 rounded-2xl p-6 shadow-sm border grid gap-5 sm:grid-cols-2" style="background:var(--card);border-color:#e2e8f0">
          ${c.phone ? row("phone", "Phone", c.phone, `tel:${c.phone.replace(/[^+0-9]/g, "")}`) : ""}
          ${c.email ? row("mail", "Email", c.email, `mailto:${c.email}`) : ""}
          ${c.address ? row("pin", "Address", c.address) : ""}
          ${c.hours ? row("clock", "Hours", c.hours) : ""}
          ${!c.phone && !c.email && !c.address && !c.hours ? `<p style="color:var(--muted)">Contact details coming soon.</p>` : ""}
          ${c.mapLink ? `<a href="${esc(c.mapLink)}" target="_blank" rel="noopener" class="sm:col-span-2 inline-block text-center text-white font-bold px-6 py-3 rounded-full" style="background:var(--primary)">Open in Maps</a>` : ""}
        </div>
      </section>`;
    }
  }
}

/** Inner HTML of <body> — used for the full page and for live fragment swaps. */
export function renderSiteBody(site: SiteData): string {
  return `
    ${site.sections.map((s) => renderSection(site, s)).join("\n")}
    <footer class="max-w-4xl mx-auto px-5 pb-24 pt-4 text-center text-sm" style="color:var(--muted)">
      <p>${esc(site.businessName)} · Built live on a phone call with SiteOnCall</p>
    </footer>
    <div class="live-badge">${icon("sparkle", "w-4 h-4")} Built live on a phone call · SiteOnCall</div>`;
}

/** Full HTML document for a site, with SSE live updates. */
export function renderSitePage(site: SiteData): string {
  const theme = themeOf(site.colorTheme);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(site.businessName)}</title>
<meta name="description" content="${esc(site.tagline || site.description || site.businessName)}">
<script src="https://cdn.tailwindcss.com"></script>
<style>
  :root { --primary:${theme.primary}; --accent:${theme.accent}; --bg:${theme.bg}; --ink:${theme.ink}; --muted:${theme.muted}; --card:${theme.card}; }
  body { background:var(--bg); color:var(--ink); font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  .live-badge { position:fixed; bottom:16px; right:16px; z-index:50; display:inline-flex; align-items:center; gap:6px; background:var(--ink); color:#fff; font-size:12px; font-weight:600; padding:8px 12px; border-radius:9999px; box-shadow:0 4px 16px rgba(0,0,0,.25); }
</style>
<script>
  // Live updates: when the agent edits the site mid-call, swap the page body.
  (function () {
    var es = new EventSource("/site/${site.id}/events");
    es.addEventListener("site-updated", function () {
      fetch("/site/${site.id}?fragment=1")
        .then(function (r) { return r.text(); })
        .then(function (html) { document.body.innerHTML = html; })
        .catch(function () {});
    });
  })();
</script>
</head>
<body>
${renderSiteBody(site)}
</body>
</html>`;
}
