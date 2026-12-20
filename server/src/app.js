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

export function createApp({ svc, token = process.env.INVESTRAQ_TOKEN, production = process.env.NODE_ENV === 'production' }) {
  if (production && (!token || token.length < 24)) throw new Error('Set INVESTRAQ_TOKEN (24+ characters) before running in production');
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
    if (!token) return next(); // local development only
    const given = tokenFrom(req);
    if (given && safeEqual(given, token)) return next();
    res.status(401).json({ error: 'Missing or wrong Investraq token' });
  };
  const h = fn => async (req, res) => {
    try { res.json(await fn(req)); }
    catch (e) { res.status(/valid|must|empty/i.test(e.message) ? 400 : 502).json({ error: e.message }); }
  };

  app.get('/health', (req, res) => res.json({ ok: true, name: 'investraq', time: new Date().toISOString() }));

  const api = express.Router();
  api.use(auth);
  api.get('/watchlist', h(() => svc.watchlistWithQuotes()));
  api.post('/watchlist', h(req => svc.addStock(req.body?.symbol, req.body?.note)));
  api.delete('/watchlist/:symbol', h(async req => ({ removed: await svc.removeStock(req.params.symbol) })));
  api.get('/search', h(req => svc.search(String(req.query.q || ''))));
  api.get('/stock/:symbol', h(req => svc.stockDetail(req.params.symbol, { range: String(req.query.range || '1mo') })));
  api.get('/news/:symbol', h(req => svc.news(req.params.symbol, { limit: Number(req.query.limit) || 10 })));
  api.get('/summary', h(() => svc.summary()));
  api.get('/alerts', h(() => svc.listAlerts()));
  api.post('/alerts', h(req => svc.addAlert(req.body || {})));
  api.delete('/alerts/:id', h(async req => ({ removed: await svc.removeAlert(req.params.id) })));
  api.post('/alerts/:id/rearm', h(req => svc.rearmAlert(req.params.id)));
  api.post('/alerts/check', h(() => svc.checkAlerts()));
  app.use('/api', api);

  // MCP over Streamable HTTP, stateless (works on serverless hosts too).
  // Claude.ai custom connectors cannot send a header, so the token may also sit in the path: /mcp/<token>.
  const mcpHandler = async (req, res) => {
    if (req.method !== 'POST') return res.status(405).set('Allow', 'POST').json({ error: 'Use POST' });
    const server = createMcpServer(svc);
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
