// Serverless entry point (Vercel). Needs Supabase storage: a function has no lasting disk.
import { createApp } from '../src/app.js';
import { createService } from '../src/service.js';
import { makeStore } from '../src/store.js';
import { makeNotifier } from '../src/notify.js';

const svc = createService({ store: makeStore(), notify: makeNotifier() });
export default createApp({ svc });
