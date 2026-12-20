import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlobStore } from '../src/store.js';

// Fake @vercel/blob: one in-memory object store.
function fakeBlob() {
  const files = new Map();
  return {
    files,
    async get(path, opts) {
      assert.equal(opts.access, 'private');
      if (!files.has(path)) { const e = new Error('Vercel Blob: The requested blob does not exist'); e.name = 'BlobNotFoundError'; throw e; }
      return { statusCode: 200, stream: new Response(files.get(path)).body };
    },
    async put(path, body, opts) {
      assert.equal(opts.access, 'private'); assert.equal(opts.allowOverwrite, true); assert.equal(opts.addRandomSuffix, false);
      files.set(path, body); return { pathname: path };
    }
  };
}

test('blob store round trip', async () => {
  const b = fakeBlob();
  const s1 = new BlobStore('investraq/data.json', b);
  assert.deepEqual(await s1.listWatchlist(), []);
  await s1.addToWatchlist({ symbol: 'INFY.NS', name: 'Infosys' });
  const a = await s1.addAlert({ symbol: 'INFY.NS', kind: 'above', value: 2000 });
  const s2 = new BlobStore('investraq/data.json', b);
  assert.equal((await s2.listWatchlist())[0].symbol, 'INFY.NS');
  assert.equal((await s2.listAlerts())[0].id, a.id);
  assert.equal(await s2.removeFromWatchlist('INFY.NS'), true);
  assert.equal((await new BlobStore('investraq/data.json', b).listAlerts()).length, 0);
});
