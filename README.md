# SiteOnCall

**A small business owner calls a phone number, talks to an AI agent, and gets a real one-page website built live on the call.**

Built for the **Twilio Voice AI Hackathon — Track 1: The Voice AI Agent**.

## What it does

1. The owner dials the Twilio number. An AI agent answers and interviews them: business name, what they sell, location, contact info, and style/colors.
2. While they talk, the agent builds a real one-page website and **texts the live preview link** to the caller's phone (SMS).
3. The caller keeps talking to edit it — *"make it blue"*, *"add a menu section"*, *"change the headline"* — and the open preview page **updates in real time** while they watch.
4. At the end the agent confirms, and the final link is in their texts. If the call drops, the site stays saved.

## Who it is for

Small business owners who need a website but don't want to fill in forms or hire a developer — a bakery, a salon, a repair shop, a food truck. If they can make a phone call, they can get a website.

## How it uses Twilio

| Twilio product | How it's used |
|---|---|
| **Programmable Voice** | The incoming call hits `POST /voice`, which returns TwiML with `<Connect><ConversationRelay>`. The webhook signature is validated on every request. |
| **ConversationRelay** | Real-time speech-to-text, text-to-speech, and interruption handling over a WebSocket (`wss://…/ws`). The server streams LLM tokens back as `text` messages and stops a generation the moment an `interrupt` message arrives. |
| **Messaging API** | `send_preview_sms` texts the live preview link to the caller's number (the call's `From`) mid-call. |

## Architecture

```mermaid
flowchart LR
    Caller["Caller\n(phone)"] -->|calls| Twilio["Twilio\nProgrammable Voice"]
    Twilio -->|POST /voice\n(TwiML)| Server["Express server\n(Render / Railway)"]
    Server -->|TwiML: ConversationRelay| Twilio
    Twilio <-->|WebSocket wss://.../ws\nsetup / prompt / interrupt / text| Relay["ConversationRelay\nhandler"]
    Relay <-->|stream tokens +\ntool calls| Gemini["Google Gemini\n(agent + tools)"]
    Gemini -->|create_site / update_site| Store["JSON store\n(data/db.json)"]
    Gemini -->|send_preview_sms| SMS["Twilio Messaging API"]
    SMS -->|SMS with preview link| Caller
    Store -->|SSE /site/:id/events| Preview["Live preview\n/site/:id"]
    Relay -->|SSE /dashboard/events| Dashboard["/dashboard\ntranscript + tools + preview"]
```

## Project structure

```
siteoncall/
├── src/
│   ├── server.ts            # Express app + HTTP server + WebSocket server
│   ├── config.ts            # env config
│   ├── store.ts             # JSON-file store for sites + call sessions
│   ├── sites/
│   │   ├── schema.ts        # structured site schema (the LLM fills JSON, never HTML)
│   │   ├── themes.ts        # 6 color themes
│   │   └── render.ts        # schema -> HTML page (Tailwind CDN, SSE live updates)
│   ├── twilio/
│   │   ├── voice.ts         # POST /voice webhook (TwiML + signature validation)
│   │   └── sms.ts           # Twilio Messaging API
│   ├── relay/
│   │   └── handler.ts       # ConversationRelay WebSocket handler
│   ├── agent/
│   │   ├── prompt.ts        # system prompt (short turns, interview order)
│   │   ├── tools.ts         # create_site / update_site / send_preview_sms / get_site_summary
│   │   └── gemini.ts        # Gemini streaming + tool-calling loop (+ MOCK_AGENT)
│   └── routes/
│       ├── site.ts          # GET /site/:id + SSE live updates
│       └── dashboard.ts     # GET /dashboard + live transcript/tool calls
├── scripts/
│   └── test-relay.ts        # simulates a ConversationRelay session (no real call)
├── render.yaml           # Render Blueprint: free web service + free PostgreSQL
├── .env.example
├── LICENSE (MIT)
└── README.md
```

## Agent tools

| Tool | What it does |
|---|---|
| `create_site(businessName, tagline, description, services[], contact, colorTheme)` | Builds the first version of the site from the interview answers. |
| `update_site(siteId, changes)` | Edits text, colors, contact details; adds/removes sections (hero, about, services, menu, testimonials, gallery, contact). |
| `send_preview_sms(siteId)` | Texts the preview link to the caller's number. |
| `get_site_summary(siteId)` | Reads back what's on the page so the agent can answer "what's on it?". |

Sites are generated from a **structured JSON schema**, never raw HTML from the LLM, so every page is always valid. Content rules: icons and abstract shapes only — no images of people or faces, no music anywhere.

## Local setup

```bash
git clone <your-repo-url> siteoncall
cd siteoncall
npm install
cp .env.example .env
# fill in .env (see below)
```

### 1. Get the keys

- **Twilio**: [console.twilio.com](https://console.twilio.com) — Account SID, Auth Token, and a phone number (voice + SMS capable).
- **Gemini**: [Google AI Studio](https://aistudio.google.com/apikey) — API key. `GEMINI_MODEL` defaults to `gemini-2.5-flash`.

### 2. Expose the server with ngrok (local dev)

ConversationRelay needs a public `wss://` URL, so the local server must be reachable from the internet:

```bash
npm run dev          # server on http://localhost:3000
ngrok http 3000      # copy the https://…ngrok-free.app URL
```

Set `PUBLIC_BASE_URL` in `.env` to the ngrok URL (no trailing slash):

```
PUBLIC_BASE_URL=https://your-subdomain.ngrok-free.app
```

Restart the server after changing `.env`.

### 3. Configure the Twilio number's voice webhook

Twilio Console → **Phone Numbers → Manage → Active numbers** → pick your number → **Voice Configuration**:

- **A Call Comes In**: `Webhook`
- **URL**: `https://your-subdomain.ngrok-free.app/voice`
- **HTTP method**: `POST`
- Save.

Now call the number. The agent greets you, asks about the business, builds the site, and texts you the preview link.

### 4. Run the test (no real call, no keys needed)

```bash
npm run test:relay
```

This starts the server in `MOCK_AGENT` mode, opens a WebSocket, and simulates a full ConversationRelay session: setup → caller describes a bakery → interrupt mid-reply → "make it blue, add a menu" → "text me the preview link". It then checks the site was created and updated, and the preview page renders it.

## Deploy to Render

The app needs a **persistent** server (the ConversationRelay WebSocket stays open for the whole call), so deploy it on Render or Railway — not on serverless/Vercel.

The repo ships a `render.yaml` Blueprint: a free Web Service plus a free PostgreSQL database (sites and calls persist in Postgres when `DATABASE_URL` is set; otherwise the app falls back to a local JSON file, which Render's free tier wipes on every deploy).

1. Push this repo to GitHub.
2. Render dashboard → **New → Blueprint** → pick the repo → **Apply**. This creates the `siteoncall` web service and the `siteoncall-db` database, with `DATABASE_URL` wired up automatically.
3. When prompted (or later under **Environment**), set the secrets: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `GEMINI_API_KEY`. `NODE_ENV=production`, `PUBLIC_BASE_URL=https://siteoncall.onrender.com`, and `GEMINI_MODEL=gemini-2.5-flash` are already in `render.yaml`.
4. Deploy. In production, `/voice` refuses unauthenticated requests: `TWILIO_AUTH_TOKEN` must be set (the webhook returns 503 without it) and Twilio signature validation is always enforced.
5. Point the Twilio number's voice webhook at `https://siteoncall.onrender.com/voice` (HTTP POST).

Notes:
- The Render free tier sleeps after inactivity — use a paid instance (or a keep-alive ping) so calls always connect.
- Render's free PostgreSQL expires after 90 days — renew/recreate it from the dashboard before then if the demo is still live.
- If Render gives the service a different domain than `siteoncall.onrender.com`, update `PUBLIC_BASE_URL` in the dashboard to the real URL (the TwiML WebSocket URL and SMS preview links come from it).

## Demo

- **Demo phone number**: `+1 (555) 010-0000` — replace with your Twilio number after setup.
- **Live dashboard** (for the demo video): open `/dashboard` while a call is in progress. It shows recent calls, the live transcript, the agent's tool calls, and the site preview side by side, all updating in real time.
- **Try it**: call the number and say *"My business is called Sunny Bakery, we sell fresh bread and cakes in Austin."* Then try *"Make it blue"*, *"Add a menu section with sourdough for five dollars"*, and *"Text me the preview link."*

## Environment variables

| Variable | Required | What it is |
|---|---|---|
| `TWILIO_ACCOUNT_SID` | yes | Twilio Account SID |
| `TWILIO_AUTH_TOKEN` | yes | Twilio Auth Token (also used to validate webhook signatures) |
| `TWILIO_PHONE_NUMBER` | yes | Twilio number that receives the calls and sends the SMS |
| `GEMINI_API_KEY` | yes | Google Gemini API key |
| `GEMINI_MODEL` | no | Default: `gemini-2.5-flash` |
| `PUBLIC_BASE_URL` | yes | Public URL of this server (ngrok in dev, Render/Railway in prod) |
| `PORT` | no | Default: `3000` (Render/Railway set this automatically) |
| `MOCK_AGENT` | no | `true` = rule-based agent, no Gemini calls (used by the test script) |
| `TWILIO_VALIDATE_SIGNATURE` | no | `false` = skip webhook signature validation (local testing only) |

## License

MIT — see [LICENSE](LICENSE).
