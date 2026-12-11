'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { start, NAMES } = require('./helpers');

test('health needs no signature; everything else does', async () => {
  const s = await start();
  try {
    const h = await s.req('/health', { sign: false });
    assert.equal(h.status, 200);
    assert.deepEqual(h.json, { ok: true, version: require('../package.json').version, contract: 1 });
    assert.equal((await s.req('/', { sign: false })).status, 401);
    assert.equal((await s.req('/manifest.json', { sign: false })).status, 401);
    assert.equal((await s.req('/', { time: Date.now() - 60000 })).status, 401);
  } finally { await s.close(); }
});

test('manifest follows CONTRACT §4', async () => {
  const s = await start();
  try {
    const m = (await s.req('/manifest.json', { roles: 'system' })).json;
    assert.equal(m.id, 'numbers'); assert.equal(m.contract, 1); assert.equal(m.icon, 'chart'); assert.equal(m.opendental, 'read');
    assert.deepEqual(m.roles, ['owner', 'admin']);
    assert.ok(m.tiles.some((t) => t.id === 'production-mtd'));
  } finally { await s.close(); }
});

test('owner and admin only', async () => {
  const s = await start();
  try {
    for (const r of ['doctor', 'hygienist', 'assistant', 'front']) {
      assert.equal((await s.req('/', { roles: r })).status, 403);
      assert.equal((await s.req('/tiles/production-mtd', { roles: r })).status, 403);
      assert.equal((await s.req('/api/list/families', { roles: r })).status, 403);
    }
    assert.equal((await s.req('/', { roles: 'admin' })).status, 200);
  } finally { await s.close(); }
});

test('every page renders with the shared look, no inline scripts, and no patients', async () => {
  const s = await start();
  try {
    for (const p of ['/', '/production', '/per-day', '/per-day?range=ytd', '/collections', '/ar', '/?range=ytd', '/production?range=custom&from=2026-01-01&to=2026-03-31', '/ar?range=lm']) {
      const r = await s.req(p);
      assert.equal(r.status, 200, p);
      assert.match(r.text, /<link rel="stylesheet" href="\/shared\/tdc\.css">/);
      assert.match(r.text, /<body data-module="numbers"/);
      assert.doesNotMatch(r.text, /<script>(?!<\/script>)|<script(?![^>]*\bsrc=)[^>]*>[^<]/, 'no inline scripts');
      assert.doesNotMatch(r.text, /\son[a-z]+=/i, 'no inline handlers');
      assert.doesNotMatch(r.text, /NaN|undefined|Infinity/, `${p} has no broken numbers`);
      for (const [l, f] of NAMES) { assert.ok(!r.text.includes(l) && !r.text.includes(f), `${p} names no patient`); }
      assert.equal(r.headers['cache-control'], 'no-store');
    }
    const g = await s.req('/');
    assert.match(g.text, /Gross production/);
    assert.match(g.text, /13-month trend: production and collections/);
    assert.match((await s.req('/collections')).text, /13-month trend: production and collections/);
    assert.match(g.text, /<svg class="pn-svg"/);
    assert.match(g.text, /data-tone="good"|data-tone="bad"/, 'arrows with tone');
  } finally { await s.close(); }
});

test('reports the gateway lacks say "Not available yet" and show no number', async () => {
  const s = await start({ missing: ['patient_payments_by_provider', 'insurance_payments_by_provider', 'ar_aging_totals'] });
  try {
    const c = await s.req('/collections');
    assert.equal(c.status, 200);
    assert.match(c.text, /Some numbers aren&#39;t here yet|Some numbers aren't here yet/);
    assert.match(c.text, /Not available yet/);
    const a = await s.req('/ar');
    assert.match(a.text, /Total A\/R<\/h3><p class="pn-kpi-value pn-na">Not available yet/);
  } finally { await s.close(); }
});

test('the tile: Production MTD against last month to date', async () => {
  const s = await start();
  try {
    const t = (await s.req('/tiles/production-mtd')).json;
    assert.equal(t.title, 'Production MTD');
    assert.match(t.value, /^\$[\d,]+$/);
    assert.ok(['ok', 'warn', 'alert'].includes(t.status));
    assert.ok(t.items.length <= 8);
    for (const i of t.items) assert.ok(i.href.startsWith('/') && !i.href.startsWith('//'));
    assert.ok(t.items.some((i) => /Same point last month/.test(i.text)));
  } finally { await s.close(); }
});

test('a slow gateway: the tile still answers in time', async () => {
  const client = require('./helpers').fakeClient();
  const slow = client.runReport;
  client.runReport = (n, p) => new Promise((r) => setTimeout(() => r(slow(n, p)), 500));
  const s = await start({ client, tileTimeoutMs: 100 });
  try {
    const t0 = Date.now();
    const t = (await s.req('/tiles/production-mtd')).json;
    assert.ok(Date.now() - t0 < 450);
    assert.equal(t.value, 'Loading…');
  } finally { await s.close(); }
});

test('design stage: stops when the gateway is not in the design stage', async () => {
  const s = await start({ stage: 'live' });
  try {
    await s.app.checkGateway();
    const r = await s.req('/');
    assert.equal(r.status, 503);
    assert.match(r.text, /Numbers are paused/);
    assert.equal((await s.req('/api/list/families')).status, 503);
    assert.equal((await s.req('/tiles/production-mtd')).json.value, 'Paused');
    assert.equal((await s.req('/health', { sign: false })).status, 200, 'health still answers');
  } finally { await s.close(); }
});

test('design stage: stops when the gateway is unreachable', async () => {
  const s = await start({ down: true });
  try {
    await s.app.checkGateway();
    assert.equal((await s.req('/production')).status, 503);
  } finally { await s.close(); }
});

test('patient lists: only on request, not cached, and never logged', async () => {
  const s = await start();
  try {
    const f = await s.req('/api/list/families');
    assert.equal(f.status, 200);
    assert.equal(f.headers['cache-control'], 'no-store');
    assert.equal(f.json.rows.length, 2);
    assert.equal(f.json.rows[0].name, `${NAMES[0][1][0]}. ${NAMES[0][0]}`, "J. Smith (DESIGN.md §5)");
    const before = s.client.calls.filter((c) => c[0] === 'ar_aging').length;
    await s.req('/api/list/families');
    assert.equal(s.client.calls.filter((c) => c[0] === 'ar_aging').length, before + 1, 'asked the gateway again (not cached)');
    assert.equal((await s.req('/api/list/outstanding')).json.rows.length, 2);
    assert.equal((await s.req('/api/list/unsent')).json.rows.length, 1);
    assert.equal((await s.req('/api/list/nope')).status, 404);
    const logs = s.logs.join('\n');
    for (const [l, f2] of NAMES) assert.ok(!logs.includes(l) && !logs.includes(f2), 'no names in logs');
    for (const line of s.logs) { const j = JSON.parse(line); if (j.path) assert.ok(!j.path.includes('?')); }
  } finally { await s.close(); }
});

test('patient lists can be turned off', async () => {
  const s = await start({ lists: false });
  try {
    assert.equal((await s.req('/api/list/families')).status, 404);
    assert.doesNotMatch((await s.req('/ar')).text, /data-list="families"/);
  } finally { await s.close(); }
});

test('only GET', async () => {
  const s = await start();
  try { assert.equal((await s.req('/', { method: 'POST' })).status, 405); } finally { await s.close(); }
});

test('nothing from Open Dental is written to disk', async () => {
  const root = path.join(__dirname, '..');
  const list = () => fs.readdirSync(root, { recursive: true }).filter((f) => !String(f).startsWith('.git')).sort().join('\n');
  const before = list();
  const s = await start();
  try { for (const p of ['/', '/production', '/per-day', '/per-day?range=ytd', '/collections', '/ar', '/api/list/families']) await s.req(p); } finally { await s.close(); }
  assert.equal(list(), before);
});

test('vendored core/ files are unchanged (CONTRACT §7)', () => {
  const dir = path.join(__dirname, '..', 'vendor', 'opendental-core');
  const sums = fs.readFileSync(path.join(dir, 'CHECKSUMS'), 'utf8').trim().split(/\r?\n/);
  assert.ok(sums.length > 0);
  for (const line of sums) {
    const [hash, file] = line.split(/\s+/);
    const buf = fs.readFileSync(path.join(dir, file));
    assert.equal(crypto.createHash('sha256').update(buf).digest('hex'), hash, `${file} was edited`);
  }
});

test("the office's time zone comes from the Dashboard's X-TDC-Office header (CONTRACT §3)", () => {
  const { createData } = require('../lib/data');
  const d = createData({ client: {}, now: () => Date.parse('2026-12-01T06:30:00Z'), tz: 'America/Los_Angeles' });
  assert.equal(d.today(), '2026-11-30');
  d.setTz('America/New_York');
  assert.equal(d.today(), '2026-12-01');
  d.setTz(null);
  assert.equal(d.today(), '2026-11-30', 'no header: own default');
});

test('provider colours: from the Dashboard (X-TDC-Office prov), the rest in order, never twice', () => {
  const { provColours } = require('../lib/pages');
  const provs = [{ provNum: 1 }, { provNum: 2 }, { provNum: 3 }];
  const c = provColours(provs, { 2: 'blue' });
  assert.equal(c.get(2), 'blue');
  assert.equal(c.get(1), 'teal');
  assert.equal(c.get(3), 'purple');
  assert.equal(provColours(provs, null).get(1), 'blue');
});

test('provider colour dots show on the Production and Collections pages', async () => {
  const s = await start();
  try {
    const r = await s.req('/production');
    assert.match(r.text, /tdc-prov-swatch" style="background:var\(--tdc-prov-blue\)"/);
    assert.match(r.text, /fill:var\(--tdc-prov-/);
    assert.match((await s.req('/collections')).text, /tdc-prov-swatch/);
  } finally { await s.close(); }
});

test('demo/real check (CONTRACT §1): TDC_DEMO_ONLY refuses a real Open Dental; the office works with either', async () => {
  for (const [demoOnly, opendental, status] of [[true, 'demo', 200], [true, 'real', 503], [false, 'real', 200], [false, 'demo', 200], [false, 'not-set', 503]]) {
    const s = await start({ demoOnly, opendental });
    try {
      await s.app.checkGateway();
      const r = await s.req('/');
      assert.equal(r.status, status, `demoOnly=${demoOnly} opendental=${opendental}`);
      if (opendental === 'real' && demoOnly) assert.match(r.text, /TDC_DEMO_ONLY is on/);
      if (opendental === 'not-set') assert.match(r.text, /isn&#39;t connected to Open Dental yet|isn't connected to Open Dental yet/);
    } finally { await s.close(); }
  }
});

test('issue #18: no collection rate or percent on a day with no net production', async () => {
  const client = require('./helpers').fakeClient();
  const base = client.runReport;
  client.runReport = async (n, p) => {
    if (n === 'production_by_provider') return { rows: [] };
    if (n === 'writeoffs_by_provider') return { rows: [] };
    return base(n, p);
  };
  const s = await start({ client });
  try {
    const page = (await s.req('/')).text;
    assert.match(page, /no net production yet/);
    assert.doesNotMatch(page, /−\d+\.\d%|-\d+\.\d%/); // no negative percents
    assert.doesNotMatch(page, /(Up|Down)<\/span> \d{4,}\.\d%/); // no ▲ 1811% arrows
    const t = (await s.req('/tiles/production-mtd')).json;
    assert.equal(t.status, 'ok'); // behind last month is never red, and $0 isn't a crisis
    assert.doesNotMatch(JSON.stringify(t.items), /%/);
  } finally { await s.close(); }
});

test('issue #24: a slow Open Dental gets Loading… cards at once, then the full page', async () => {
  const client = require('./helpers').fakeClient();
  const base = client.runReport;
  let slow = true;
  client.runReport = async (n, p) => { if (slow) await new Promise((r) => setTimeout(r, 300)); return base(n, p); };
  const s = await start({ client, firstPaintMs: 50 });
  try {
    const first = await s.req('/');
    assert.equal(first.status, 200);
    assert.match(first.text, /data-pn-wait/);
    assert.match(first.text, /Loading…/);
    const wait = await s.req('/?_wait=1');
    assert.equal(wait.status, 204);
    slow = false;
    const full = await s.req('/');
    assert.doesNotMatch(full.text, /data-pn-wait/);
    assert.match(full.text, /Gross production/);
  } finally { await s.close(); }
});

test('issue #24: after five minutes the last numbers of the day show at once and refresh behind', async () => {
  let t = Date.parse('2026-11-17T18:00:00Z');
  const client = require('./helpers').fakeClient();
  const base = client.runReport;
  let calls = 0; let hold = null;
  client.runReport = async (n, p) => { calls++; if (hold) await hold; return base(n, p); };
  const { createData } = require('../lib/data');
  const data = createData({ client, now: () => t });
  const a = await data.report('production_by_provider', { from: '2026-11-01', to: '2026-11-17' });
  assert.ok(a.ok);
  t += 6 * 60 * 1000; // stale now
  let release; hold = new Promise((r) => { release = r; });
  const before = calls;
  const b = await Promise.race([data.report('production_by_provider', { from: '2026-11-01', to: '2026-11-17' }), new Promise((r) => setTimeout(() => r('blocked'), 200))]);
  assert.notEqual(b, 'blocked'); // served from the old answer
  assert.deepEqual(b.rows, a.rows);
  assert.equal(calls, before + 1); // one background refresh
  release();
  t += 24 * 3600 * 1000; hold = null; // a new day starts fresh
  await data.report('production_by_provider', { from: '2026-11-01', to: '2026-11-17' });
  assert.equal(calls, before + 2);
});

test('Hygiene page: production, per visit, per hygienist day and the add-on rates', async () => {
  const s = await start();
  try {
    const r = await s.req('/hygiene');
    assert.equal(r.status, 200);
    for (const t of ['Hygiene production', 'Production per hygiene visit', 'Production per hygienist day', 'Perio visits', 'Fluoride per visit', 'By hygienist']) assert.match(r.text, new RegExp(t));
    assert.doesNotMatch(r.text, /Not responding/);
    const nav = (await s.req('/')).text;
    assert.match(nav, /href="\/m\/numbers\/hygiene/);
  } finally { await s.close(); }
});

test('owner settings: job-title rates and targets, owner only, saved to the module folder', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-targets-'));
  const file = path.join(dir, 'targets.json');
  const s = await start({ targetsFile: file });
  try {
    assert.equal((await s.req('/settings', { roles: 'admin' })).status, 403);
    assert.doesNotMatch((await s.req('/', { roles: 'admin' })).text, /Targets and staff costs/); // no button for admins
    const page = await s.req('/settings');
    assert.equal(page.status, 200);
    assert.match(page.text, /Hourly staff cost by job title/);
    assert.match(page.text, /Front desk/);
    const bad = await s.req('/settings', { method: 'POST', body: 'rate_front=9999' });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /Not saved/);
    assert.equal(fs.existsSync(file), false);
    const ok = await s.req('/settings', { method: 'POST', body: 'rate_front=24.50&rate_hygienist=%2458&target_collectionRate=97&target_hygShareLow=' });
    assert.equal(ok.status, 303);
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(j.rates.front, 24.5);
    assert.equal(j.rates.hygienist, 58);
    assert.equal(j.rates.assistant, null);
    assert.equal(j.targets.collectionRate, 0.97);
    assert.equal(j.targets.hygShareLow, 0.30); // cleared box: back to the usual value
    assert.match((await s.req('/collections')).text, /goal 97\.0%/);
    const noTime = (l) => { try { const j = JSON.parse(l); delete j.time; delete j.ms; return JSON.stringify(j); } catch { return l; } };
    assert.ok(!s.logs.map(noTime).some((l) => /24\.5|rate_|"rates"|"targets"/.test(l)), 'values are never logged');
    assert.equal((await s.req('/settings', { method: 'POST', roles: 'admin', body: 'rate_front=1' })).status, 403);
    assert.equal((await s.req('/production', { method: 'POST', body: 'x=1' })).status, 405);
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('monthly goal: produced, scheduled from tomorrow, projected % of goal, doctor and hygiene', async () => {
  const s = await start();
  try {
    const t = (await s.req('/')).text;
    assert.match(t, /goal<\/h2>/);
    assert.match(t, /of goal, projected/);
    assert.match(t, /class="pn-goalbar" role="img" aria-label="[^"]+goal of \$9,200/); // 4,000 + 4,000 + 1,200
    assert.match(t, /<th scope="row">Doctors<\/th>/);
    assert.match(t, /<th scope="row">Hygiene<\/th>/);
    assert.match(t, /Production per staff hour/);
    assert.match(t, /staff hours clocked in Open Dental/);
  } finally { await s.close(); }
});

test('monthly goal: no hourly goals in Open Dental, and an older gateway without the reports', async () => {
  const client = require('./helpers').fakeClient();
  const base = client.runReport;
  client.runReport = async (n, p) => {
    if (n === 'goals_by_day') return { rows: [{ Date: p.from, ProvNum: 1, IsHygienist: 0, HourlyGoal: 0, Hours: 8, Goal: 0, ScheduledProduction: 100 }] };
    return base(n, p);
  };
  let s = await start({ client });
  try { assert.match((await s.req('/')).text, /No goal set in Open Dental/); } finally { await s.close(); }
  const old = require('./helpers').fakeClient();
  const b2 = old.runReport;
  old.runReport = async (n, p) => { if (['goals_by_day', 'staff_hours', 'recall_totals', 'reappointment_rate'].includes(n)) { const e = new Error('Unknown report'); e.status = 404; e.code = 'not_found'; throw e; } return b2(n, p); };
  s = await start({ client: old });
  try {
    const t = (await s.req('/')).text;
    assert.match(t, /goal<\/h2>/);
    assert.match(t, /Not available yet/);
    assert.doesNotMatch(t, /Not responding/);
    assert.match((await s.req('/hygiene')).text, /Not available yet/);
  } finally { await s.close(); }
});

test('Hygiene: recall and reappointment', async () => {
  const s = await start();
  try {
    const t = (await s.req('/hygiene')).text;
    assert.match(t, /Recall and reappointment/);
    assert.match(t, /85\.0%/); // 34 of 40 reappointed
    assert.match(t, /34<\/span> of <span class="pn-num">40/);
    assert.match(t, /Due, no appointment/);
    assert.match(t, /75\.0%/); // 300 of 400 booked ahead
    assert.match((await s.req('/collections')).text, /Collections per staff hour/);
  } finally { await s.close(); }
});

test('staff cost: owner only, by job title, as a share of collections; hygienist production ÷ cost', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-cost-'));
  const file = path.join(dir, 'targets.json');
  const calls = [];
  const client = require('./helpers').fakeClient();
  const base = client.runReport;
  client.runReport = async (n, p) => { calls.push(n); return base(n, p); };
  const s = await start({ client, targetsFile: file });
  try {
    assert.match((await s.req('/')).text, /Put staff in job titles first/);
    const set = await s.req('/settings');
    assert.match(set.text, /name="emp_11"/); // staff list from the time clock
    assert.equal((await s.req('/settings', { method: 'POST', body: 'rate_front=20&rate_hygienist=50&emp_11=front&emp_12=hygienist' })).status, 303);
    const t = (await s.req('/')).text;
    assert.match(t, /Staff cost <span class="tdc-muted">· owner only/);
    assert.match(t, /Staff cost ÷ collections/);
    assert.match(t, /<td>Hygienist<\/td>|>Hygienist</);
    assert.match(t, /hours from staff without a job title/); // Vantoby has no title
    const h = (await s.req('/hygiene')).text;
    assert.match(h, /Hygiene production ÷ hygienist cost/);
    calls.length = 0;
    const admin = (await s.req('/?range=lm', { roles: 'admin' })).text;
    assert.doesNotMatch(admin, /Staff cost/);
    assert.doesNotMatch((await s.req('/hygiene?range=lm', { roles: 'admin' })).text, /hygienist cost/);
    assert.ok(!calls.includes('staff_hours_by_employee'), 'never fetched for an admin');
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('case acceptance on Production; Patients tab with sources and production per visit', async () => {
  const s = await start();
  try {
    const p = (await s.req('/production')).text;
    assert.match(p, /Case acceptance/);
    assert.match(p, /70\.0%/); // (3,000 + 4,000) ÷ 10,000
    assert.match(p, /66\.7%<\/span> leaving out work done the day it was planned/); // (7,000 − 1,000) ÷ 9,000
    assert.match(p, /ready to schedule/);
    const t = (await s.req('/patients')).text;
    assert.match(t, /New patients by source/);
    assert.match(t, /Word of mouth/);
    assert.match(t, /Unknown/);
    assert.match(t, /Production per visit/);
    assert.match(t, /Visits by provider/);
    assert.match((await s.req('/')).text, /href="\/m\/numbers\/patients/);
  } finally { await s.close(); }
});

test('Patients: new-patient acceptance, retention, by month, by provider, patients seen', async () => {
  const s = await start();
  try {
    const t = (await s.req('/patients')).text;
    assert.match(t, /New patients: treatment accepted/);
    assert.match(t, /75\.0%/); // (2,000 + 4,000) ÷ 8,000
    assert.match(t, /Do new patients stay\?/);
    assert.match(t, /60\.0%/); // 12 of 20 back for hygiene
    assert.match(t, /New patients by month/);
    assert.match(t, /New patients by provider/);
    assert.match(t, /Patients seen/);
    assert.match(t, /1\.25<\/span> visits per patient/);
  } finally { await s.close(); }
  const old = require('./helpers').fakeClient();
  const b = old.runReport;
  old.runReport = async (n, p) => { if (/^new_patient|patients_seen/.test(n) && n !== 'new_patients_by_source') { const e = new Error('Unknown report'); e.status = 404; e.code = 'not_found'; throw e; } return b(n, p); };
  const s2 = await start({ client: old });
  try {
    const t = (await s2.req('/patients')).text;
    assert.match(t, /Not available yet/);
    assert.match(t, /New patients by source/); // the rest still works
  } finally { await s2.close(); }
});

test('a report the gateway does not list for this key yet shows "Not available yet", not "Not allowed"', async () => {
  const c = require('./helpers').fakeClient();
  const b = c.runReport;
  c.runReport = async (n, p) => { if (n === 'patients_seen') { const e = new Error('App "numbers" may not run report "patients_seen".'); e.status = 403; e.code = 'forbidden'; throw e; } return b(n, p); };
  const s = await start({ client: c });
  try {
    const t = (await s.req('/patients')).text;
    assert.match(t, /Patients seen[\s\S]{0,400}Not available yet/);
    assert.doesNotMatch(t, /Not allowed/);
  } finally { await s.close(); }
});

test('A/R: over-90-days goal in dollars (2027 plan), yellow when over, never red', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-ar-'));
  const s = await start({ targetsFile: path.join(dir, 'targets.json') });
  try {
    let t = (await s.req('/ar')).text;
    assert.match(t, /goal at most \$20,000/);
    assert.match(t, /typical under 15%/);
    assert.match((await s.req('/settings')).text, /name="target_arOver90Max" value="20000"/);
    assert.equal((await s.req('/settings', { method: 'POST', body: 'target_arOver90Max=1' })).status, 303);
    t = (await s.req('/ar')).text;
    assert.match(t, /goal at most \$1<\/span>|goal at most \$1 /);
    assert.match(t, /over<\/span>|<\/span> over/);
    assert.doesNotMatch(t.slice(t.indexOf('Over 90 days'), t.indexOf('Over 90 days') + 800), /data-status="alert"/);
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Patients: patients coming and leaving (patient_flow)', async () => {
  const s = await start();
  try {
    const t = (await s.req('/patients')).text;
    assert.match(t, /Patients coming and leaving/);
    assert.match(t, /Active patients by month/);
    assert.match(t, /1,030/);
    assert.match(t, /\+<span class="pn-num">|<span class="pn-num">\+30/);
    assert.match(t, /Came back/);
  } finally { await s.close(); }
});

test('issue #36: a gateway that comes up after Practice Numbers is found within seconds, with no failure logged', async () => {
  const client = require('./helpers').fakeClient();
  const health = client.health;
  let up = false;
  client.health = async () => { if (!up) { const e = new Error('connect ECONNREFUSED'); e.status = 0; throw e; } return health(); };
  const s = await start({ client, quickRetryMs: 50 });
  try {
    await new Promise((r) => setTimeout(r, 120)); // first checks fail: the gateway is still starting
    const paused = await s.req('/production');
    assert.equal(paused.status, 503);
    assert.match(paused.text, /http-equiv="refresh"/); // the page reloads by itself
    up = true;
    await new Promise((r) => setTimeout(r, 200)); // quick retry, not 5 minutes
    assert.equal(s.app.guard.ok, true);
    assert.ok(!s.logs.some((l) => /opendental_failed/.test(l)), 'a short start-up gap is not logged as a failure');
    assert.ok(s.logs.some((l) => /opendental_ok/.test(l)));
  } finally { await s.close(); }
});

test('Practice health: vital signs over the last 90 days, with ranges, status words and what changed', async () => {
  const s = await start();
  try {
    const t = (await s.req('/')).text;
    assert.match(t, /Practice health <span class="tdc-muted">· last 90 days/);
    for (const v of ['Collections ÷ net production', 'Case acceptance \\(dollars\\)', 'Hygiene share of production', 'Hygiene reappointment', 'Production per doctor day', 'Production per hygienist day', 'Active patients, past year', 'A\\/R over 90 days']) assert.match(t, new RegExp(v));
    assert.match(t, /class="tdc-badge" data-status="(ok|warn|alert|new)">(Healthy|Watch|Off|No data)</);
    assert.match(t, /Your goal: 98%\+/);
    assert.match(t, /<svg class="pn-spark"/);
    assert.doesNotMatch(t, /Staff cost ÷ collections/); // owner only, and no job titles set
  } finally { await s.close(); }
});

test('health: band and change rules', () => {
  const H = require('../lib/health');
  assert.equal(H.band(0.99, 0.98, null), 'ok');
  assert.equal(H.band(0.93, 0.98, null), 'alert');
  assert.equal(H.band(0.32, 0.30, 0.35), 'ok');
  assert.equal(H.band(0.28, 0.30, 0.35), 'warn');
  assert.equal(H.band(0.15, 0.30, 0.35), 'alert');
  assert.equal(H.band(25000, null, 20000), 'warn');
  assert.equal(H.band(null, 0.9, null), 'new');
  const m = H.changes([{ id: 'a', label: 'Collections ÷ net production', fmt: 'pct', value: 0.91, prev: 0.97 }, { id: 'b', label: 'Hygiene reappointment', fmt: 'pct', value: 0.925, prev: 0.92 }]);
  assert.equal(m.length, 1);
  assert.match(m[0].text, /fell from 97\.0% to 91\.0%/);
  assert.equal(m[0].good, false);
});
