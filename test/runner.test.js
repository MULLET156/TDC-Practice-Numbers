'use strict';
// The TrueNAS updater (scripts/runner.js), the office download (scripts/build.js) and
// the settings maker (scripts/init.js). A fake "GitHub" on 127.0.0.1 serves the releases.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { createRunner, compareVersions } = require('../scripts/runner');
const { buildTar } = require('../scripts/build');
const { init } = require('../scripts/init');
const { tar, untar, safeName } = require('../lib/tar');

const ROOT = path.resolve(__dirname, '..');
const OWN = require('../package.json').version;
const bump = (v) => v.split('.').map(Number).map((n, i) => (i === 2 ? n + 1 : n)).join('.');

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'numbers-runner-'));
const freePort = () => new Promise((r) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

/** A release download of this repo with another version; `server` replaces server.js if given. */
function release(version, { server } = {}) {
  const files = untar(zlib.gunzipSync(buildTar().data)).map((f) => {
    if (f.name === 'package.json') return { name: f.name, data: Buffer.from(JSON.stringify({ ...JSON.parse(f.data), version })) };
    if (f.name === 'server.js' && server) return { name: f.name, data: Buffer.from(server) };
    return f;
  });
  return zlib.gzipSync(tar(files));
}

/** Fake GitHub: /repos/x/releases/latest and the two downloads. */
async function fakeGitHub(version, tgz, { badSum = false } = {}) {
  const name = `tdc-practice-numbers-${version}.tar.gz`;
  const sum = badSum ? '0'.repeat(64) : crypto.createHash('sha256').update(tgz).digest('hex');
  const srv = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${srv.address().port}`;
    if (req.url === '/repos/x/releases/latest' || req.url === `/repos/x/releases/tags/v${version}`) {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ tag_name: `v${version}`, prerelease: false, draft: false, assets: [
        { name, browser_download_url: `${base}/dl/${name}` },
        { name: 'SHA256SUMS', browser_download_url: `${base}/dl/SHA256SUMS` },
      ] }));
    }
    if (req.url === `/dl/${name}`) return res.end(tgz);
    if (req.url === '/dl/SHA256SUMS') return res.end(`${sum}  ${name}\n`);
    res.statusCode = 404; return res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { api: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => srv.close(r)) };
}

async function setup(port) {
  const dir = tmpDir();
  init(dir);
  // Design stage, a gateway that isn't there: pages pause, /health still answers.
  fs.appendFileSync(path.join(dir, '.env'), `\nGATEWAY_URL=http://127.0.0.1:9\nGATEWAY_KEY=odg_test_key_for_unit_tests_0001\n`);
  const text = fs.readFileSync(path.join(dir, '.env'), 'utf8').replace('PORT=3104', `PORT=${port}`) + 'TDC_DEMO_ONLY=on\n';
  fs.writeFileSync(path.join(dir, '.env'), text);
  const { parseEnv } = require('../lib/env');
  return { dir, env: { ...process.env, ...parseEnv(text), UPDATE_REPO: 'x' } };
}

test('versions compare as numbers', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('0.3.0', '0.3.0'), 0);
  assert.equal(compareVersions('junk', '0.0.1'), -1);
});

test('tar: round trip, and unsafe names are refused', () => {
  const files = untar(tar([{ name: 'a/b.txt', data: Buffer.from('hi') }]));
  assert.deepEqual(files.map((f) => [f.name, String(f.data)]), [['a/b.txt', 'hi']]);
  assert.equal(safeName('../etc/passwd'), null);
  assert.equal(safeName('/abs'), null);
  assert.equal(safeName('lib/./app.js'), 'lib/app.js');
});

test('the office download has the app and nothing else', () => {
  const names = buildTar().names;
  for (const n of ['package.json', 'server.js', 'lib/app.js', 'public/numbers.js', 'scripts/runner.js', 'scripts/init.js']) assert.ok(names.includes(n), n);
  assert.ok(names.some((n) => n.startsWith('vendor/opendental-core/')));
  assert.ok(!names.some((n) => /^(test|docs)\/|fake-gateway|\.env$/.test(n)), 'no tests, docs, fake data or settings');
});

test('init writes office settings with a new secret, only once', () => {
  const dir = tmpDir();
  const file = init(dir);
  const text = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(text, /TDC_DEMO_ONLY=on/, 'the office works with demo or real');
  assert.match(text, /^GATEWAY_URL=http:\/\/127\.0\.0\.1:8787$/m);
  assert.match(text, /^MODULE_SECRET=[0-9a-f]{64}$/m);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.throws(() => init(dir), /already exists/);
  init(dir, { force: true });
});

test('the server checks its settings with --check', () => {
  const { spawnSync } = require('node:child_process');
  const ok = spawnSync(process.execPath, [path.join(ROOT, 'server.js'), '--check'], { env: { ...process.env, TDC_DEMO_ONLY: 'on', MODULE_SECRET: 'a'.repeat(64), GATEWAY_KEY: 'odg_test_key_for_unit_tests_0001', TDC_CONFIG: tmpDir() }, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  // Keys may come later from the Dashboard (module.env), so only a bad old TDC_STAGE fails.
  const waiting = spawnSync(process.execPath, [path.join(ROOT, 'server.js'), '--check'], { env: { ...process.env, MODULE_SECRET: '', GATEWAY_KEY: '', TDC_CONFIG: tmpDir() }, encoding: 'utf8' });
  assert.equal(waiting.status, 0, waiting.stderr);
  assert.doesNotMatch(waiting.stdout, /a{64}|odg_/, 'never prints a value');
  const bad = spawnSync(process.execPath, [path.join(ROOT, 'server.js'), '--check'], { env: { ...process.env, TDC_STAGE: 'nope', TDC_CONFIG: tmpDir() }, encoding: 'utf8' });
  assert.notEqual(bad.status, 0);
});

test('updater installs a newer release and keeps running it', async () => {
  const port = await freePort();
  const { dir, env } = await setup(port);
  const next = bump(OWN);
  const gh = await fakeGitHub(next, release(next));
  const r = createRunner({ configDir: dir, env: { ...env, UPDATE_API: gh.api }, startupMs: 15000, quiet: true });
  try {
    r.start();
    assert.equal(r.activeDir().version, OWN);
    assert.equal(await r.checkForUpdate(), `updated:${next}`);
    assert.equal(r.activeDir().version, next);
    const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert.equal(health.version, next);
    assert.equal(await r.checkForUpdate(), 'current');
  } finally {
    await r.stop();
    await gh.close();
  }
});

test('updater refuses a download whose checksum is wrong', async () => {
  const { dir, env } = await setup(await freePort());
  const next = bump(OWN);
  const gh = await fakeGitHub(next, release(next), { badSum: true });
  const r = createRunner({ configDir: dir, env: { ...env, UPDATE_API: gh.api }, quiet: true });
  try {
    await assert.rejects(r.checkForUpdate(), /Checksum mismatch/);
    assert.equal(r.activeDir().version, OWN);
  } finally {
    await gh.close();
  }
});

test('updater goes back when a new version never answers, and skips it after', async () => {
  const port = await freePort();
  const { dir, env } = await setup(port);
  const next = bump(OWN);
  // Passes --check, then never listens.
  const silent = "if (process.argv.includes('--check')) process.exit(0); setInterval(() => {}, 1000);";
  const gh = await fakeGitHub(next, release(next, { server: silent }));
  const r = createRunner({ configDir: dir, env: { ...env, UPDATE_API: gh.api }, startupMs: 3000, quiet: true });
  try {
    r.start();
    assert.equal(await r.checkForUpdate(), `rolled-back:${next}`);
    assert.equal(r.activeDir().version, OWN);
    assert.ok(r.readState().bad.includes(next));
    assert.equal(await r.checkForUpdate(), 'current');
  } finally {
    await r.stop();
    await gh.close();
  }
});

test('AUTO_UPDATE=off never checks', async () => {
  const r = createRunner({ configDir: tmpDir(), env: { AUTO_UPDATE: 'off' }, fetchImpl: () => { throw new Error('should not fetch'); }, quiet: true });
  assert.equal(await r.checkForUpdate(), 'off');
});

// ---- Updates from the Dashboard (CONTRACT §10): update.json and version.json ----

const shared = (dir) => { const d = path.join(dir, 'shared'); fs.mkdirSync(d, { recursive: true }); return d; };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('update.json: "update-now" installs, clears the request and writes version.json', async () => {
  const port = await freePort();
  const { dir, env } = await setup(port);
  const sh = shared(dir);
  const next = bump(OWN);
  const gh = await fakeGitHub(next, release(next));
  // Automatic updates off from the Dashboard: the nightly check does nothing, "Update now" still works.
  fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: false, pin: null, request: null }));
  const r = createRunner({ configDir: dir, env: { ...env, UPDATE_API: gh.api }, startupMs: 15000, quiet: true });
  try {
    r.start();
    r.report(null);
    assert.equal(readJson(path.join(sh, 'version.json')).running, OWN);
    assert.equal(await r.checkForUpdate(), 'off');
    fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: false, pin: null, request: 'update-now' }));
    assert.equal(await r.poll(), `updated:${next}`);
    const u = readJson(path.join(sh, 'update.json'));
    assert.equal(u.request, null, 'request cleared');
    assert.equal(u.autoUpdate, false, 'the rest of update.json is kept');
    const v = readJson(path.join(sh, 'version.json'));
    assert.equal(v.running, next);
    assert.equal(v.previous, OWN);
    assert.equal(v.result, `updated:${next}`);
    assert.ok(Date.parse(v.lastCheck));
    assert.equal(await r.poll(), null, 'nothing to do once the request is cleared');

    // "Roll back" goes back to the version before and doesn't reinstall this one.
    fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: true, pin: null, request: 'roll-back' }));
    assert.equal(await r.poll(), `rolled-back:${next}`);
    assert.equal(r.activeDir().version, OWN);
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).version, OWN);
    assert.equal(readJson(path.join(sh, 'version.json')).running, OWN);
    assert.equal(await r.checkForUpdate(), 'current', 'the rolled-back version is skipped');
  } finally {
    await r.stop();
    await gh.close();
  }
});

test('update.json: a pin installs that version; AUTO_UPDATE=off in the YAML wins', async () => {
  const port = await freePort();
  const { dir, env } = await setup(port);
  const sh = shared(dir);
  const next = bump(OWN);
  const gh = await fakeGitHub(next, release(next));
  fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: true, pin: null, request: 'update-now' }));
  const pinned = createRunner({ configDir: dir, env: { ...env, UPDATE_API: gh.api, AUTO_UPDATE: 'off' }, startupMs: 15000, quiet: true });
  try {
    assert.equal(await pinned.poll(), 'off', 'the YAML says off: nothing installed');
    assert.equal(pinned.activeDir().version, OWN);
  } finally { await pinned.stop(); }
  fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: true, pin: OWN, request: null }));
  const r = createRunner({ configDir: dir, env: { ...env, UPDATE_API: gh.api }, startupMs: 15000, quiet: true });
  try {
    r.start();
    assert.equal(await r.checkForUpdate(), 'current', 'pinned to the running version: no update');
    fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: true, pin: next, request: null }));
    assert.equal(await r.poll(), `updated:${next}`, 'a new pin is acted on right away');
  } finally {
    await r.stop();
    await gh.close();
  }
});

test('update.json in a read-only folder: the request is done once, and nothing breaks', async () => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return; // chmod doesn't stop root or Windows
  const { dir, env } = await setup(await freePort());
  const sh = shared(dir);
  fs.writeFileSync(path.join(sh, 'update.json'), JSON.stringify({ autoUpdate: true, pin: null, request: 'roll-back' }));
  fs.chmodSync(sh, 0o555);
  const r = createRunner({ configDir: dir, env, quiet: true });
  try {
    assert.equal(await r.poll(), 'nothing-to-roll-back');
    assert.equal(await r.poll(), null, 'remembered, not done again');
    r.report('x'); // can't write version.json: logged, no crash
  } finally {
    fs.chmodSync(sh, 0o755);
    await r.stop();
  }
});

test('bad update.json is ignored', () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(shared(dir), 'update.json'), '{not json');
  const r = createRunner({ configDir: dir, env: {}, quiet: true });
  assert.deepEqual([r.readControl().autoUpdate, r.readControl().pin, r.readControl().request], [true, null, null]);
});
