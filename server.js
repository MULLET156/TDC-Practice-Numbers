'use strict';
// Practice Numbers: starts the module.
//   npm start      (or double-click start.cmd on Windows)
// Settings come from .env next to this file, or from $TDC_CONFIG/.env (the
// TrueNAS container's /config folder). Settings already set in the real
// environment win. See .env.example, README.md and docs/truenas.md.
//   node server.js --check   checks the settings and exits (used by the updater)
const path = require('node:path');
const { loadEnv } = require('./lib/env');
const { createClient } = require('./vendor/opendental-core/odclient');
const { createApp, VERSION } = require('./lib/app');

loadEnv(process.env.TDC_CONFIG ? path.join(process.env.TDC_CONFIG, '.env') : path.join(__dirname, '.env'));
const env = process.env;

const stage = String(env.TDC_STAGE || '').trim().toLowerCase();
const port = Number(env.PORT || 3104);
// CONTRACT §1: modules listen on 127.0.0.1 only; only the Dashboard reaches them.
const host = '127.0.0.1';
const countCodes = String(env.COUNT_CODES || 'D2740,D6058,D6065,D6010,D2950')
  .split(',').map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z0-9]{1,10}$/.test(c)).slice(0, 20);

let app;
try {
  if (!env.GATEWAY_KEY) throw new Error('GATEWAY_KEY is empty.');
  const client = createClient({ gatewayUrl: env.GATEWAY_URL || 'http://127.0.0.1:8787', gatewayKey: env.GATEWAY_KEY });
  app = createApp({
    secret: env.MODULE_SECRET,
    stage,
    client,
    lists: String(env.PATIENT_LISTS || 'on').toLowerCase() !== 'off',
    countCodes,
    tz: env.TDC_TZ || 'America/Los_Angeles',
  });
} catch (err) {
  console.error(`Practice Numbers can't start: ${err.message}`);
  console.error('Check .env: TDC_STAGE, MODULE_SECRET (Dashboard → Settings → Modules), GATEWAY_URL and GATEWAY_KEY (the gateway\'s module-keys.txt).');
  process.exit(1);
}
if (process.argv.includes('--check')) {
  console.log(`Practice Numbers ${VERSION}: settings OK (${stage} stage).`);
  process.exit(0);
}

// Started by the TrueNAS updater (scripts/runner.js): stop if it goes away, so a
// leftover copy can never hold the port.
const parent = Number(env.TDC_PARENT_PID || 0);
if (parent) {
  setInterval(() => {
    try { process.kill(parent, 0); } catch { process.exit(0); }
  }, 5000).unref();
}

app.server.listen(port, host, () => {
  console.log(`Practice Numbers ${VERSION} (${stage} stage) listening on http://${host}:${port}/`);
});
