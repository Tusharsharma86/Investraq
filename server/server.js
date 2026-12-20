// Long-running entry point (local, Render, any VPS).
import { createApp } from './src/app.js';
import { createService } from './src/service.js';
import { makeStore } from './src/store.js';
import { makeNotifier } from './src/notify.js';
import { isMarketOpen } from './src/clock.js';

const svc = createService({ store: makeStore(), notify: makeNotifier() });
const app = createApp({ svc });
const port = Number(process.env.PORT) || 8787;
app.listen(port, () => console.log(`Investraq server on :${port}`));

// Background alert checks while NSE is open (Mon–Fri 09:15–15:30 IST). 0 turns it off.
const every = Number(process.env.ALERT_CHECK_MINUTES ?? 10);
if (every > 0) {
  setInterval(async () => {
    if (!isMarketOpen()) return;
    try {
      const r = await svc.checkAlerts();
      if (r.triggered.length) console.log(`Alerts triggered: ${r.triggered.map(t => t.symbol).join(', ')}`);
    } catch (e) { console.error('Alert check failed:', e.message); }
  }, every * 60_000).unref();
}
