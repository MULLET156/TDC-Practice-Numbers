'use strict';
// Practice Numbers: starts the module.
//   npm start      (or double-click start.cmd on Windows)
//   node server.js --check   checks the settings and exits (used by the updater)
//
// Settings (lib/settings.js, CONTRACT §8): .env next to this file or in
// $TDC_CONFIG, then the real environment, then $TDC_CONFIG/shared/module.env
// from the Dashboard, which wins and is re-read every 30 seconds. It starts
// even before the Dashboard has written MODULE_SECRET and GATEWAY_KEY, and
// begins working as soon as they arrive.
const path = require('node:path');
const { createSettings, sharedDirFrom } = require('./lib/settings');
const { createSwitchableClient } = require('./lib/client');
const { createApp, VERSION } = require('./lib/app');

const envFile = process.env.TDC_CONFIG ? path.join(process.env.TDC_CONFIG, '.env') : path.join(__dirname, '.env');
let app = null;
let gw = null;
const settings = createSettings({
  envFile,
  sharedDir: sharedDirFrom(process.env),
  onChange: (keys) => {
    console.log(JSON.stringify({ time: new Date().toISOString(), event: 'settings_changed', keys }));
    if (gw && gw.rebuild() && app) app.reconfigure();
    else if (app && keys.includes('MODULE_SECRET')) app.reconfigure();
  },
  // CONTRACT §8: Open Dental was switched in the Dashboard. Forget every cached answer, re-check demo/real.
  onRecheck: async () => {
    console.log(JSON.stringify({ time: new Date().toISOString(), event: 'recheck' }));
    if (gw) gw.rebuild();
    if (app) await app.reconfigure();
  },
});

// CONTRACT §1 (2026-11-30): TDC_DEMO_ONLY=on on laptops, in tests and CI; unset in the office.
// The old TDC_STAGE still works: design = demo only, live = unset.
const oldStage = String(settings.get('TDC_STAGE') || '').trim().toLowerCase();
const demoOnly = String(settings.get('TDC_DEMO_ONLY') || '').trim().toLowerCase() === 'on' || oldStage === 'design';
const mode = demoOnly ? 'demo only' : 'demo or real Open Dental';
const port = Number(settings.get('PORT') || 3104);
// CONTRACT §1: modules listen on 127.0.0.1 only; only the Dashboard reaches them.
const host = '127.0.0.1';
const countCodes = String(settings.get('COUNT_CODES') || 'D2740,D6058,D6065,D6010,D2950')
  .split(',').map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z0-9]{1,10}$/.test(c)).slice(0, 20);

try {
  if (oldStage && oldStage !== 'design' && oldStage !== 'live') throw new Error('TDC_STAGE (old setting) must be "design" or "live"; use TDC_DEMO_ONLY=on instead.');
  gw = createSwitchableClient(() => ({ url: settings.get('GATEWAY_URL') || 'http://127.0.0.1:8787', key: settings.get('GATEWAY_KEY') || '' }));
  app = createApp({
    secret: () => settings.get('MODULE_SECRET'),
    // module.env is there but has no gateway key: the module is switched off in the Dashboard.
    switchedOff: () => settings.hasModuleFile() && !settings.get('GATEWAY_KEY'),
    demoOnly,
    client: gw.client,
    lists: String(settings.get('PATIENT_LISTS') || 'on').toLowerCase() !== 'off',
    countCodes,
    tz: settings.get('TDC_TZ') || 'America/Los_Angeles', // fallback; the Dashboard's X-TDC-Office header wins
    // Clinic days fallback (0 = Sunday … 6 = Saturday); Dashboard → Settings → Office wins.
    targetsFile: path.join(process.env.TDC_CONFIG || __dirname, 'targets.json'), // owner settings (lib/targets.js)
    // QuickBooks Online (CONTRACT §8): keys from module.env, the connection kept in /config (mode 600).
    getSetting: (k) => settings.get(k),
    qboFile: path.join(process.env.TDC_CONFIG || __dirname, 'quickbooks.json'),
    clinicDays: (() => { const d = String(settings.get('CLINIC_DAYS') || '').split(',').filter((x) => x.trim() !== '').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6); return d.length ? [...new Set(d)].sort() : null; })(),
  });
} catch (err) {
  console.error(`Practice Numbers can't start: ${err.message}`);
  console.error('Check TDC_DEMO_ONLY and GATEWAY_URL (in the Docker YAML or .env). See README.md.');
  process.exit(1);
}

// Which settings are in, and where from: names only, never values.
const where = Object.fromEntries(['MODULE_SECRET', 'GATEWAY_KEY', 'GATEWAY_URL', 'QBO_CLIENT_ID', 'QBO_CLIENT_SECRET'].map((k) => [k, settings.source(k)]));
if (process.argv.includes('--check')) {
  console.log(`Practice Numbers ${VERSION}: settings OK (${mode}). ${Object.entries(where).map(([k, v]) => `${k}: ${v}`).join(', ')}`);
  process.exit(0);
}

// Started by the updater (scripts/runner.js): stop if it goes away, so a
// leftover copy can never hold the port.
const parent = Number(process.env.TDC_PARENT_PID || 0);
if (parent) {
  setInterval(() => {
    try { process.kill(parent, 0); } catch { process.exit(0); }
  }, 5000).unref();
}

settings.watch();
settings.recheck(); // a switch made while Practice Numbers was stopped
app.server.listen(port, host, () => {
  console.log(`Practice Numbers ${VERSION} (${mode}) listening on http://${host}:${port}/`);
  console.log(JSON.stringify({ time: new Date().toISOString(), event: 'settings', moduleEnv: settings.hasModuleFile() ? 'found' : 'not yet', sources: where }));
});
