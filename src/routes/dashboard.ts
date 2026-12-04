import { Router, type Response } from "express";
import { store } from "../store";

export interface CallEvent {
  callSid: string;
  kind: "started" | "transcript" | "tool-call" | "site" | "ended";
  from?: string;
  to?: string;
  role?: "caller" | "agent";
  text?: string;
  name?: string;
  args?: unknown;
  result?: unknown;
  siteId?: string;
  at?: string;
}

const subscribers = new Set<Response>();

/** Push a call event to every open dashboard (SSE). */
export function notifyCallEvent(evt: CallEvent): void {
  const payload = JSON.stringify({ ...evt, at: evt.at || new Date().toISOString() });
  for (const res of [...subscribers]) {
    try {
      res.write(`event: call\ndata: ${payload}\n\n`);
    } catch {
      subscribers.delete(res);
    }
  }
}

export function dashboardRouter(): Router {
  const r = Router();

  r.get("/dashboard", (_req, res) => res.type("html").send(dashboardPage()));

  r.get("/dashboard/api/calls", (_req, res) => res.json({ calls: store.listCalls(20) }));

  r.get("/dashboard/api/calls/:callSid", (req, res) => {
    const call = store.getCall(req.params.callSid);
    if (!call) return res.status(404).json({ error: "call not found" });
    return res.json({ call });
  });

  r.get("/dashboard/events", (req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write("event: connected\ndata: {}\n\n");
    subscribers.add(res);
    res.on("close", () => {
      subscribers.delete(res);
    });
  });

  return r;
}

/** Dashboard page: recent calls, live transcript + tool calls, and the site preview side by side. */
function dashboardPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SiteOnCall — Dashboard</title>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-100 text-slate-900" style="font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">
<header class="bg-slate-900 text-white px-5 py-4">
  <div class="max-w-7xl mx-auto flex items-center justify-between">
    <h1 class="font-bold text-lg">SiteOnCall — Live dashboard</h1>
    <span class="text-xs bg-emerald-500 rounded-full px-3 py-1 font-semibold">LIVE</span>
  </div>
</header>
<main class="max-w-7xl mx-auto p-4 grid gap-4 lg:grid-cols-2">
  <section>
    <h2 class="font-bold mb-2">Recent calls</h2>
    <div id="call-list" class="flex flex-wrap gap-2 mb-4"></div>
    <div id="call-detail" class="bg-white rounded-2xl shadow-sm border p-4 text-sm">
      <p class="text-slate-500">No calls yet. Dial the Twilio number to start.</p>
    </div>
    <h2 class="font-bold mt-4 mb-2">Live transcript</h2>
    <div id="transcript" class="bg-white rounded-2xl shadow-sm border p-4 space-y-2 min-h-40 max-h-96 overflow-y-auto text-sm"></div>
    <h2 class="font-bold mt-4 mb-2">Tool calls</h2>
    <div id="tools" class="bg-white rounded-2xl shadow-sm border p-4 space-y-2 min-h-20 max-h-64 overflow-y-auto text-sm"></div>
  </section>
  <section>
    <h2 class="font-bold mb-2">Site preview</h2>
    <div class="bg-white rounded-2xl shadow-sm border overflow-hidden">
      <div id="preview-bar" class="px-4 py-2 text-sm text-slate-500 border-b">No site yet</div>
      <iframe id="preview" class="w-full" style="height:70vh" src="about:blank"></iframe>
    </div>
  </section>
</main>
<script>
var selectedCallSid = null;

function el(id) { return document.getElementById(id); }

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderCallList(calls) {
  var list = el("call-list");
  list.innerHTML = "";
  calls.forEach(function (c) {
    var b = document.createElement("button");
    b.className = "px-3 py-2 rounded-full text-sm font-semibold border " + (c.callSid === selectedCallSid ? "bg-slate-900 text-white" : "bg-white");
    b.textContent = c.from + " - " + new Date(c.startedAt).toLocaleTimeString();
    b.onclick = function () { selectCall(c.callSid); };
    list.appendChild(b);
  });
}

function renderCall(call) {
  el("call-detail").innerHTML =
    "<p><strong>From:</strong> " + esc(call.from) + "</p>" +
    "<p><strong>Status:</strong> " + esc(call.status) + "</p>" +
    "<p><strong>Started:</strong> " + esc(new Date(call.startedAt).toLocaleString()) + "</p>" +
    (call.siteId ? "<p><strong>Site:</strong> <a class='text-blue-600 underline' href='/site/" + esc(call.siteId) + "' target='_blank'>/site/" + esc(call.siteId) + "</a></p>" : "");
  var t = el("transcript");
  t.innerHTML = "";
  call.transcript.forEach(function (e) { appendTranscript({ role: e.role, text: e.text }); });
  var tools = el("tools");
  tools.innerHTML = "";
  call.toolCalls.forEach(function (tc) { appendTool({ name: tc.name, args: tc.args, result: tc.result }); });
  if (call.siteId) setPreview(call.siteId);
}

function appendTranscript(e) {
  var div = document.createElement("div");
  div.className = "rounded-xl px-3 py-2 " + (e.role === "caller" ? "bg-blue-50" : "bg-emerald-50");
  div.innerHTML = "<strong>" + (e.role === "caller" ? "Caller" : "Agent") + ":</strong> " + esc(e.text);
  el("transcript").appendChild(div);
  el("transcript").scrollTop = el("transcript").scrollHeight;
}

function appendTool(tc) {
  var div = document.createElement("div");
  div.className = "rounded-xl px-3 py-2 bg-slate-50 font-mono text-xs";
  var summary = tc.result && tc.result.summary ? tc.result.summary : "";
  div.textContent = tc.name + "(" + JSON.stringify(tc.args) + ") -> " + summary;
  el("tools").appendChild(div);
  el("tools").scrollTop = el("tools").scrollHeight;
}

function setPreview(siteId) {
  el("preview-bar").textContent = "Preview: /site/" + siteId;
  var frame = el("preview");
  if (frame.getAttribute("src") !== "/site/" + siteId) frame.src = "/site/" + siteId;
  else frame.contentWindow.location.reload();
}

async function getCalls() {
  var res = await fetch("/dashboard/api/calls");
  var data = await res.json();
  return data.calls;
}

async function loadCalls() {
  var calls = await getCalls();
  renderCallList(calls);
  if (!selectedCallSid && calls.length > 0) selectCall(calls[0].callSid);
}

async function selectCall(callSid) {
  selectedCallSid = callSid;
  var res = await fetch("/dashboard/api/calls/" + encodeURIComponent(callSid));
  var data = await res.json();
  renderCallList(await getCalls());
  renderCall(data.call);
}

var es = new EventSource("/dashboard/events");
es.addEventListener("call", function (e) {
  var evt = JSON.parse(e.data);
  if (evt.kind === "started") { loadCalls(); return; }
  if (evt.callSid !== selectedCallSid) { if (evt.kind === "ended") loadCalls(); return; }
  if (evt.kind === "transcript") appendTranscript(evt);
  else if (evt.kind === "tool-call") appendTool(evt);
  else if (evt.kind === "site") setPreview(evt.siteId);
  else if (evt.kind === "ended") loadCalls();
});

loadCalls();
</script>
</body>
</html>`;
}
