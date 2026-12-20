// Storage for one person's watchlist and alerts.
// - Vercel Blob (one private JSON file) when BLOB_READ_WRITE_TOKEN or Vercel OIDC + BLOB_STORE_ID is set.
// - Supabase (Postgres via its REST API) when SUPABASE_URL and SUPABASE_SERVICE_KEY are set.
// - Otherwise a local JSON file (DATA_FILE, default ./data/investraq.json). Good for local use;
//   on hosts without a persistent disk it resets on restart.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const emptyData = () => ({ watchlist: [], alerts: [] });

export class FileStore {
  constructor(file) { this.file = file; this.data = null; this.queue = Promise.resolve(); }
  async load() {
    if (this.data) return this.data;
    try { this.data = { ...emptyData(), ...JSON.parse(await fs.readFile(this.file, 'utf8')) }; }
    catch (e) { if (e.code !== 'ENOENT') throw e; this.data = emptyData(); }
    return this.data;
  }
  async save() {
    const run = async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(this.data, null, 2));
      await fs.rename(tmp, this.file);
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
  async listWatchlist() { return [...(await this.load()).watchlist].sort((a, b) => a.added_at.localeCompare(b.added_at)); }
  async addToWatchlist(item) {
    const d = await this.load();
    const existing = d.watchlist.find(w => w.symbol === item.symbol);
    if (existing) { Object.assign(existing, { note: item.note ?? existing.note, name: item.name ?? existing.name }); await this.save(); return { item: existing, created: false }; }
    const row = { symbol: item.symbol, name: item.name ?? null, exchange: item.exchange ?? null, note: item.note ?? null, added_at: new Date().toISOString() };
    d.watchlist.push(row); await this.save();
    return { item: row, created: true };
  }
  async removeFromWatchlist(symbol) {
    const d = await this.load();
    const before = d.watchlist.length;
    d.watchlist = d.watchlist.filter(w => w.symbol !== symbol);
    d.alerts = d.alerts.filter(a => a.symbol !== symbol);
    await this.save();
    return before !== d.watchlist.length;
  }
  async listAlerts() { return [...(await this.load()).alerts]; }
  async addAlert(a) {
    const d = await this.load();
    const row = { id: crypto.randomUUID(), symbol: a.symbol, kind: a.kind, value: a.value, note: a.note ?? null, active: true, created_at: new Date().toISOString(), triggered_at: null, triggered_price: null };
    d.alerts.push(row); await this.save();
    return row;
  }
  async updateAlert(id, patch) {
    const d = await this.load();
    const a = d.alerts.find(x => x.id === id);
    if (!a) return null;
    Object.assign(a, patch); await this.save();
    return a;
  }
  async removeAlert(id) {
    const d = await this.load();
    const before = d.alerts.length;
    d.alerts = d.alerts.filter(a => a.id !== id); await this.save();
    return before !== d.alerts.length;
  }
}

export class SupabaseStore {
  constructor(url, key, fetchImpl = globalThis.fetch) {
    this.base = `${url.replace(/\/$/, '')}/rest/v1`;
    this.key = key; this.fetch = fetchImpl;
  }
  async req(pathq, { method = 'GET', body, prefer } = {}) {
    const headers = { apikey: this.key, Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' };
    if (prefer) headers.Prefer = prefer;
    const res = await this.fetch(`${this.base}/${pathq}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`Database error ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  async listWatchlist() { return this.req('investraq_watchlist?select=*&order=added_at.asc'); }
  async addToWatchlist(item) {
    const existing = await this.req(`investraq_watchlist?symbol=eq.${encodeURIComponent(item.symbol)}&select=*`);
    if (existing.length) {
      const patch = {};
      if (item.note != null) patch.note = item.note;
      if (item.name != null) patch.name = item.name;
      if (!Object.keys(patch).length) return { item: existing[0], created: false };
      const [row] = await this.req(`investraq_watchlist?symbol=eq.${encodeURIComponent(item.symbol)}`, { method: 'PATCH', body: patch, prefer: 'return=representation' });
      return { item: row, created: false };
    }
    const [row] = await this.req('investraq_watchlist', { method: 'POST', body: { symbol: item.symbol, name: item.name ?? null, exchange: item.exchange ?? null, note: item.note ?? null }, prefer: 'return=representation' });
    return { item: row, created: true };
  }
  async removeFromWatchlist(symbol) {
    await this.req(`investraq_alerts?symbol=eq.${encodeURIComponent(symbol)}`, { method: 'DELETE' });
    const rows = await this.req(`investraq_watchlist?symbol=eq.${encodeURIComponent(symbol)}`, { method: 'DELETE', prefer: 'return=representation' });
    return rows.length > 0;
  }
  async listAlerts() { return this.req('investraq_alerts?select=*&order=created_at.asc'); }
  async addAlert(a) {
    const [row] = await this.req('investraq_alerts', { method: 'POST', body: { symbol: a.symbol, kind: a.kind, value: a.value, note: a.note ?? null }, prefer: 'return=representation' });
    return row;
  }
  async updateAlert(id, patch) {
    const rows = await this.req(`investraq_alerts?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', body: patch, prefer: 'return=representation' });
    return rows[0] || null;
  }
  async removeAlert(id) {
    const rows = await this.req(`investraq_alerts?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', prefer: 'return=representation' });
    return rows.length > 0;
  }
}

// Same data shape as FileStore, kept as one private JSON blob on Vercel Blob.
export class BlobStore extends FileStore {
  constructor(pathname = 'investraq/data.json', blob = null) {
    super(pathname); this.blob = blob;
  }
  async sdk() { return this.blob || (this.blob = await import('@vercel/blob')); }
  async load() {
    if (this.data) return this.data;
    const { get } = await this.sdk();
    let res = null;
    try { res = await get(this.file, { access: 'private', useCache: false }); }
    catch (e) { if (!/not found|does not exist/i.test(e.message || '') && e.name !== 'BlobNotFoundError') throw e; }
    if (res && res.statusCode === 200 && res.stream) {
      const text = await new Response(res.stream).text();
      this.data = { ...emptyData(), ...JSON.parse(text || '{}') };
    } else this.data = emptyData();
    return this.data;
  }
  async save() {
    const run = async () => {
      const { put } = await this.sdk();
      await put(this.file, JSON.stringify(this.data), {
        access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60
      });
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
}

export function makeStore(env = process.env) {
  if (env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID) return new BlobStore();
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) return new SupabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  return new FileStore(env.DATA_FILE || path.resolve('data/investraq.json'));
}
