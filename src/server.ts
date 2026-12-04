import "dotenv/config";
import http from "node:http";
import express from "express";
import { WebSocketServer } from "ws";
import { config } from "./config";
import { store } from "./store";
import { handleRelayConnection } from "./relay/handler";
import { siteRouter } from "./routes/site";
import { dashboardRouter } from "./routes/dashboard";
import { voiceRouter } from "./twilio/voice";

const app = express();
// Behind Render's proxy so req.protocol/host reflect the public URL.
app.set("trust proxy", true);
// Twilio posts webhooks as application/x-www-form-urlencoded.
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

app.get("/health", (_req, res) =>
  res.json({
    ok: true,
    mockAgent: config.mockAgent,
    model: config.geminiModel,
    db: process.env.DATABASE_URL ? "postgres" : "json",
  }),
);
app.use(voiceRouter());
app.use(siteRouter());
app.use(dashboardRouter());

app.get("/", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SiteOnCall</title>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-100 text-slate-900" style="font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">
<main class="max-w-2xl mx-auto px-5 py-16 text-center">
  <h1 class="text-4xl font-extrabold">SiteOnCall</h1>
  <p class="mt-4 text-lg text-slate-600">A small business owner calls a Twilio number, talks to an AI agent, and gets a real one-page website built live on the call — with the preview texted to their phone.</p>
  <a href="/dashboard" class="inline-block mt-8 bg-slate-900 text-white font-bold px-6 py-3 rounded-full">Open the live dashboard</a>
  <p class="mt-6 text-sm text-slate-500">Voice webhook: POST /voice &nbsp;·&nbsp; ConversationRelay: wss://…/ws &nbsp;·&nbsp; Health: <a class="underline" href="/health">/health</a></p>
</main>
</body>
</html>`);
});

const server = http.createServer(app);

// ConversationRelay WebSocket (persistent — needs a server like Render/Railway, not serverless).
const wss = new WebSocketServer({ server, path: "/ws" });
wss.on("connection", (ws) => handleRelayConnection(ws));

// Load persisted sites/calls first (Postgres when DATABASE_URL is set), then listen.
store.init().then(() => {
  server.listen(config.port, () => {
    console.log(`SiteOnCall listening on :${config.port} (mockAgent=${config.mockAgent}, model=${config.geminiModel})`);
    console.log(`Dashboard: http://localhost:${config.port}/dashboard`);
  });
});
