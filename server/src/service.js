// The research logic shared by the REST API (app) and the MCP server (Claude).
// Research and alerts only: there is deliberately no order, trade or broker code here.
import { normalizeSymbol, exchangeOf } from './symbols.js';
import * as market from './market.js';

export const ALERT_KINDS = ['above', 'below', 'move_pct'];

export function createService({ store, mkt = market, notify = async () => {} }) {
  async function addStock(symbolIn, note) {
    const symbol = normalizeSymbol(symbolIn);
    let name = null;
    try { name = (await mkt.getQuote(symbol)).name; } catch { /* keep going: data source may be down */ }
    return store.addToWatchlist({ symbol, name, exchange: exchangeOf(symbol), note });
  }

  async function removeStock(symbolIn) { return store.removeFromWatchlist(normalizeSymbol(symbolIn)); }

  async function watchlistWithQuotes() {
    const list = await store.listWatchlist();
    const quotes = await mkt.getQuotes(list.map(w => w.symbol));
    return list.map((w, i) => ({ ...w, quote: quotes[i] }));
  }

  async function stockDetail(symbolIn, { range = '1mo', newsLimit = 8 } = {}) {
    const symbol = normalizeSymbol(symbolIn);
    const [chart, alerts] = await Promise.all([mkt.getChart(symbol, range), store.listAlerts()]);
    let news = [], newsError = null;
    try { news = await mkt.getNews(symbol, { name: chart.name, limit: newsLimit }); } catch (e) { newsError = e.message; }
    const first = chart.points[0]?.c, last = chart.points.at(-1)?.c;
    return {
      ...chart,
      rangeChangePct: market.pct(last, first),
      news, newsError,
      alerts: alerts.filter(a => a.symbol === symbol)
    };
  }

  // A plain-data digest Claude can reason over. No buy/sell advice is generated here.
  async function summary({ symbols, newsPerStock = 3 } = {}) {
    const list = symbols?.length ? symbols.map(s => ({ symbol: normalizeSymbol(s) })) : await store.listWatchlist();
    const out = [];
    for (const w of list) {
      const row = { symbol: w.symbol };
      try {
        const c = await mkt.getChart(w.symbol, '1mo');
        const first = c.points[0]?.c, last = c.points.at(-1)?.c;
        Object.assign(row, {
          name: c.name, price: c.price, changePct: c.changePct, monthChangePct: market.pct(last, first),
          high52w: c.high52w, low52w: c.low52w,
          offHigh52wPct: market.pct(c.price, c.high52w), marketTime: c.marketTime
        });
        row.news = await mkt.getNews(w.symbol, { name: c.name, limit: newsPerStock, days: 3 }).catch(e => ({ error: e.message }));
      } catch (e) { row.error = e.message; }
      out.push(row);
    }
    const movers = out.filter(r => r.changePct != null).sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
    return { asOf: new Date().toISOString(), stocks: out, biggestMovers: movers.slice(0, 3).map(r => ({ symbol: r.symbol, changePct: r.changePct })) };
  }

  async function addAlert({ symbol: symbolIn, kind, value, note }) {
    const symbol = normalizeSymbol(symbolIn);
    if (!ALERT_KINDS.includes(kind)) throw new Error(`Alert kind must be one of ${ALERT_KINDS.join(', ')}`);
    const v = Number(value);
    if (!Number.isFinite(v) || v <= 0) throw new Error('Alert value must be a positive number');
    const inList = (await store.listWatchlist()).some(w => w.symbol === symbol);
    if (!inList) await addStock(symbol);
    return store.addAlert({ symbol, kind, value: v, note });
  }

  function isHit(alert, quote) {
    if (quote?.price == null) return false;
    if (alert.kind === 'above') return quote.price >= alert.value;
    if (alert.kind === 'below') return quote.price <= alert.value;
    if (alert.kind === 'move_pct') return quote.changePct != null && Math.abs(quote.changePct) >= alert.value;
    return false;
  }

  // Checks active alerts once. Each alert fires once, then is switched off until re-armed.
  async function checkAlerts() {
    const active = (await store.listAlerts()).filter(a => a.active);
    if (!active.length) return { checked: 0, triggered: [] };
    const symbols = [...new Set(active.map(a => a.symbol))];
    const quotes = Object.fromEntries((await mkt.getQuotes(symbols)).map(q => [q.symbol, q]));
    const triggered = [];
    for (const a of active) {
      const q = quotes[a.symbol];
      if (!isHit(a, q)) continue;
      const updated = await store.updateAlert(a.id, { active: false, triggered_at: new Date().toISOString(), triggered_price: q.price });
      triggered.push({ ...updated, name: q.name, changePct: q.changePct });
    }
    if (triggered.length) await notify(triggered).catch(() => {});
    return { checked: active.length, triggered };
  }

  return {
    addStock, removeStock, watchlistWithQuotes, stockDetail, summary, addAlert, checkAlerts, isHit,
    listWatchlist: () => store.listWatchlist(),
    listAlerts: () => store.listAlerts(),
    removeAlert: id => store.removeAlert(id),
    rearmAlert: id => store.updateAlert(id, { active: true, triggered_at: null, triggered_price: null }),
    search: q => mkt.searchSymbols(q),
    quote: s => mkt.getQuote(s),
    news: (s, o) => mkt.getNews(s, o)
  };
}
