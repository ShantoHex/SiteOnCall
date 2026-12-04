import { Router, type Response } from "express";
import { store } from "../store";
import { renderSiteBody, renderSitePage } from "../sites/render";

const subscribers = new Map<string, Set<Response>>();

/** Push a live-update event to every browser watching this site. */
export function notifySiteUpdated(siteId: string): void {
  const set = subscribers.get(siteId);
  if (!set) return;
  for (const res of [...set]) {
    try {
      res.write(`event: site-updated\ndata: {"siteId":"${siteId}","at":"${new Date().toISOString()}"}\n\n`);
    } catch {
      set.delete(res);
    }
  }
}

export function siteRouter(): Router {
  const r = Router();

  // Live preview page. ?fragment=1 returns just the <body> content for live swaps.
  r.get("/site/:id", (req, res) => {
    const site = store.getSite(req.params.id);
    if (!site) return res.status(404).type("text/plain").send("Site not found.");
    if (req.query.fragment === "1") return res.type("html").send(renderSiteBody(site));
    return res.type("html").send(renderSitePage(site));
  });

  // Server-Sent Events: the open preview page listens here and swaps its body on edits.
  r.get("/site/:id/events", (req, res) => {
    const site = store.getSite(req.params.id);
    if (!site) return res.status(404).end();
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write("event: connected\ndata: {}\n\n");
    let set = subscribers.get(req.params.id);
    if (!set) {
      set = new Set();
      subscribers.set(req.params.id, set);
    }
    set.add(res);
    res.on("close", () => {
      set!.delete(res);
    });
  });

  return r;
}
