// Investraq MCP server: lets Claude read the watchlist, prices, news and alerts.
// Research and alerts only. There are no tools for orders, trades or brokers, by design.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const INSTRUCTIONS = `Investraq is a personal stock research tool for Indian markets (NSE/BSE).
Symbols are Yahoo-style: RELIANCE.NS (NSE), 500325.BO (BSE), ^NSEI (Nifty 50). A bare symbol means NSE.
Prices come from a free delayed source and may lag; always say the time of a price you quote.
This server is for research and alerts only. It cannot and must not place, change or cancel trades.`;

const text = obj => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = e => ({ isError: true, content: [{ type: 'text', text: e?.message || String(e) }] });
const wrap = fn => async args => { try { return text(await fn(args)); } catch (e) { return fail(e); } };
const ro = { readOnlyHint: true, openWorldHint: true };

export function createMcpServer(svc) {
  const server = new McpServer({ name: 'investraq', version: '0.1.0' }, { instructions: INSTRUCTIONS });

  server.registerTool('watchlist_list', {
    title: 'Watchlist with prices',
    description: 'List the watchlist with the latest price, day change and 52-week range for each stock.',
    inputSchema: {}, annotations: ro
  }, wrap(() => svc.watchlistWithQuotes()));

  server.registerTool('watchlist_add', {
    title: 'Add stock to watchlist',
    description: 'Add a stock to the watchlist. Use search_stocks first if unsure of the symbol. Example symbols: TCS.NS, HDFCBANK, 500325.BO.',
    inputSchema: { symbol: z.string().describe('Stock symbol, e.g. INFY.NS'), note: z.string().max(280).optional().describe('Why it is on the list') },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }
  }, wrap(({ symbol, note }) => svc.addStock(symbol, note)));

  server.registerTool('watchlist_remove', {
    title: 'Remove stock from watchlist',
    description: 'Remove a stock from the watchlist, together with its alerts.',
    inputSchema: { symbol: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  }, wrap(async ({ symbol }) => ({ removed: await svc.removeStock(symbol) })));

  server.registerTool('search_stocks', {
    title: 'Find a stock symbol',
    description: 'Search NSE/BSE stocks and indices by company name or ticker.',
    inputSchema: { query: z.string().min(1) }, annotations: ro
  }, wrap(({ query }) => svc.search(query)));

  server.registerTool('get_quotes', {
    title: 'Latest prices',
    description: 'Latest price, day change, day range and 52-week range for one or more symbols (delayed).',
    inputSchema: { symbols: z.array(z.string()).min(1).max(25) }, annotations: ro
  }, wrap(async ({ symbols }) => Promise.all(symbols.map(s => svc.quote(s).catch(e => ({ symbol: s, error: e.message }))))));

  server.registerTool('get_news', {
    title: 'Recent news for a stock',
    description: 'Recent Indian news headlines for a stock, newest first, with source and link.',
    inputSchema: {
      symbol: z.string(),
      limit: z.number().int().min(1).max(30).optional(),
      days: z.number().int().min(1).max(30).optional().describe('How many days back, default 7')
    }, annotations: ro
  }, wrap(async ({ symbol, limit, days }) => {
    let name;
    try { name = (await svc.quote(symbol)).name; } catch { /* search by ticker instead */ }
    return svc.news(symbol, { name, limit, days });
  }));

  server.registerTool('stock_detail', {
    title: 'Stock detail',
    description: 'Price history over a range, change over that range, news and active alerts for one stock.',
    inputSchema: { symbol: z.string(), range: z.enum(['5d', '1mo', '3mo', '6mo', '1y', '5y']).optional() },
    annotations: ro
  }, wrap(async ({ symbol, range }) => {
    const d = await svc.stockDetail(symbol, { range });
    // Thin the price series so the reply stays small.
    const step = Math.max(1, Math.ceil(d.points.length / 60));
    return { ...d, points: d.points.filter((_, i) => i % step === 0 || i === d.points.length - 1) };
  }));

  server.registerTool('watchlist_summary', {
    title: 'Watchlist digest',
    description: 'One digest of the whole watchlist (or given symbols): price, day and 1-month change, distance from 52-week high, and the latest headlines. Use it for a briefing or before giving a research view.',
    inputSchema: { symbols: z.array(z.string()).max(25).optional(), newsPerStock: z.number().int().min(0).max(10).optional() },
    annotations: ro
  }, wrap(({ symbols, newsPerStock }) => svc.summary({ symbols, newsPerStock })));

  server.registerTool('alerts_list', {
    title: 'List alerts', description: 'All price alerts, active and already triggered.',
    inputSchema: {}, annotations: { ...ro, openWorldHint: false }
  }, wrap(() => svc.listAlerts()));

  server.registerTool('alert_add', {
    title: 'Add price alert',
    description: 'Add an alert. kind "above" or "below" takes a price in rupees; kind "move_pct" fires when the day move is at least that many percent either way. Adds the stock to the watchlist if missing.',
    inputSchema: {
      symbol: z.string(), kind: z.enum(['above', 'below', 'move_pct']), value: z.number().positive(),
      note: z.string().max(280).optional()
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
  }, wrap(args => svc.addAlert(args)));

  server.registerTool('alert_remove', {
    title: 'Remove alert', description: 'Delete an alert by id.',
    inputSchema: { id: z.string() },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  }, wrap(async ({ id }) => ({ removed: await svc.removeAlert(id) })));

  server.registerTool('alerts_check', {
    title: 'Check alerts now', description: 'Check all active alerts against current prices. Triggered alerts switch off.',
    inputSchema: {}, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
  }, wrap(() => svc.checkAlerts()));

  return server;
}
