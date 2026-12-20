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

Live on Vercel (free Hobby plan): `https://investraq-seven.vercel.app`, project `investraq`, region Mumbai (bom1).
Storage is a private Vercel Blob store (`investraq-data`) holding one JSON file; Vercel sets its token itself.
The project is deployed by upload, not linked to this repo yet: to auto-deploy on push, give the Vercel GitHub app
access to this repo, then connect it in the project settings with Root Directory `server`.

Setup you do once:
1. Make a random token of 24+ characters. Add it in Vercel > investraq > Settings > Environment Variables as
   `INVESTRAQ_TOKEN` (Production), then redeploy. Until then the API answers 503 and only `/health` works.
2. Android app: Settings > server `https://investraq-seven.vercel.app` and the same token.
3. Claude: add a custom connector with URL `https://investraq-seven.vercel.app/mcp/<token>`.
4. Alerts while the market is open: add the same token as repo secret `INVESTRAQ_TOKEN` (Actions).

`https://investraq-seven.vercel.app/health?deep=1` checks the free data sources from the server.

Other hosts: `server/render.yaml` (Render, always on, checks alerts itself) or Supabase storage
(`sql/001_investraq.sql`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`). Optional Telegram alerts:
`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

## Android app

Every push to `main` that touches `app/` builds `Investraq.apk` and publishes it as release `apk-N`.
With the signing secrets set (`INVESTRAQ_KEYSTORE_B64`, `INVESTRAQ_KEYSTORE_PASSWORD`, `INVESTRAQ_KEY_ALIAS`,
`INVESTRAQ_KEY_PASSWORD`) each APK installs over the last; without them it builds a debug APK.

In the app, open Settings and enter the server address and token.
