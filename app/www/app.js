// Investraq app. Talks only to your own Investraq server. Research only: no trading anywhere.
(() => {
  'use strict';
  const Cap = window.Capacitor;
  const P = (Cap && Cap.Plugins) || {};
  const view = document.getElementById('view');
  const titleEl = document.getElementById('title');
  const backBtn = document.getElementById('back');

  // ---------- tiny DOM helper (text only, never innerHTML with data) ----------
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : String(kid));
    return n;
  }
  const show = (...nodes) => { view.replaceChildren(...nodes); window.scrollTo(0, 0); };
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
  }

  // ---------- settings ----------
  const cfg = {
    get url() { return (localStorage.getItem('iq_url') || '').replace(/\/+$/, ''); },
    get token() { return localStorage.getItem('iq_token') || ''; },
    save(url, token) { localStorage.setItem('iq_url', url.trim()); localStorage.setItem('iq_token', token.trim()); }
  };
  const configured = () => !!(cfg.url && cfg.token);

  async function api(path, opts = {}) {
    if (!configured()) throw new Error('Add your server address and token in Settings');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(cfg.url + '/api' + path, {
        method: opts.method || 'GET', signal: ctrl.signal,
        headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('Server error ' + res.status));
      return data;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('The server took too long. A free server may be waking up; try again in a minute.');
      throw e;
    } finally { clearTimeout(timer); }
  }

  // ---------- formatting ----------
  const inr = n => n == null ? '–' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = n => n == null ? '–' : (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  const dir = n => n == null || n === 0 ? 'flat' : n > 0 ? 'up' : 'down';
  const ago = iso => {
    if (!iso) return '';
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 60) return m + ' min ago';
    if (m < 1440) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' d ago';
  };
  const shortSym = s => s.replace(/\.(NS|BO)$/, '');
  const alertText = a => a.kind === 'above' ? 'Price at or above ' + inr(a.value)
    : a.kind === 'below' ? 'Price at or below ' + inr(a.value) : 'Day move of ' + a.value + '% either way';

  function openLink(url) {
    if (!/^https?:\/\//i.test(url)) return;
    if (P.Browser) P.Browser.open({ url }); else window.open(url, '_blank', 'noopener');
  }

  // ---------- navigation ----------
  let tab = 'watchlist';
  const stack = [];
  function setHeader(title, canBack) { titleEl.textContent = title; backBtn.classList.toggle('hidden', !canBack); }
  function go(t) {
    tab = t; stack.length = 0;
    document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
    render();
  }
  function push(fn) { stack.push(fn); fn(); }
  function render() {
    if (stack.length) return stack[stack.length - 1]();
    if (tab === 'watchlist') return renderWatchlist();
    if (tab === 'alerts') return renderAlerts();
    return renderSettings();
  }
  backBtn.addEventListener('click', () => { stack.pop(); render(); });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
  document.getElementById('refresh').addEventListener('click', () => { checkAlerts(true); render(); });
  if (P.App) P.App.addListener('backButton', () => { if (stack.length) { stack.pop(); render(); } else if (tab !== 'watchlist') go('watchlist'); else P.App.exitApp(); });

  const loading = () => show(el('div', { class: 'empty' }, 'Loading…'));
  const errorView = e => show(el('div', { class: 'empty' }, e.message,
    el('div', { style: 'margin-top:16px' }, el('button', { class: 'btn ghost', onclick: render }, 'Try again'))));

  function needSetup() {
    show(el('div', { class: 'empty' },
      el('p', {}, 'Connect Investraq to your server first.'),
      el('button', { class: 'btn', onclick: () => go('settings') }, 'Open Settings')));
  }

  // ---------- watchlist ----------
  async function renderWatchlist() {
    setHeader('Investraq', false);
    if (!configured()) return needSetup();
    loading();
    let list;
    try { list = await api('/watchlist'); } catch (e) { return errorView(e); }
    const fab = el('button', { class: 'btn fab', 'aria-label': 'Add stock', onclick: () => push(renderSearch) }, '+');
    if (!list.length) return show(el('div', { class: 'empty' }, 'Your watchlist is empty.', el('br'), 'Tap + to add a stock.'), fab);
    const rows = list.map(w => {
      const q = w.quote || {};
      return el('div', { class: 'row', role: 'button', tabindex: '0', onclick: () => push(() => renderDetail(w.symbol)) },
        el('div', { class: 'main' },
          el('div', { class: 'name' }, w.name || shortSym(w.symbol)),
          el('div', { class: 'sub' }, shortSym(w.symbol) + ' · ' + (w.exchange || '') + (q.error ? ' · no price' : ''))),
        el('div', { class: 'price' },
          el('div', {}, inr(q.price)),
          el('span', { class: 'pill ' + dir(q.changePct) }, sign(q.changePct))));
    });
    const newest = list.map(w => w.quote && w.quote.marketTime).filter(Boolean).sort().pop();
    show(el('div', { class: 'card' }, rows), el('div', { class: 'note' }, newest ? 'Prices as of ' + new Date(newest).toLocaleString('en-IN') + ' (delayed)' : ''), fab);
  }

  function renderSearch() {
    setHeader('Add stock', true);
    const results = el('div', { class: 'card hidden' });
    let timer;
    const input = el('input', { type: 'search', placeholder: 'Company or ticker, e.g. Infosys', autocomplete: 'off',
      oninput: () => { clearTimeout(timer); timer = setTimeout(run, 350); } });
    async function run() {
      const q = input.value.trim();
      if (q.length < 2) return results.classList.add('hidden');
      try {
        const found = await api('/search?q=' + encodeURIComponent(q));
        results.classList.remove('hidden');
        results.replaceChildren(...(found.length ? found.map(f => el('div', { class: 'row' },
          el('div', { class: 'main' }, el('div', { class: 'name' }, f.name), el('div', { class: 'sub' }, f.symbol + ' · ' + f.exchange)),
          el('button', { class: 'btn small', onclick: async ev => {
            ev.target.disabled = true;
            try { await api('/watchlist', { method: 'POST', body: { symbol: f.symbol } }); toast('Added ' + f.name); stack.pop(); render(); }
            catch (e) { toast(e.message); ev.target.disabled = false; }
          } }, 'Add'))) : [el('div', { class: 'muted' }, 'No NSE or BSE match.')]));
      } catch (e) { toast(e.message); }
    }
    show(el('div', { class: 'card' }, input, el('div', { class: 'muted', style: 'margin-top:8px' }, 'NSE and BSE stocks and indices.')), results);
    setTimeout(() => input.focus(), 50);
  }

  // ---------- stock detail ----------
  function chartSvg(points) {
    if (!points || points.length < 2) return el('div', { class: 'muted' }, 'No chart data.');
    const W = 320, H = 160, ys = points.map(p => p.c), min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
    const d = points.map((p, i) => (i ? 'L' : 'M') + (i / (points.length - 1) * W).toFixed(1) + ' ' + (H - 8 - (p.c - min) / span * (H - 16)).toFixed(1)).join(' ');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'chart'); svg.setAttribute('preserveAspectRatio', 'none');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke', ys.at(-1) >= ys[0] ? '#2fbf71' : '#ef5b5b'); path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
    return svg;
  }

  let detailRange = '1mo';
  async function renderDetail(symbol) {
    setHeader(shortSym(symbol), true);
    loading();
    let d;
    try { d = await api('/stock/' + encodeURIComponent(symbol) + '?range=' + detailRange); } catch (e) { return errorView(e); }
    setHeader(d.name || shortSym(symbol), true);
    const ranges = [['5d', '5D'], ['1mo', '1M'], ['3mo', '3M'], ['6mo', '6M'], ['1y', '1Y'], ['5y', '5Y']];
    const pos52 = d.high52w && d.low52w && d.high52w > d.low52w ? Math.max(0, Math.min(100, (d.price - d.low52w) / (d.high52w - d.low52w) * 100)) : null;

    const kind = el('select', {}, el('option', { value: 'above' }, 'Price at or above (₹)'), el('option', { value: 'below' }, 'Price at or below (₹)'), el('option', { value: 'move_pct' }, 'Day move of at least (%)'));
    const value = el('input', { type: 'number', inputmode: 'decimal', min: '0', step: 'any', placeholder: 'Value' });
    const alertsBox = el('div', {}, d.alerts.length ? d.alerts.map(a => alertRow(a, () => renderDetail(symbol))) : el('div', { class: 'muted' }, 'No alerts yet.'));

    show(
      el('div', { class: 'card' },
        el('div', { class: 'muted' }, shortSym(d.symbol) + ' · ' + d.exchange),
        el('div', { class: 'big' }, inr(d.price)),
        el('span', { class: 'pill ' + dir(d.changePct) }, (d.change > 0 ? '+' : '') + (d.change == null ? '–' : d.change.toFixed(2)) + '  ' + sign(d.changePct)),
        el('span', { class: 'muted', style: 'margin-left:8px' }, 'today'),
        el('div', { class: 'seg' }, ranges.map(([r, label]) => el('button', { class: r === detailRange ? 'active' : '', onclick: () => { detailRange = r; renderDetail(symbol); } }, label))),
        chartSvg(d.points),
        el('div', { class: 'muted' }, 'Over this range: ', el('span', { class: dir(d.rangeChangePct) }, sign(d.rangeChangePct))),
        pos52 == null ? null : el('div', {},
          el('label', {}, '52-week range'),
          el('div', { class: 'range52' }, el('i', { style: 'left:' + pos52.toFixed(1) + '%' })),
          el('div', { class: 'inline muted' }, el('span', {}, inr(d.low52w)), el('span', { style: 'text-align:right' }, inr(d.high52w)))),
        el('div', { class: 'note' }, d.marketTime ? 'Price as of ' + new Date(d.marketTime).toLocaleString('en-IN') + ' (delayed)' : '')),
      el('div', { class: 'card' },
        el('div', { class: 'name' }, 'Alerts'),
        alertsBox,
        el('label', {}, 'New alert'),
        el('div', { class: 'inline' }, kind, value),
        el('div', { style: 'margin-top:10px' }, el('button', { class: 'btn', onclick: async ev => {
          const v = Number(value.value);
          if (!(v > 0)) return toast('Enter a number above 0');
          ev.target.disabled = true;
          try { await api('/alerts', { method: 'POST', body: { symbol: d.symbol, kind: kind.value, value: v } }); toast('Alert added'); await askNotifyPermission(); renderDetail(symbol); }
          catch (e) { toast(e.message); ev.target.disabled = false; }
        } }, 'Add alert'))),
      el('div', { class: 'card news' },
        el('div', { class: 'name' }, 'News'),
        d.newsError ? el('div', { class: 'muted' }, 'News could not load: ' + d.newsError) : null,
        !d.newsError && !d.news.length ? el('div', { class: 'muted' }, 'No news in the last week.') : null,
        d.news.map(n => el('div', { class: 'row' }, el('a', { href: '#', onclick: ev => { ev.preventDefault(); openLink(n.url); } },
          el('div', {}, n.title), el('div', { class: 'sub' }, [n.source, ago(n.publishedAt)].filter(Boolean).join(' · ')))))),
      el('button', { class: 'btn danger', style: 'width:100%', onclick: async () => {
        if (!confirm('Remove ' + (d.name || d.symbol) + ' and its alerts from your watchlist?')) return;
        try { await api('/watchlist/' + encodeURIComponent(d.symbol), { method: 'DELETE' }); toast('Removed'); stack.pop(); render(); }
        catch (e) { toast(e.message); }
      } }, 'Remove from watchlist'),
      el('div', { class: 'note' }, 'Research only. Investraq never places trades.')
    );
  }

  function alertRow(a, after) {
    return el('div', { class: 'row' },
      el('div', { class: 'main' },
        el('div', {}, alertText(a)),
        el('div', { class: 'sub' }, a.active ? 'Active' : 'Triggered ' + ago(a.triggered_at) + ' at ' + inr(a.triggered_price))),
      a.active ? null : el('button', { class: 'btn ghost small', onclick: async () => { try { await api('/alerts/' + a.id + '/rearm', { method: 'POST' }); after(); } catch (e) { toast(e.message); } } }, 'Re-arm'),
      el('button', { class: 'btn ghost small', 'aria-label': 'Delete alert', onclick: async () => { try { await api('/alerts/' + a.id, { method: 'DELETE' }); after(); } catch (e) { toast(e.message); } } }, '✕'));
  }

  // ---------- alerts tab ----------
  async function renderAlerts() {
    setHeader('Alerts', false);
    if (!configured()) return needSetup();
    loading();
    let alerts, list;
    try { [alerts, list] = await Promise.all([api('/alerts'), api('/watchlist')]); } catch (e) { return errorView(e); }
    if (!alerts.length) return show(el('div', { class: 'empty' }, 'No alerts yet.', el('br'), 'Open a stock to add one.'));
    const names = Object.fromEntries(list.map(w => [w.symbol, w.name || shortSym(w.symbol)]));
    const groups = {};
    alerts.forEach(a => (groups[a.symbol] = groups[a.symbol] || []).push(a));
    show(...Object.entries(groups).map(([sym, items]) => el('div', { class: 'card' },
      el('div', { class: 'name', role: 'button', onclick: () => push(() => renderDetail(sym)) }, (names[sym] || shortSym(sym)) + ' ›'),
      items.map(a => alertRow(a, renderAlerts)))),
      el('div', { class: 'note' }, 'Alerts are checked by your server during market hours and each time you open or refresh the app.'));
  }

  // ---------- settings ----------
  function renderSettings() {
    setHeader('Settings', false);
    const url = el('input', { type: 'url', placeholder: 'https://your-investraq-server', value: cfg.url, autocapitalize: 'off', autocomplete: 'off' });
    const token = el('input', { type: 'password', placeholder: 'Investraq token', value: cfg.token, autocomplete: 'off' });
    const status = el('div', { class: 'muted', style: 'margin-top:10px' });
    show(el('div', { class: 'card' },
      el('label', {}, 'Server address'), url,
      el('label', {}, 'Token'), token,
      el('div', { class: 'inline', style: 'margin-top:14px' },
        el('button', { class: 'btn', onclick: async () => {
          const u = url.value.trim().replace(/\/+$/, '');
          if (!/^https:\/\//i.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:|\/|$)/i.test(u)) { status.textContent = 'Use an https:// address.'; return; }
          cfg.save(u, token.value);
          status.textContent = 'Checking…';
          try { const w = await api('/watchlist'); status.textContent = 'Connected. ' + w.length + ' stocks on your watchlist.'; }
          catch (e) { status.textContent = 'Not connected: ' + e.message; }
        } }, 'Save and test')),
      status),
      el('div', { class: 'card' },
        el('div', { class: 'name' }, 'Notifications'),
        el('div', { class: 'muted' }, 'Investraq shows a notification when an alert triggers.'),
        el('div', { style: 'margin-top:10px' }, el('button', { class: 'btn ghost', onclick: async () => { const ok = await askNotifyPermission(); toast(ok ? 'Notifications on' : 'Notifications are off in Android settings'); } }, 'Allow notifications'))),
      el('div', { class: 'note' }, 'Investraq 0.1 · Research and alerts only. It never places, changes or cancels trades.'));
  }

  // ---------- alert notifications ----------
  async function askNotifyPermission() {
    if (!P.LocalNotifications) return false;
    try {
      let p = await P.LocalNotifications.checkPermissions();
      if (p.display !== 'granted') p = await P.LocalNotifications.requestPermissions();
      return p.display === 'granted';
    } catch { return false; }
  }

  async function checkAlerts(manual) {
    if (!configured()) return;
    try {
      await api('/alerts/check', { method: 'POST' });
      const alerts = await api('/alerts');
      const seen = new Set(JSON.parse(localStorage.getItem('iq_seen') || '[]'));
      const fresh = alerts.filter(a => !a.active && a.triggered_at && !seen.has(a.id + a.triggered_at));
      if (!fresh.length) return;
      fresh.forEach(a => seen.add(a.id + a.triggered_at));
      localStorage.setItem('iq_seen', JSON.stringify([...seen].slice(-300)));
      const lines = fresh.map(a => shortSym(a.symbol) + ': ' + alertText(a).toLowerCase() + ' hit at ' + inr(a.triggered_price));
      if (P.LocalNotifications) {
        try {
          await P.LocalNotifications.schedule({ notifications: fresh.map((a, i) => ({
            id: Math.floor(Date.now() / 1000) % 2000000000 + i,
            title: 'Investraq alert: ' + shortSym(a.symbol),
            body: lines[i]
          })) });
        } catch { toast(lines.join(' · ')); }
      } else toast(lines.join(' · '));
    } catch (e) { if (manual) toast(e.message); }
  }

  if (P.App) P.App.addListener('resume', () => { checkAlerts(false); if (!stack.length) render(); });
  setInterval(() => { if (!document.hidden) checkAlerts(false); }, 5 * 60 * 1000);

  go(configured() ? 'watchlist' : 'settings');
  checkAlerts(false);
})();
