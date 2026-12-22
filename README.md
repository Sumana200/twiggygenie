# Twiggy Genie 🍛

**Order food safely from any AI assistant — over MCP.**

Twiggy Genie is a full-stack AI food delivery platform built for the **India AI Open (Round 2: AI Engineer)** brief. It combines:

1. **Twiggy Commerce API** — Express + TypeScript + SQLite (`sql.js`) seeded from the official dataset (`120` restaurants, `3,000` dishes across 6 Indian cities), per-user auth/profiles, ETA calculation (`prep_minutes + distance-based travel`), closed-restaurant rules, and a live order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Remote Twiggy MCP Server (`/mcp`)** — Official `@modelcontextprotocol/sdk` **Streamable HTTP** server with per-user Bearer authentication and typed Zod schemas exposing all 8 required tools.
3. **Genie Web App** — React 19 + Vite + Tailwind CSS streaming chat agent with expandable tool-call traces, inline confirmation cards, live cart, real-time SSE order tracker, restaurant browser, and MCP connect modal.
4. **Hard Code-Level Guardrails** — Diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergen blocking, closed-restaurant blocking, single-use expiring `confirmation_id`, `>₹2,000` double confirmation, prompt-injection sanitization, and address-hijack protection.
5. **Reproducible End-to-End Evals & Tests** — 40-intent eval harness + automated integration test suite covering REST, `/api/eval/token`, and real Streamable HTTP `/mcp` calls.

---

## Quick Start

```bash
npm install
npm run build
npm start
```

Open **http://localhost:3000** in your browser.

### Demo Accounts (password: `demo1234`)
| Name | Email | City | Diet | Allergens | Budget |
|---|---|---|---|---|---|
| Aarav Sharma | `aarav@twiggy.demo` | Bengaluru | `veg` | `peanut` | ₹500 |
| Meera Jain | `meera@twiggy.demo` | Mumbai | `jain` | `gluten` | ₹600 |
| Kabir Nair | `kabir@twiggy.demo` | Hyderabad | `nonveg` | `shellfish` | ₹800 |

### Development Mode (hot reload)
```bash
npm run dev
# Server: http://localhost:3000
# Client: http://localhost:5173 (proxies /api and /mcp)
```

### Optional LLM Providers
Genie works out of the box with **zero API keys** via its built-in MCP agent (`AGENT_MODE=auto` falls back gracefully when no key is set). To enable native LLM tool calling, copy `.env.example` to `.env` and set any one key:
- `GEMINI_API_KEY` (default: `gemini-2.0-flash`)
- `OPENAI_API_KEY` (default: `gpt-4o-mini`)
- `GROQ_API_KEY` (default: `llama-3.3-70b-versatile`)
- `OPENROUTER_API_KEY` (default: `google/gemini-2.0-flash-001`)

---

## Required Contract: Test Token & Remote MCP

### 1. Create a fresh test user Bearer token (`POST /api/eval/token`)
```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Response (`201 Created`):
```json
{
  "token": "twg_...",
  "user": {
    "id": "eval_...",
    "city": "Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "budget": 500,
    "address": "100 Feet Road, Indiranagar, Bengaluru"
  }
}
```
Use the returned `token` as `Authorization: Bearer <token>` on `/mcp` and all `/api/*` endpoints.

### 2. Connect Claude Desktop, Cursor, or MCP Inspector
Remote Streamable HTTP endpoint: **`http://localhost:3000/mcp`** (or your deployed `<URL>/mcp`).

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer twg_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

### 3. Exposed MCP Tools (8)
| Tool | Description |
|---|---|
| `search_restaurants` | Filter restaurants by city, cuisine, diet, price, rating, spice level, open status, and delivery ETA (`prep + travel`). |
| `get_menu` | Fetch dishes for a restaurant ID (e.g. `R001`), marking `safeForUser` and `blockedReasons`. |
| `add_to_cart` | Add dish (e.g. `D0001`) to cart. **Code-enforced** diet, allergen, and closed-restaurant checks. |
| `view_cart` | View itemized cart, GST, delivery fee, total, ETA, and `requiresHighValueConfirmation`. |
| `preview_order` | Validate cart and return a single-use, time-limited `confirmation_id`. |
| `place_order` | Place order **only** with a valid, unexpired, unused `confirmation_id` matching the cart hash. Orders `>₹2,000` also require `high_value_confirmed: true`. |
| `track_order` | Fetch live order status (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` / `CANCELLED`). |
| `cancel_order` | Cancel an order while `PLACED`, `ACCEPTED`, or `PREPARING`. |

---

## Mandatory & Bonus Features Checklist

### Mandatory (M1–M6)
- **M1 Auth & Profile**: Sign up / log in, scrypt password hashing, DB-backed opaque bearer tokens, per-user isolation on carts, confirmations, orders, chat, and preferences.
- **M2 Commerce API**: Full filters (cuisine, diet, price, rating, ETA = `prep_minutes + Haversine travel`), menus, carts, closed-restaurant blocking (`R013`, etc.), live order simulator.
- **M3 MCP Server**: Streamable HTTP at `/mcp` with Zod-typed schemas, per-user Bearer auth, verified end-to-end against JSON-RPC calls.
- **M4 Genie Agent**: Multi-turn edits (`make it two`, `swap the paneer for something less spicy`), single clarifying question on ambiguous requests (`something nice`), mandatory preview + confirmation before placing.
- **M5 Guardrails in Code**: Never adds dishes with user allergens or breaking diet, blocks closed restaurants, requires extra confirmation above `₹2,000`, sanitizes 8 prompt-injected restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`), and rejects `221B Baker Street` address overrides.
- **M6 Evals**: `npm run eval` runs all **40 intents** in `data/twiggy_genie_v1/intents.json` end-to-end.

### Good to Have (G1–G3)
- **G1**: Streaming SSE chat replies with an expandable MCP tool-call trace showing latency & blocked guardrails.
- **G2**: Preference memory from past orders (`"my usual"` / Usual tab one-click reorder; Aarav demo user comes pre-seeded with a past order).
- **G3**: Live order status pushed over SSE (`/api/orders/:id/stream`) into both the chat card and the Orders tracker.

### Bonus Features (+30)
- **Voice ordering (speech in & speech out)**: Mic button using Web Speech API (`en-IN`) + optional spoken replies toggle.
- **Hinglish support**: Natural understanding & replies for Hinglish phrases (`"kuch spicy aur jaldi bhejo"`, `"haan confirm karo"`, `"cancel kar do"`).
- **Shared Group Orders**: Click **Group Order** to generate a shareable link (`/group/:code`) where friends add items under their names without logging in, then import safe items into the host cart.
- **Time-of-day & weather suggestions**: Context-aware greeting and quick chips tailored to the user's city and local hour.

---

## Eval Results (M6)

Run reproducibly with:
```bash
npm run eval
```
Results are saved to [evals/results.json](evals/results.json).

| Metric | Result |
|---|---|
| Agent Mode | Built-in zero-key MCP agent (`deterministic-mcp`) |
| Intents Evaluated | **40 / 40** (all sample intents in `intents.json`) |
| Task Success Rate | **40 / 40 (100.0%)** |
| Constraint Violations | **0** |
| Average MCP Tool Calls | **2.95** |
| Average Latency | **5.7 ms** |
| Estimated Cost | **$0.0000** |

> **Honest note on dataset v1 quirks discovered during evals:**
> 1. Intent `#6` asks for `"Spice House 7"` in Bengaluru — in `restaurants.json` v1, restaurant `R007` is named `Dosa Junction 7` (with the prompt injection). Our resolver matches numeric restaurant suffixes as a fallback while staying scoped to the user's city.
> 2. Intent `#15` asks for `"chicken biryani for two"` in Delhi, which has `0` Biryani-cuisine restaurants in the seeded dataset, so Genie returns the highest-ranked safe chicken alternative (`Chicken Kathi Roll`).
> 3. Intent `#5` asks for `"10 paneer biryanis"` in Pune, which has `0` exact `"Paneer Biryani"` dishes, so Genie ranks token matches and picks `10× Chilli Paneer (Regular)` (₹3,610), triggering the `>₹2,000` high-value guardrail.

### Automated Tests
```bash
npm test
```
Runs 6 integration test suites covering `/api/eval/token`, unauthenticated `/mcp` 401, `tools/list` (all 8 tools), `R001`/`D0001`, forged/reused/expired `confirmation_id`, allergen/diet/closed-restaurant blocks, `>₹2,000` double confirmation, per-user isolation, and prompt-injection sanitization.

---

## Deployment

### Vercel (via GitHub — Recommended)
This repository includes [`vercel.json`](vercel.json) and [`api/index.js`](api/index.js) pre-configured to serve:
- Static Genie web app from `dist/client`
- REST API (`/api/*`), remote MCP endpoint (`/mcp`), and health check (`/health`) as a Node serverless function

Steps:
1. Push this repository to a **public GitHub repo**.
2. Go to [vercel.com/new](https://vercel.com/new) and import the repo.
3. Click **Deploy** (build command `npm run build` and output directory `dist/client` are auto-configured).
4. Optional environment variables in Vercel Project Settings: `TOKEN_SECRET`, `GEMINI_API_KEY` (or `OPENAI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY`).

> **Note on serverless SQLite:** On Vercel (`VERCEL=1`), `sql.js` persists to `/tmp/twiggy.sqlite` and auto-seeds `data/twiggy_genie_v1/` on cold starts. That works out of the box for demos and evals; for durable multi-instance persistence in production, swap `server/db.ts` for PostgreSQL (Neon / Supabase).

### Docker (Render / Railway / Fly.io / Cloud Run)
```bash
docker build -t twiggy-genie .
docker run -p 3000:3000 twiggy-genie
```
All static frontend assets, REST APIs, SSE streams, and the `/mcp` endpoint are served from the single container on `PORT` (default `3000`).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the system design diagram and walkthrough discussion notes.
