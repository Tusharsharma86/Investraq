# Investraq

Personal stock research for Indian markets (NSE/BSE): a watchlist, an MCP server so Claude can read it, and an Android app.

**Research and alerts only.** Investraq has no order, trade or broker code, and never will.

## What's here

| Folder | What it is |
|---|---|
| `server/` | Node server: REST API for the app, MCP endpoint for Claude, alert checks |
| `app/` | Android app (Capacitor): watchlist, prices, chart, news, alerts |
| `server/sql/001_investraq.sql` | Database tables (Supabase/Postgres), RLS on |
| `.github/workflows/` | Server tests, APK build + release, scheduled alert check |

## Data sources (free, no API key)

- Prices, charts, symbol search: Yahoo Finance public endpoints. Unofficial and delayed; they can change or rate-limit without notice.
- News: Google News RSS, India edition.

Symbols are Yahoo-style: `RELIANCE.NS` (NSE), `500325.BO` (BSE), `^NSEI` (Nifty 50). A bare `RELIANCE` means NSE.

## MCP tools (for Claude)

`watchlist_list`, `watchlist_add`, `watchlist_remove`, `search_stocks`, `get_quotes`, `get_news`, `stock_detail`,
`watchlist_summary`, `alerts_list`, `alert_add`, `alert_remove`, `alerts_check`.

Add it in Claude as a custom connector with the URL `https://<your-server>/mcp/<INVESTRAQ_TOKEN>`
(claude.ai custom connectors can't send a header, so the token goes in the path; keep that URL private).

## Run locally

```bash
cd server
npm ci
npm test
INVESTRAQ_TOKEN=$(openssl rand -hex 24) npm start   # http://localhost:8787
```

Without Supabase settings it stores data in `server/data/investraq.json`.

## Deploy

Two ways, both need `INVESTRAQ_TOKEN` (24+ random characters):

1. **Free:** Vercel (project root `server/`, uses `vercel.json`) + a Supabase project for storage
   (run `sql/001_investraq.sql`, then set `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`).
   Vercel sleeps between calls, so set the repo variable `INVESTRAQ_URL` and secret `INVESTRAQ_TOKEN`
   to turn on the `Alert check` workflow (every 15 min during market hours).
2. **Always on:** Render Starter (`server/render.yaml`), checks alerts itself every 10 min during market hours.

Optional Telegram alerts: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

## Android app

Every push to `main` that touches `app/` builds `Investraq.apk` and publishes it as release `apk-N`.
With the signing secrets set (`INVESTRAQ_KEYSTORE_B64`, `INVESTRAQ_KEYSTORE_PASSWORD`, `INVESTRAQ_KEY_ALIAS`,
`INVESTRAQ_KEY_PASSWORD`) each APK installs over the last; without them it builds a debug APK.

In the app, open Settings and enter the server address and token.
