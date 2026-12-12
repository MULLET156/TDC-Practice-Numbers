'use strict';
// Practice Numbers: routes, the Dashboard signature check (CONTRACT §3), the
// owner/admin role check, the demo/real check (CONTRACT §1), the tile
// (§5), the manifest (§4), /health and request logs (§8).

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { verifyTdcRequest, hasRole, officeFromHeaders } = require('./tdc-verify');
const { checkDemoOnly } = require('../vendor/opendental-core/gateway-client');
const { createData } = require('./data');
const P = require('./periods');
const pages = require('./pages');
const { money, delta, pct, signed } = require('./fmt');

const VERSION = require('../package.json').version;
const ROLES = ['owner', 'admin'];
const STAGE_CHECK_MS = 5 * 60 * 1000;
// Issue #36: when TrueNAS restarts the suite, every part starts at once and the first
// gateway check can run before the gateway listens. After a failure, try again every
// 5 seconds for 2 minutes, and log "unreachable" only if it lasts past that.
const QUICK_RETRY_MS = 5000;
const QUICK_WINDOW_MS = 2 * 60 * 1000;

const MANIFEST = {
  contract: 1,
  id: 'numbers',
  name: 'Practice Numbers',
  version: VERSION,
  description: 'Production, collections, A/R and trends. Owner and admin only.',
  icon: 'chart',
  opendental: 'read',
  roles: ROLES,
  nav: pages.PAGES.map((p) => ({ label: p.label, path: p.path })),
  uses: ['quickbooks'], // CONTRACT §4, §8: the Dashboard sends QBO_CLIENT_ID and QBO_CLIENT_SECRET
  tiles: [
    { id: 'production-mtd', title: 'Production MTD', path: '/tiles/production-mtd', roles: ROLES, refreshSeconds: 300 },
  ],
};

const STATIC = {
  '/static/numbers.css': ['numbers.css', 'text/css; charset=utf-8'],
  '/static/numbers.js': ['numbers.js', 'text/javascript; charset=utf-8'],
};

function send(res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');

/**
 * @param {object} o
 * @param {string|function} o.secret  MODULE_SECRET, or a function returning the current one
 *                              (it can change while running: CONTRACT §8 module.env)
 * @param {boolean} [o.demoOnly] TDC_DEMO_ONLY=on: refuse anything but the demo Open Dental
 * @param {string} [o.stage]     old TDC_STAGE (design = demo only), accepted during the switch-over
 * @param {object} o.client     gateway client from core/ (createClient with gatewayUrl/gatewayKey)
 * @param {boolean} [o.lists]   patient lists on the A/R page (PATIENT_LISTS, default on)
 * @param {string[]} [o.countCodes]  procedure codes for "Procedures I watch" (COUNT_CODES)
 * @param {string} [o.tz]       office time zone
 */
function createApp({ secret, stage, demoOnly, client, switchedOff = () => false, lists = true, countCodes = [], tz = 'America/Los_Angeles', clinicDays = null, firstPaintMs = 1500, targetsFile = null, getSetting = () => undefined, qboFile = null, qboFetch, qboUrls, now = () => Date.now(), log = (l) => console.log(l), tileTimeoutMs = 2500, quickRetryMs = QUICK_RETRY_MS }) {
  // A missing or too-short secret isn't fatal: the Dashboard may not have written
  // module.env yet. Until it does, every signed request gets 401 and /health says so.
  const getSecret = () => {
    const v = typeof secret === 'function' ? secret() : secret;
    return typeof v === 'string' && v.length >= 64 ? v : null;
  };
  if (demoOnly === undefined) demoOnly = stage === 'design';
  demoOnly = !!demoOnly;
  const data = createData({ client, now, tz, countCodes });

  // ---- Demo/real check (CONTRACT §1, 2026-11-30) ----
  // The gateway's /health says which Open Dental it's connected to: "demo",
  // "real" or "not-set" (older gateways: stage design/live and fake). With
  // TDC_DEMO_ONLY=on (laptops, tests, CI) anything but "demo" stops the pages.
  async function checkOpenDental() {
    let h;
    try {
      h = await checkDemoOnly(client, demoOnly ? { TDC_DEMO_ONLY: 'on' } : {});
    } catch (e) {
      if (e && e.code === 'config' && /TDC_DEMO_ONLY/.test(e.message)) {
        throw Object.assign(new Error('TDC_DEMO_ONLY is on, but the gateway isn\'t connected to the demo Open Dental. Practice Numbers shows nothing, so a test setup never touches real patients.'), { code: 'not_demo' });
      }
      throw e;
    }
    if (h.opendental === 'not-set') throw Object.assign(new Error('The gateway isn\'t connected to Open Dental yet (Dashboard → Settings → Connections).'), { code: 'not_set' });
    return h;
  }
  const targets = require('./targets').createTargets(targetsFile);
  // QuickBooks Online, owner only (lib/qbo.js). Never logs amounts, names or tokens.
  const qbo = require('./qbo').createQbo({ getSetting, file: qboFile, now, log, ...(qboFetch ? { fetchImpl: qboFetch } : {}), ...(qboUrls ? { urls: qboUrls } : {}) });
  const O = require('./overhead');
  /** Staff for the job-title list: needs the staff_hours_by_employee report (opendental-claude #82). Null until then. */
  async function staffList() {
    const to = data.today(); const from = P.addDays(to, -90);
    const r = await data.report('staff_hours_by_employee', { from, to });
    if (!r.ok) return null;
    return r.rows.filter((x) => !Number(x.IsHidden)).map((x) => ({ id: String(x.EmployeeNum), name: String(x.FName || `#${x.EmployeeNum}`) }));
  }
  function readBody(req, max) {
    return new Promise((resolve, reject) => {
      const chunks = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n > max) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }
  const inflight = new Map(); // page renders under way, so a reload or _wait shares them
  const guard = { ok: false, message: 'Practice Numbers hasn\'t checked the gateway yet.', at: 0, running: null, why: null, failingSince: 0, logged: false, quick: null };
  function checkGateway() {
    if (guard.running) return guard.running;
    guard.running = checkOpenDental()
      .then(async (h) => {
        const was = guard.ok;
        guard.ok = true; guard.message = ''; guard.why = null; guard.failingSince = 0; guard.logged = false;
        if (was) return;
        // First good check (or back after a problem): say so in the log, and try this
        // module's key with one tiny totals report (a count, no patients).
        const t = data.today();
        const key = await data.report('new_patients', { from: t, to: t }, { noCache: true });
        log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'opendental_ok', opendental: h.opendental, demo_only: demoOnly, gateway_version: (h && h.version) || null, key_ok: key.ok, ...(key.ok ? {} : { key_problem: key.why }) }));
      })
      .catch((e) => {
        const wasOk = guard.ok;
        guard.ok = false;
        const why = e && e.code === 'no_key' ? (switchedOff() ? 'off' : 'no_key') : e && e.code === 'not_demo' ? 'stage' : e && e.code === 'not_set' ? 'not_set' : 'unreachable';
        guard.message = {
          off: ' Practice Numbers is switched off in the Dashboard.',
          no_key: ' Practice Numbers doesn\'t have its gateway key yet. Enter it in the Dashboard: Settings → Modules → Practice Numbers. It starts working within a minute, no restart needed.',
          stage: ` ${e && e.message}`,
          not_set: ` ${e && e.message}`,
          unreachable: ' The Open Dental gateway didn\'t answer, so nothing can be checked. It may be off, or its address (GATEWAY_URL) may be wrong. This page tries again by itself.',
        }[why];
        data.clear();
        if (wasOk || !guard.failingSince || guard.why !== why) { guard.failingSince = now(); guard.logged = false; }
        guard.why = why;
        // "Unreachable" is often just the gateway still starting: log it only once it has
        // lasted past the quick-retry window. Settings problems are logged at once.
        const lasted = now() - guard.failingSince >= QUICK_WINDOW_MS;
        if (!guard.logged && (why !== 'unreachable' || lasted)) {
          guard.logged = true;
          log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'opendental_failed', reason: why, ...(why === 'unreachable' ? { for_seconds: Math.round((now() - guard.failingSince) / 1000) } : {}) }));
        }
        if (why === 'unreachable' && !lasted && !guard.quick) {
          guard.quick = setTimeout(() => { guard.quick = null; checkGateway(); }, quickRetryMs);
          if (guard.quick.unref) guard.quick.unref();
        }
      })
      .finally(() => { guard.at = now(); guard.running = null; });
    return guard.running;
  }
  async function stageOk() {
    if (!guard.ok && now() - guard.at > quickRetryMs) await checkGateway();
    return guard.ok;
  }

  // Tile colours (DESIGN.md, plan item 5): alert = needs action today, warn = worth
  // a look, ok = a normal day. Behind last month's pace is worth a look, never red,
  // and only once the month is past its first few clinic days.
  async function productionTile(office) {
    const range = P.resolveRange({ range: 'mtd' }, data.today(), office);
    const [cur, prev] = await Promise.all([
      data.report('production_by_provider', { from: range.cur.from, to: range.cur.to }),
      data.report('production_by_provider', { from: range.prev.from, to: range.prev.to }),
    ]);
    const updated = new Date(now()).toISOString();
    if (!cur.ok) return { title: 'Production MTD', value: pages.SHORT_WHY[cur.why] || 'Not responding', status: 'warn', items: [], link: '/', updated };
    const sum = (r) => r.rows.reduce((s, x) => s + (Number(x.GrossProduction) || 0), 0);
    const c = sum(cur); const p = prev.ok ? sum(prev) : null;
    const d = delta(c, p, true);
    const items = [];
    if (p !== null) items.push({ text: `Same point last month (${range.prev.short}, ${range.clinic.days} clinic day${range.clinic.days === 1 ? '' : 's'}): ${money(p)}`, href: '/' });
    if (d.dir === 'up' || d.dir === 'down') items.push({ text: `${d.dir === 'up' ? '▲ up' : '▼ down'} ${d.pct === null ? signed(d.diff) : `${pct(Math.abs(d.pct))} (${signed(d.diff)})`}`, href: '/' });
    items.push({ text: `${range.cur.short} so far`, href: '/production' });
    const behind = p !== null && c < p && !range.clinic.early;
    return { title: 'Production MTD', value: money(c), status: behind ? 'warn' : 'ok', items, link: '/', updated };
  }

  async function handle(req, res, who) {
    const url = new URL(req.url, 'http://module');
    const p = url.pathname;
    const office = officeFromHeaders(req);
    data.setTz(office.tz);
    const officeDays = { days: office.days || clinicDays, closed: office.closed || [] }; // clinic days, Dashboard first
    who.prov = office.prov; // provider colours from Dashboard → Settings → Providers
    who.targets = targets.get().targets;
    const isPost = req.method === 'POST' && ['/settings', '/qbo/connect', '/qbo/disconnect'].includes(p);
    if (req.method !== 'GET' && req.method !== 'HEAD' && !isPost) return send(res, 405, 'Method not allowed', 'text/plain; charset=utf-8', { Allow: 'GET, HEAD' });

    // CONTRACT §4: the manifest (requested as user "dashboard", role "system").
    if (p === '/manifest.json') return json(res, 200, MANIFEST);

    if (STATIC[p]) {
      const [file, type] = STATIC[p];
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
      return res.end(fs.readFileSync(path.join(__dirname, '..', 'public', file)));
    }

    // Everything below is owner and admin only (checked here, not just by the Dashboard).
    if (!hasRole(who, ROLES)) {
      if (p.startsWith('/tiles/') || p.startsWith('/api/')) return json(res, 403, { error: 'Not allowed' });
      return send(res, 403, pages.notAllowedPage({ who }));
    }

    // Owner settings: hourly cost per job title and the typical targets (owner role only;
    // the Dashboard checks the form came from its own site, CONTRACT §3).
    if (p === '/settings') {
      if (!hasRole(who, ['owner'])) return send(res, 403, pages.notAllowedPage({ who }));
      const range0 = P.resolveRange({}, data.today(), officeDays);
      if (isPost) {
        const raw = await readBody(req, 65536).catch(() => null);
        if (raw === null) return send(res, 413, 'Too large', 'text/plain; charset=utf-8');
        const form = Object.fromEntries(new URLSearchParams(raw));
        const r = targets.save(form);
        log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'settings_saved', user: who.user, ok: r.ok })); // never the values
        if (!r.ok) return send(res, 400, pages.settingsPage({ who, range: range0, settings: targets.get(), errors: r.errors, employees: await staffList(), qbo: qbo.status(), oh: await O.load(qbo, data, targets.get()) }));
        res.writeHead(303, { Location: `${who.base}/settings?saved=1`, 'Cache-Control': 'no-store' });
        return res.end();
      }
      const [employees, oh] = await Promise.all([staffList(), O.load(qbo, data, targets.get())]);
      return send(res, 200, pages.settingsPage({ who, range: range0, settings: targets.get(), saved: url.searchParams.get('saved') === '1', employees, qbo: qbo.status(), oh, qboMsg: url.searchParams.get('qbo') }));
    }

    // QuickBooks Online sign-in (owner only). Works even while Open Dental is paused.
    if (p.startsWith('/qbo/')) {
      if (!hasRole(who, ['owner'])) return send(res, 403, pages.notAllowedPage({ who }));
      const range0 = P.resolveRange({}, data.today(), officeDays);
      const back = (m) => { res.writeHead(303, { Location: `${who.base}/settings?qbo=${m}#quickbooks`, 'Cache-Control': 'no-store' }); res.end(); };
      if (p === '/qbo/connect' && isPost) {
        await readBody(req, 4096).catch(() => null);
        // The address QuickBooks sends the owner back to. It must match one listed in the Intuit
        // app exactly: QBO_REDIRECT_URI if set, else this Dashboard's address (the form's Origin).
        const origin = String(req.headers.origin || '');
        const okOrigin = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/i.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(origin);
        const redirectUri = String(getSetting('QBO_REDIRECT_URI') || '').trim() || (okOrigin ? `${origin}${who.base}/qbo/callback` : '');
        if (!redirectUri) return back('no_address');
        const st = qbo.start({ user: who.user, redirectUri });
        if (!st.ok) return back(st.why);
        // A link, not a redirect: the Dashboard never follows a module's redirect off-site.
        return send(res, 200, pages.qboGoPage({ who, range: range0, url: st.url, redirectUri }));
      }
      if (p === '/qbo/callback' && req.method === 'GET') {
        const q = url.searchParams;
        const r = await qbo.finish({ user: who.user, code: q.get('code'), state: q.get('state'), realmId: q.get('realmId'), error: q.get('error') });
        return back(r.ok ? 'connected' : r.why);
      }
      if (p === '/qbo/disconnect' && isPost) {
        await readBody(req, 4096).catch(() => null);
        await qbo.disconnect({ user: who.user });
        return back('disconnected');
      }
      return send(res, 404, pages.notFoundPage({ who }));
    }

    if (p === '/tiles/production-mtd') {
      if (!(await stageOk())) return json(res, 200, { title: 'Production MTD', value: guard.why === 'off' ? 'Off' : 'Paused', status: guard.why === 'off' ? 'warn' : 'alert', items: [], link: '/', updated: new Date(now()).toISOString() });
      const timeout = new Promise((r) => setTimeout(() => r(null), tileTimeoutMs).unref());
      const tile = await Promise.race([productionTile(officeDays), timeout]);
      return json(res, 200, tile || { title: 'Production MTD', value: 'Loading…', status: 'new', items: [], link: '/', updated: new Date(now()).toISOString() });
    }
    if (p.startsWith('/tiles/')) return json(res, 404, { error: 'No such tile' });

    if (!(await stageOk())) {
      if (p.startsWith('/api/')) return json(res, 503, { error: guard.why === 'off' ? 'switched off' : 'paused' });
      // Switched off in the Dashboard (no gateway key in module.env): a friendly page, not an error.
      if (guard.why === 'off') return send(res, 200, pages.switchedOffPage({ who }));
      return send(res, 503, pages.pausedPage({ who, message: guard.message, refresh: guard.why === 'unreachable' ? 10 : 0 }));
    }

    const query = Object.fromEntries(url.searchParams);
    const waiting = query._wait === '1';
    delete query._wait;
    const today = data.today();
    const range = P.resolveRange(query, today, officeDays);

    const RENDER = {
      '/': async () => {
        const lmFrom = P.addMonths(P.monthStart(today), -1);
        const owner = hasRole(who, ['owner']);
        const [cmp, sched, trend, lm, wd, goal, hours, sc] = await Promise.all([
          data.compare(range), data.scheduledRestOfMonth(), data.trend(),
          data.report('production_by_provider', { from: lmFrom, to: P.monthEnd(lmFrom) }),
          data.perDay(range), data.goal(), data.staffHours(range),
          owner ? data.staffCost(range, targets.get()) : null, // owner only, never fetched for admins
        ]);
        const lastMonthGross = lm.ok ? lm.rows.reduce((s, r) => s + (Number(r.GrossProduction) || 0), 0) : null;
        // Practice health: the vital signs over the last 90 days (lib/health.js).
        const H = require('./health');
        const oh = owner ? await O.load(qbo, data, targets.get()) : null; // owner only, never fetched for admins
        const g = await H.gather(data, { owner, settings: owner ? targets.get() : null });
        g.oh = oh;
        const vitals = H.vitals(g, who.targets);
        const moves = H.changes(vitals);
        return pages.glancePage({ who, range, cmp, sched, trend, lastMonthGross, today, wd, goal, hours, sc, vitals, moves, oh });
      },
      '/per-day': async () => {
        // One fetch covers the last 12 months against a year earlier, and the weeks 52 weeks back.
        const W = require('./workdays');
        const first = [W.monthsYoY(today)[0].lyFrom, P.addDays(range.cur.from, -364)].sort()[0];
        const wd = await data.perDay(range, first);
        return pages.perDayPage({ who, range, wd, days: wd.ok ? wd.days : [], today });
      },
      '/production': async () => {
        const [cmp, days, codes, counts, acc] = await Promise.all([
          data.compare(range), data.byDay(range.cur.from, range.cur.to), data.byCode(range.cur.from, range.cur.to), data.counts(range), data.acceptance(range),
        ]);
        const [provs, prevProvs] = await Promise.all([data.byProvider(cmp.cur), data.byProvider(cmp.prev)]);
        return pages.productionPage({ who, range, cmp, provs, prevProvs, days, codes, counts, acc });
      },
      '/hygiene': async () => {
        const owner = hasRole(who, ['owner']);
        const [hy, rc, sc] = await Promise.all([data.hygiene(range), data.recall(range), owner ? data.staffCost(range, targets.get()) : null]);
        return pages.hygienePage({ who, range, hy, rc, sc });
      },
      '/patients': async () => {
        const [cmp, vis, src, np, fl] = await Promise.all([data.compare(range), data.visits(range), data.sources(range), data.newPatientStats(range), data.flow()]);
        const provs = await data.byProvider(cmp.cur);
        return pages.patientsPage({ who, range, cmp, vis, src, provs, np, fl });
      },
      '/collections': async () => {
        const [cmp, trend, hours] = await Promise.all([data.compare(range), data.trend(), data.staffHours(range)]);
        const provs = await data.byProvider(cmp.cur);
        return pages.collectionsPage({ who, range, cmp, provs, trend, hours });
      },
      '/ar': async () => {
        const [ar, cmp] = await Promise.all([data.arSummary(), data.compare(range)]);
        return pages.arPage({ who, range, ar, cmp, lists });
      },
    };
    if (RENDER[p]) {
      // Issue #24: never leave the page blank while Open Dental is slow. If the numbers
      // aren't ready in a moment, send "Loading…" cards; numbers.js asks again with
      // _wait=1 (which waits for this same job) and then reloads from the warm cache.
      const key = `${who.user}|${p}|${new URLSearchParams(query)}|${office.tz}|${JSON.stringify(officeDays)}`;
      let job = inflight.get(key);
      if (!job) {
        job = RENDER[p]();
        job.catch(() => {}).finally(() => inflight.delete(key));
        inflight.set(key, job);
      }
      if (waiting) {
        await Promise.race([job.catch(() => {}), new Promise((r) => setTimeout(r, 180000).unref())]);
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        return res.end();
      }
      const html = await Promise.race([job, new Promise((r) => setTimeout(() => r(null), firstPaintMs).unref())]);
      return send(res, 200, html === null ? pages.loadingPage({ who, range, current: p }) : html);
    }

    // Patient lists: only after a tap on the A/R page. Never cached, never logged.
    if (p.startsWith('/api/list/')) {
      if (!lists) return json(res, 404, { error: 'Patient lists are turned off (PATIENT_LISTS=off).' });
      const which = p.slice('/api/list/'.length);
      const fn = { families: data.arFamilies, outstanding: data.claimsOutstanding, unsent: data.claimsUnsent }[which];
      if (!fn) return json(res, 404, { error: 'No such list' });
      const out = await fn();
      if (!out.ok) return json(res, 502, { error: pages.SHORT_WHY[out.why] || 'Not responding' });
      return json(res, 200, { rows: out.rows, truncated: !!out.truncated });
    }

    return send(res, 404, pages.notFoundPage({ who }));
  }

  const server = http.createServer((req, res) => {
    const start = now();
    let user = '-';
    res.on('finish', () => {
      // CONTRACT §8: one JSON line per request. Path only: no query, no bodies, no patients.
      log(JSON.stringify({ time: new Date(start).toISOString(), user, method: req.method, path: req.url.split('?')[0], status: res.statusCode, ms: now() - start }));
    });
    if (req.method === 'GET' && req.url === '/health') {
      const h = { ok: true, version: VERSION, contract: 1 };
      // Additive: tells the Dashboard's status light that the keys aren't in yet.
      if (!getSecret() || guard.why === 'no_key') h.settings = 'waiting';
      if (guard.why === 'off') h.settings = 'off';
      return json(res, 200, h);
    }

    // CONTRACT §3: everything else must be signed by the Dashboard.
    const s = getSecret();
    const who = s ? verifyTdcRequest(s, req, now()) : null;
    if (!who) { req.resume(); return send(res, 401, 'Unauthorized', 'text/plain; charset=utf-8'); }
    user = who.user;
    handle(req, res, who).catch((err) => {
      log(JSON.stringify({ time: new Date(now()).toISOString(), event: 'error', path: req.url.split('?')[0], code: (err && err.code) || 'error' }));
      if (!res.headersSent) send(res, 500, 'Something went wrong. Try again in a minute.', 'text/plain; charset=utf-8'); else res.destroy();
    });
    return undefined;
  });

  let timer = null;
  server.on('listening', () => {
    checkGateway();
    timer = setInterval(checkGateway, STAGE_CHECK_MS); timer.unref();
  });
  server.on('close', () => { clearInterval(timer); if (guard.quick) clearTimeout(guard.quick); });
  /** Settings changed (a new key or secret in module.env): forget cached numbers and check again. */
  function reconfigure() {
    data.clear(); inflight.clear();
    guard.ok = false; guard.at = 0;
    return checkGateway();
  }

  return { server, checkGateway, reconfigure, guard, data };
}

module.exports = { createApp, MANIFEST, VERSION };
