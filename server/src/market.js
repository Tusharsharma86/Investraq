// Market data for Indian stocks. Free, no API key:
//  - Prices and charts: Yahoo Finance public chart endpoint (unofficial, may change or rate-limit).
//  - Symbol search: Yahoo Finance public search endpoint.
//  - News: Google News RSS search, India edition.
// Research only. Nothing here talks to a broker.
import { XMLParser } from 'fast-xml-parser';
import { fetchJson, fetchText } from './http.js';
import { normalizeSymbol, exchangeOf, baseTicker } from './symbols.js';

const YQ = process.env.YAHOO_BASE || 'https://query1.finance.yahoo.com';
const YS = process.env.YAHOO_SEARCH_BASE || 'https://query2.finance.yahoo.com';
const GN = process.env.GOOGLE_NEWS_BASE || 'https://news.google.com';

const round = (n, d = 2) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10 ** d) / 10 ** d);
const pct = (a, b) => (a == null || !b ? null : round(((a - b) / b) * 100));

export function parseChart(json, symbol) {
  const r = json?.chart?.result?.[0];
  if (!r) {
    const msg = json?.chart?.error?.description || 'No data';
    throw new Error(`${symbol}: ${msg}`);
  }
  const m = r.meta || {};
  const closes = (r.indicators?.quote?.[0]?.close || []);
  const ts = r.timestamp || [];
  const points = ts.map((t, i) => ({ t: t * 1000, c: closes[i] })).filter(p => p.c != null);
  const price = m.regularMarketPrice ?? points.at(-1)?.c ?? null;
  const prev = m.chartPreviousClose ?? m.previousClose ?? null;
  // Day change uses the last two daily closes when available.
  const lastTwo = points.slice(-2);
  const dayPrev = lastTwo.length === 2 ? lastTwo[0].c : prev;
  return {
    symbol: m.symbol || symbol,
    name: m.longName || m.shortName || baseTicker(symbol),
    exchange: exchangeOf(symbol),
    currency: m.currency || 'INR',
    price: round(price),
    previousClose: round(dayPrev),
    change: round(price != null && dayPrev != null ? price - dayPrev : null),
    changePct: pct(price, dayPrev),
    dayHigh: round(m.regularMarketDayHigh),
    dayLow: round(m.regularMarketDayLow),
    high52w: round(m.fiftyTwoWeekHigh),
    low52w: round(m.fiftyTwoWeekLow),
    marketTime: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null,
    points
  };
}

export async function getChart(symbolIn, range = '1mo', opts = {}) {
  const symbol = normalizeSymbol(symbolIn);
  const allowed = { '5d': '1d', '1mo': '1d', '3mo': '1d', '6mo': '1d', '1y': '1wk', '5y': '1mo' };
  const interval = allowed[range] ? allowed[range] : (range = '1mo', '1d');
  const url = `${YQ}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
  const json = await fetchJson(url, { ttlMs: 60_000, ...opts });
  return parseChart(json, symbol);
}

export async function getQuote(symbolIn, opts = {}) {
  const c = await getChart(symbolIn, '5d', opts);
  const { points, ...quote } = c;
  return quote;
}

export async function getQuotes(symbols, opts = {}) {
  const results = await Promise.allSettled(symbols.map(s => getQuote(s, opts)));
  return results.map((r, i) => r.status === 'fulfilled'
    ? r.value
    : { symbol: symbols[i], error: r.reason?.message || 'failed' });
}

export async function searchSymbols(query, opts = {}) {
  if (!query || !query.trim()) return [];
  const url = `${YS}/v1/finance/search?q=${encodeURIComponent(query.trim())}&quotesCount=10&newsCount=0&region=IN&lang=en-IN`;
  const json = await fetchJson(url, { ttlMs: 10 * 60_000, ...opts });
  return (json.quotes || [])
    .filter(q => q.symbol && (q.symbol.endsWith('.NS') || q.symbol.endsWith('.BO') || q.symbol.startsWith('^')))
    .map(q => ({
      symbol: q.symbol,
      name: q.longname || q.shortname || q.symbol,
      exchange: exchangeOf(q.symbol),
      type: q.quoteType || null
    }));
}

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' });

export function parseNewsRss(text, limit = 10) {
  const doc = xml.parse(text);
  let items = doc?.rss?.channel?.item || [];
  if (!Array.isArray(items)) items = [items];
  return items.slice(0, limit).map(it => {
    const source = typeof it.source === 'object' ? it.source['#text'] : it.source;
    let title = String(it.title ?? '');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return {
      title,
      source: source || null,
      url: String(it.link ?? ''),
      publishedAt: it.pubDate ? new Date(it.pubDate).toISOString() : null
    };
  });
}

export async function getNews(symbolIn, { name, limit = 10, days = 7, ...opts } = {}) {
  const symbol = normalizeSymbol(symbolIn);
  const term = name ? `"${name.replace(/\b(Ltd|Limited|Ltd\.)$/i, '').trim()}"` : baseTicker(symbol);
  const q = `${term} (share OR stock OR results OR NSE) when:${Math.max(1, Math.min(30, days))}d`;
  const url = `${GN}/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
  const text = await fetchText(url, { ttlMs: 5 * 60_000, ...opts });
  return parseNewsRss(text, Math.max(1, Math.min(30, limit)));
}

export { round, pct };
