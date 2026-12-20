// Serverless entry point (Vercel). Storage: Vercel Blob (connected store) or Supabase.
// A fresh store per request so a warm function never serves stale data.
import { createApp } from '../src/app.js';
import { createService } from '../src/service.js';
import { makeStore } from '../src/store.js';
import { makeNotifier } from '../src/notify.js';

const notify = makeNotifier();
const svcFor = () => createService({ store: makeStore(), notify });
export default createApp({ svcFactory: svcFor });
