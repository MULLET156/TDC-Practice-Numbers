'use strict';
// CONTRACT §8: module.env from the Dashboard wins over .env and is re-read
// when it changes, without a restart. Keys here are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createSettings, sharedDirFrom } = require('../lib/settings');
const { createSwitchableClient } = require('../lib/client');
const { createApp } = require('../lib/app');
const { tdcSignature } = require('../lib/tdc-verify');
const { fakeClient } = require('./helpers');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'numbers-settings-'));
const S1 = 'b2'.repeat(32); const S2 = 'c3'.repeat(32);

test('module.env wins over .env and the environment; empty values do not blank out', () => {
  const dir = tmp(); const shared = path.join(dir, 'shared'); fs.mkdirSync(shared);
  fs.writeFileSync(path.join(dir, '.env'), 'TDC_STAGE=design\nGATEWAY_KEY=from-dotenv\nPORT=3999\n');
  fs.writeFileSync(path.join(shared, 'module.env'), `MODULE_SECRET=${S1}\nGATEWAY_KEY=from-dashboard\nPORT=\n`);
  const s = createSettings({ envFile: path.join(dir, '.env'), sharedDir: shared, env: { GATEWAY_URL: 'http://127.0.0.1:9' } });
  assert.equal(s.get('GATEWAY_KEY'), 'from-dashboard');
  assert.equal(s.get('MODULE_SECRET'), S1);
  assert.equal(s.get('PORT'), '3999');
  assert.equal(s.get('GATEWAY_URL'), 'http://127.0.0.1:9');
  assert.equal(s.source('GATEWAY_KEY'), 'module.env');
  assert.equal(sharedDirFrom({ TDC_CONFIG: '/config' }), path.join('/config', 'shared'));
});

test('a changed or new module.env is picked up, and only key names are reported', () => {
  const dir = tmp(); const shared = path.join(dir, 'shared'); fs.mkdirSync(shared);
  const changes = [];
  const s = createSettings({ envFile: path.join(dir, '.env'), sharedDir: shared, env: {}, onChange: (k) => changes.push(k) });
  assert.equal(s.get('GATEWAY_KEY'), undefined);
  assert.equal(s.hasModuleFile(), false);
  fs.writeFileSync(path.join(shared, 'module.env'), `MODULE_SECRET=${S1}\nGATEWAY_KEY=key-one\n`);
  assert.deepEqual(s.refresh(), ['GATEWAY_KEY', 'MODULE_SECRET']);
  assert.equal(s.get('GATEWAY_KEY'), 'key-one');
  fs.writeFileSync(path.join(shared, 'module.env'), `MODULE_SECRET=${S1}\nGATEWAY_KEY=key-two-longer\n`);
  assert.deepEqual(s.refresh(), ['GATEWAY_KEY']);
  assert.deepEqual(s.refresh(), [], 'no change, nothing reported');
  assert.ok(changes.flat().every((k) => /^[A-Z_]+$/.test(k)));
});

function signedGet(port, p, secret) {
  const t = String(Date.now());
  const headers = { 'x-tdc-user': 'tester', 'x-tdc-name': 'T', 'x-tdc-roles': 'owner', 'x-tdc-base': '/m/numbers', 'x-tdc-time': t, 'x-tdc-sig': tdcSignature(secret, t, 'GET', p, 'tester', 'owner', '/m/numbers') };
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers, agent: false }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, text: b })); }).on('error', reject);
  });
}

test('the module starts before its keys arrive, then works without a restart', async () => {
  let secret = null; let key = '';
  const real = fakeClient();
  const gw = createSwitchableClient(() => ({ url: 'http://127.0.0.1:8787', key }));
  // Use the fake gateway once a key is "set" (stands in for core/'s client).
  const client = new Proxy({}, { get: (_, p) => (key ? real[p] : gw.client[p]) });
  const app = createApp({ secret: () => secret, stage: 'design', client, log: () => {} });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  try {
    const h = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert.equal(h.ok, true); assert.equal(h.settings, 'waiting');
    assert.equal((await signedGet(port, '/', S1)).status, 401, 'no secret yet');
    secret = S1;
    await app.checkGateway();
    const paused = await signedGet(port, '/', S1);
    assert.equal(paused.status, 503);
    assert.match(paused.text, /Settings → Modules/);
    key = 'odg_made_up_key_for_tests';
    await app.reconfigure();
    assert.equal((await signedGet(port, '/', S1)).status, 200);
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).settings, undefined);
    secret = S2; // the Dashboard made a new secret
    assert.equal((await signedGet(port, '/', S1)).status, 401);
    assert.equal((await signedGet(port, '/', S2)).status, 200);
  } finally { app.server.closeAllConnections?.(); await new Promise((r) => app.server.close(r)); }
});

test('switched off in the Dashboard (module.env without a gateway key): a friendly page, not an error', async () => {
  const gw = createSwitchableClient(() => ({ url: 'http://127.0.0.1:8787', key: '' }));
  const app = createApp({ secret: () => S1, stage: 'design', client: gw.client, switchedOff: () => true, log: () => {} });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  try {
    await app.checkGateway();
    const r = await signedGet(port, '/', S1);
    assert.equal(r.status, 200);
    assert.match(r.text, /switched off in the Dashboard/);
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).settings, 'off');
  } finally { app.server.closeAllConnections?.(); await new Promise((r) => app.server.close(r)); }
});

test('CONTRACT §8: a recheck file clears and re-checks, then is deleted', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-recheck-'));
  fs.writeFileSync(path.join(dir, 'module.env'), 'GATEWAY_KEY=k\n');
  let ran = 0;
  const s = require('../lib/settings').createSettings({ envFile: null, sharedDir: dir, env: {}, onRecheck: async () => { ran++; } });
  assert.equal(await s.recheck(), false);
  fs.writeFileSync(path.join(dir, 'recheck'), '');
  assert.equal(await s.recheck(), true);
  assert.equal(ran, 1);
  assert.equal(fs.existsSync(path.join(dir, 'recheck')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
