import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { installFakeFetch, realFetch } from './fakes.js';
import { FileStore } from '../src/store.js';
import { createService } from '../src/service.js';
import { createApp } from '../src/app.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const TOKEN = 'test-token-0123456789abcdefghij';
let server, base;

before(async () => {
  installFakeFetch();
  const svc = createService({ store: new FileStore(path.join(os.tmpdir(), `investraq-http-${process.pid}-${Date.now()}.json`)) });
  const app = createApp({ svc, token: TOKEN });
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = (p, init = {}) => realFetch(base + p, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers || {}) } });
const authed = (p, init = {}) => call(p, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, ...(init.headers || {}) } });

test('production refuses to start without a strong token', () => {
  assert.throws(() => createApp({ svc: {}, token: 'short', production: true }));
});

test('health is open, API needs the token', async () => {
  assert.equal((await call('/health')).status, 200);
  assert.equal((await call('/api/watchlist')).status, 401);
  assert.equal((await call('/api/watchlist', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await authed('/api/watchlist')).status, 200);
});

test('REST flow', async () => {
  let r = await authed('/api/watchlist', { method: 'POST', body: JSON.stringify({ symbol: 'RELIANCE' }) });
  assert.equal(r.status, 200);
  r = await authed('/api/watchlist', { method: 'POST', body: JSON.stringify({ symbol: '../../etc' }) });
  assert.equal(r.status, 400);
  const wl = await (await authed('/api/watchlist')).json();
  assert.equal(wl[0].quote.price, 1500);
  const alert = await (await authed('/api/alerts', { method: 'POST', body: JSON.stringify({ symbol: 'RELIANCE', kind: 'above', value: 1000 }) })).json();
  const chk = await (await authed('/api/alerts/check', { method: 'POST' })).json();
  assert.equal(chk.triggered[0].id, alert.id);
  const detail = await (await authed('/api/stock/RELIANCE.NS?range=5d')).json();
  assert.equal(detail.news.length, 2);
  const s = await (await authed('/api/search?q=reliance')).json();
  assert.equal(s.length, 2);
  assert.equal((await call('/api/search', { method: 'OPTIONS' })).status, 204);
});

test('MCP over HTTP, token in path, no trading tools', async () => {
  const unauth = await call('/mcp', { method: 'POST', body: '{}' });
  assert.equal(unauth.status, 401);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp/${TOKEN}`), { fetch: realFetch }));
  const { tools } = await client.listTools();
  const names = tools.map(t => t.name);
  assert.ok(names.includes('watchlist_add') && names.includes('watchlist_summary') && names.includes('alert_add'));
  assert.ok(!names.some(n => /order|trade|buy|sell|broker/i.test(n)));
  const add = await client.callTool({ name: 'watchlist_add', arguments: { symbol: 'TCS' } });
  assert.ok(!add.isError);
  const sum = await client.callTool({ name: 'watchlist_summary', arguments: {} });
  const body = JSON.parse(sum.content[0].text);
  assert.equal(body.stocks.length, 2);
  const bad = await client.callTool({ name: 'get_quotes', arguments: { symbols: ['NOPE'] } });
  assert.ok(JSON.parse(bad.content[0].text)[0].error);
  const det = await client.callTool({ name: 'stock_detail', arguments: { symbol: 'RELIANCE', range: '1mo' } });
  assert.ok(!det.isError);
  await client.close();
});
