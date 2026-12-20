// Fake upstreams for tests: no network needed.
export const realFetch = globalThis.fetch;

const day = 86400;
function chart(symbol, name, closes, extra = {}) {
  const t0 = 1765000000;
  return {
    chart: { result: [{
      meta: { symbol, longName: name, currency: 'INR', regularMarketPrice: closes.at(-1), chartPreviousClose: closes[0],
        regularMarketDayHigh: Math.max(...closes) + 5, regularMarketDayLow: Math.min(...closes) - 5,
        fiftyTwoWeekHigh: 1600, fiftyTwoWeekLow: 1100, regularMarketTime: t0 + closes.length * day, ...extra },
      timestamp: closes.map((_, i) => t0 + i * day),
      indicators: { quote: [{ close: closes }] }
    }], error: null }
  };
}

export const prices = { '^NSEI': [26000, 26100, 26050, 26200, 26300], 'RELIANCE.NS': [1400, 1410, 1420, 1415, 1500], 'TCS.NS': [3200, 3190, 3180, 3170, 3100] };
const names = { 'RELIANCE.NS': 'Reliance Industries Limited', 'TCS.NS': 'Tata Consultancy Services Limited' };

const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>x</title>
<item><title>Reliance shares jump after results - Economic Times</title><link>https://news.example/1</link><pubDate>Fri, 18 Dec 2026 10:00:00 GMT</pubDate><source url="https://economictimes.indiatimes.com">Economic Times</source></item>
<item><title>Reliance Jio plan update - Mint</title><link>https://news.example/2</link><pubDate>Thu, 17 Dec 2026 09:00:00 GMT</pubDate><source url="https://livemint.com">Mint</source></item>
</channel></rss>`;

export const calls = [];
export function installFakeFetch() {
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    calls.push(u.toString());
    if (u.hostname.endsWith('finance.yahoo.com') && u.pathname.startsWith('/v8/finance/chart/')) {
      const sym = decodeURIComponent(u.pathname.split('/').pop());
      if (!prices[sym]) return new Response(JSON.stringify({ chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } }), { status: 404 });
      return Response.json(chart(sym, names[sym], prices[sym]));
    }
    if (u.hostname.endsWith('finance.yahoo.com') && u.pathname === '/v1/finance/search') {
      return Response.json({ quotes: [
        { symbol: 'RELIANCE.NS', longname: 'Reliance Industries Limited', quoteType: 'EQUITY' },
        { symbol: 'RELIANCE.BO', shortname: 'RELIANCE INDS', quoteType: 'EQUITY' },
        { symbol: 'RIGD.IL', shortname: 'Reliance GDR', quoteType: 'EQUITY' }
      ] });
    }
    if (u.hostname === 'news.google.com') return new Response(rss, { headers: { 'content-type': 'application/rss+xml' } });
    if (u.hostname === 'api.telegram.org') return Response.json({ ok: true });
    return realFetch(url, init);
  };
}
