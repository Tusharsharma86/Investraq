// HTTP layer: REST API for the Android app, /mcp for Claude, /health for uptime checks.
import express from 'express';
import crypto from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpServer } from './mcp.js';

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function createApp({ svc, svcFactory, token = process.env.INVESTRAQ_TOKEN, production = process.env.NODE_ENV === 'production' || !!process.env.VERCEL }) {
  // In production a missing or weak token locks everything except /health, rather than running open.
  const locked = production && (!token || token.length < 24);
  const getSvc = svcFactory || (() => svc);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // The app runs from https://localhost inside Android; any origin may call, the token is what guards access.
  app.use((req, res, next) => {
    res.set('Access-Control-Allow-Origin', '*');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version');
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.set('Access-Control-Expose-Headers', 'Mcp-Session-Id');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const tokenFrom = req => {
    const h = req.get('authorization') || '';
    if (h.startsWith('Bearer ')) return h.slice(7).trim();
    return req.params.key || req.query.key || null;
  };
  const auth = (req, res, next) => {
    if (locked) return res.status(503).json({ error: 'Server not set up: add INVESTRAQ_TOKEN (24+ characters) in the host settings, then redeploy' });
    req.svc = getSvc();
    if (!token) return next(); // local development only
    const given = tokenFrom(req);
    if (given && safeEqual(given, token)) return next();
    res.status(401).json({ error: 'Missing or wrong Investraq token' });
  };
  const h = fn => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { res.status(/valid|must|empty/i.test(e.message) ? 400 : 502).json({ error: e.message }); }
  };

  app.get('/health', async (req, res) => {
    const out = { ok: true, name: 'investraq', time: new Date().toISOString(), tokenSet: !locked };
    // ?deep=1 checks the free data sources from this host (a market index only; no personal data).
    if (req.query.deep) {
      const s = getSvc();
      out.prices = await s.quote('^NSEI').then(q => ({ ok: q.price != null, marketTime: q.marketTime }), e => ({ ok: false, error: e.message }));
      out.news = await s.news('^NSEI', { name: 'Nifty 50', limit: 3 }).then(n => ({ ok: n.length > 0, items: n.length }), e => ({ ok: false, error: e.message }));
      out.search = await s.search('Infosys').then(r => ({ ok: r.length > 0 }), e => ({ ok: false, error: e.message }));
      out.ok = out.prices.ok && out.news.ok;
    }
    res.status(out.ok ? 200 : 503).json(out);
  });

  const api = express.Router();
  api.use(auth);
  api.get('/watchlist', h(req => req.svc.watchlistWithQuotes()));
  api.post('/watchlist', h(req => req.svc.addStock(req.body?.symbol, req.body?.note)));
  api.delete('/watchlist/:symbol', h(async req => ({ removed: await req.svc.removeStock(req.params.symbol) })));
  api.get('/search', h(req => req.svc.search(String(req.query.q || ''))));
  api.get('/stock/:symbol', h(req => req.svc.stockDetail(req.params.symbol, { range: String(req.query.range || '1mo') })));
  api.get('/news/:symbol', h(req => req.svc.news(req.params.symbol, { limit: Number(req.query.limit) || 10 })));
  api.get('/summary', h(req => req.svc.summary()));
  api.get('/alerts', h(req => req.svc.listAlerts()));
  api.post('/alerts', h(req => req.svc.addAlert(req.body || {})));
  api.delete('/alerts/:id', h(async req => ({ removed: await req.svc.removeAlert(req.params.id) })));
  api.post('/alerts/:id/rearm', h(req => req.svc.rearmAlert(req.params.id)));
  api.post('/alerts/check', h(req => req.svc.checkAlerts()));
  app.use('/api', api);

  // MCP over Streamable HTTP, stateless (works on serverless hosts too).
  // Claude.ai custom connectors cannot send a header, so the token may also sit in the path: /mcp/<token>.
  const mcpHandler = async (req, res) => {
    if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').json({ error: 'Use POST' });
    const server = createMcpServer(req.svc);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  };
  app.all('/mcp', auth, mcpHandler);
  app.all('/mcp/:key', auth, mcpHandler);

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  return app;
}
