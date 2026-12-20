// Small fetch wrapper with timeout and a short in-memory cache.
const cache = new Map();
const UA = 'Mozilla/5.0 (compatible; Investraq/0.1; personal research tool)';

export async function fetchText(url, { ttlMs = 0, timeoutMs = 8000, fetchImpl = globalThis.fetch } = {}) {
  const now = Date.now();
  const hit = cache.get(url);
  if (ttlMs && hit && hit.expires > now) return hit.body;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`Upstream ${res.status} for ${new URL(url).host}`);
    const body = await res.text();
    if (ttlMs) cache.set(url, { body, expires: now + ttlMs });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson(url, opts) {
  return JSON.parse(await fetchText(url, opts));
}

export function clearCache() { cache.clear(); }
