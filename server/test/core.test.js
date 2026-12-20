import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { installFakeFetch, prices } from './fakes.js';
import { normalizeSymbol } from '../src/symbols.js';
import { clearCache } from '../src/http.js';
import * as market from '../src/market.js';
import { FileStore } from '../src/store.js';
import { createService } from '../src/service.js';
import { isMarketOpen } from '../src/clock.js';

before(() => installFakeFetch());

test('symbols', () => {
  assert.equal(normalizeSymbol('reliance'), 'RELIANCE.NS');
  assert.equal(normalizeSymbol('NSE:TCS'), 'TCS.NS');
  assert.equal(normalizeSymbol('BSE:500325'), '500325.BO');
  assert.equal(normalizeSymbol('^nsei'), '^NSEI');
  assert.equal(normalizeSymbol('M&M'), 'M&M.NS');
  assert.throws(() => normalizeSymbol('rm -rf /'));
  assert.throws(() => normalizeSymbol(''));
});

test('quote parsing', async () => {
  clearCache();
  const q = await market.getQuote('RELIANCE');
  assert.equal(q.price, 1500);
  assert.equal(q.previousClose, 1415);
  assert.equal(q.change, 85);
  assert.equal(q.changePct, 6.01);
  assert.equal(q.name, 'Reliance Industries Limited');
  const bad = await market.getQuotes(['RELIANCE', 'NOPE']);
  assert.ok(bad[1].error);
});

test('search keeps only Indian listings', async () => {
  const r = await market.searchSymbols('reliance');
  assert.deepEqual(r.map(x => x.symbol), ['RELIANCE.NS', 'RELIANCE.BO']);
});

test('news parsing strips source suffix', async () => {
  const n = await market.getNews('RELIANCE.NS', { name: 'Reliance Industries Limited' });
  assert.equal(n[0].title, 'Reliance shares jump after results');
  assert.equal(n[0].source, 'Economic Times');
  assert.equal(n[0].publishedAt, '2026-12-18T10:00:00.000Z');
});

test('watchlist, alerts and checks', async () => {
  const file = path.join(os.tmpdir(), `investraq-${process.pid}-${Date.now()}.json`);
  const sent = [];
  const svc = createService({ store: new FileStore(file), notify: async t => sent.push(...t) });
  const added = await svc.addStock('reliance', 'core holding idea');
  assert.equal(added.created, true);
  assert.equal(added.item.name, 'Reliance Industries Limited');
  assert.equal((await svc.addStock('RELIANCE.NS')).created, false);
  await svc.addStock('TCS');
  const wl = await svc.watchlistWithQuotes();
  assert.equal(wl.length, 2);
  assert.equal(wl[1].quote.price, 3100);

  await assert.rejects(svc.addAlert({ symbol: 'TCS', kind: 'buy', value: 1 }));
  await assert.rejects(svc.addAlert({ symbol: 'TCS', kind: 'above', value: -5 }));
  const a1 = await svc.addAlert({ symbol: 'RELIANCE', kind: 'above', value: 1450 });
  const a2 = await svc.addAlert({ symbol: 'TCS', kind: 'below', value: 3000 });
  const a3 = await svc.addAlert({ symbol: 'TCS', kind: 'move_pct', value: 2 });
  const r = await svc.checkAlerts();
  assert.equal(r.checked, 3);
  assert.deepEqual(r.triggered.map(t => t.id).sort(), [a1.id, a3.id].sort());
  assert.equal(sent.length, 2);
  const again = await svc.checkAlerts();
  assert.equal(again.checked, 1);
  assert.equal(again.triggered.length, 0);
  await svc.rearmAlert(a1.id);
  assert.equal((await svc.checkAlerts()).triggered.length, 1);

  const detail = await svc.stockDetail('RELIANCE', { range: '1mo' });
  assert.equal(detail.rangeChangePct, 7.14);
  assert.equal(detail.news.length, 2);
  assert.equal(detail.alerts.length, 1);

  const s = await svc.summary();
  assert.equal(s.stocks.length, 2);
  assert.equal(s.biggestMovers[0].symbol, 'RELIANCE.NS');

  assert.equal(await svc.removeStock('TCS'), true);
  assert.equal((await svc.listAlerts()).filter(a => a.symbol === 'TCS.NS').length, 0);
  assert.ok(a2);
  // Data survives a fresh store on the same file.
  const svc2 = createService({ store: new FileStore(file) });
  assert.equal((await svc2.listWatchlist()).length, 1);
});

test('market hours in IST', () => {
  assert.equal(isMarketOpen(new Date('2026-12-21T04:00:00Z')), true);   // Mon 09:30 IST
  assert.equal(isMarketOpen(new Date('2026-12-21T03:30:00Z')), false);  // Mon 09:00 IST
  assert.equal(isMarketOpen(new Date('2026-12-21T10:30:00Z')), false);  // Mon 16:00 IST
  assert.equal(isMarketOpen(new Date('2026-12-20T05:00:00Z')), false);  // Sunday
});

test('fixture sanity', () => assert.ok(prices['TCS.NS']));
