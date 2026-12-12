'use strict';
// QuickBooks Online overhead (lib/qbo.js, lib/overhead.js) against a made-up Intuit.
// Every company, account and amount here is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start } = require('./helpers');
const { parseProfitAndLoss } = require('../lib/qbo');
const O = require('../lib/overhead');
const P = require('../lib/periods');

const BASE = 'https://intuit.test';
const URLS = { auth: `${BASE}/connect/oauth2`, token: `${BASE}/oauth2/v1/tokens/bearer`, revoke: `${BASE}/v2/oauth2/tokens/revoke`, api: BASE, sandbox: BASE };
const KEYS = { QBO_CLIENT_ID: 'cid-invented', QBO_CLIENT_SECRET: 'csecret-invented' };

/** Invented monthly P&L: income 100,000; overhead 53,000; officer salary 15,000 (not overhead). */
function profitAndLoss(from, to) {
  const months = [];
  for (let m = P.monthStart(from); m <= to; m = P.addMonths(m, 1)) months.push([m, P.monthEnd(m)]);
  const col = (v) => [...months.map(() => ({ value: String(v) })), { value: String(v * months.length) }];
  const data = (id, name, v) => ({ type: 'Data', ColData: [{ value: name, id: String(id) }, ...col(v)] });
  const section = (group, title, rows, total) => ({ type: 'Section', group, Header: { ColData: [{ value: title }] }, Rows: { Row: rows }, Summary: { ColData: [{ value: `Total ${title}` }, ...col(total)] } });
  return {
    Header: { ReportName: 'ProfitAndLoss' },
    Columns: { Column: [{ ColTitle: '', ColType: 'Account' }, ...months.map(([a, b]) => ({ ColTitle: P.monthLabel(a), ColType: 'Money', MetaData: [{ Name: 'StartDate', Value: a }, { Name: 'EndDate', Value: b }] })), { ColTitle: 'Total', ColType: 'Money' }] },
    Rows: { Row: [
      section('Income', 'Income', [data(1, 'Dental fees', 100000)], 100000),
      section('COGS', 'Cost of Goods Sold', [data(50, 'Lab fees', 8000), data(51, 'CEREC blocks', 2000)], 10000),
      { type: 'Section', group: 'GrossProfit', Summary: { ColData: [{ value: 'Gross Profit' }, ...col(90000)] } },
      section('Expenses', 'Expenses', [
        { type: 'Section', Header: { ColData: [{ value: 'Payroll Expenses', id: '59' }] }, Rows: { Row: [data(60, 'Wages', 25000), data(61, 'Payroll taxes', 2500)] }, Summary: { ColData: [{ value: 'Total Payroll Expenses' }, ...col(27500)] } },
        data(70, 'Rent', 6000), data(71, 'Dental supplies', 6000), data(72, 'Advertising', 2000), data(73, 'Software', 1500), data(74, 'Officer salary', 15000),
      ], 58000),
      { type: 'Section', group: 'NetIncome', Summary: { ColData: [{ value: 'Net Income' }, ...col(32000)] } },
    ] },
  };
}

function fakeIntuit() {
  const calls = [];
  const st = { refreshValid: true, apiStatus: 200, n: 1 };
  async function fetchImpl(url, opts = {}) {
    const u = new URL(url);
    calls.push({ path: u.pathname, opts });
    const res = (status, body) => ({ status, text: async () => JSON.stringify(body) });
    if (u.pathname === '/oauth2/v1/tokens/bearer') {
      if (opts.headers.Authorization !== `Basic ${Buffer.from(`${KEYS.QBO_CLIENT_ID}:${KEYS.QBO_CLIENT_SECRET}`).toString('base64')}`) return res(401, { error: 'invalid_client' });
      const f = new URLSearchParams(opts.body);
      if (f.get('grant_type') === 'authorization_code') {
        if (f.get('code') !== 'good-code' || !f.get('redirect_uri')) return res(400, { error: 'invalid_grant' });
        return res(200, { access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, x_refresh_token_expires_in: 8726400 });
      }
      if (f.get('grant_type') === 'refresh_token') {
        if (!st.refreshValid || f.get('refresh_token') !== `rt-${st.n}`) return res(400, { error: 'invalid_grant' });
        st.n += 1;
        return res(200, { access_token: `at-${st.n}`, refresh_token: `rt-${st.n}`, expires_in: 3600 });
      }
    }
    if (u.pathname === '/v2/oauth2/tokens/revoke') return res(200, {});
    if (!/^Bearer at-/.test(opts.headers.Authorization || '')) return res(401, {});
    if (/\/companyinfo\//.test(u.pathname)) return res(200, { CompanyInfo: { CompanyName: 'Invented Dental Co' } });
    if (/\/reports\/ProfitAndLoss$/.test(u.pathname)) {
      if (st.apiStatus !== 200) return res(st.apiStatus, {});
      return res(200, profitAndLoss(u.searchParams.get('start_date'), u.searchParams.get('end_date')));
    }
    return res(404, {});
  }
  return { fetch: fetchImpl, calls, st };
}

// Open Dental collections: 90,000 every month.
const reports = {
  collections_by_month: (p) => {
    const rows = [];
    for (let m = P.monthStart(p.from); m <= p.to; m = P.addMonths(m, 1)) rows.push({ Month: m.slice(0, 7), PatientPayments: 30000, InsurancePayments: 60000, TotalCollections: 90000 });
    return { rows };
  },
};

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'pn-qbo-')); }
const ORIGIN = 'https://office.test:3443';

async function connect(s) {
  const go = await s.req('/qbo/connect', { method: 'POST', body: '', headers: { origin: ORIGIN } });
  assert.equal(go.status, 200);
  const href = /href="(https:\/\/intuit\.test\/connect\/oauth2\?[^"]+)"/.exec(go.text)[1].replace(/&amp;/g, '&');
  const q = new URL(href).searchParams;
  return { go, q, finish: (code = 'good-code', state = q.get('state')) => s.req(`/qbo/callback?code=${code}&state=${state}&realmId=4620816365`) };
}

test('parseProfitAndLoss: accounts by month, parents not counted twice, income and net income', () => {
  const pl = parseProfitAndLoss(profitAndLoss('2026-01-01', '2026-03-31'));
  assert.equal(pl.months.length, 3);
  assert.equal(pl.months[0].from, '2026-01-01');
  assert.deepEqual(pl.accounts.map((a) => a.name), ['Dental fees', 'Lab fees', 'CEREC blocks', 'Wages', 'Payroll taxes', 'Rent', 'Dental supplies', 'Advertising', 'Software', 'Officer salary']);
  assert.equal(pl.accounts.find((a) => a.name === 'Wages').group, 'Expenses');
  assert.equal(pl.accounts.find((a) => a.name === 'CEREC blocks').group, 'COGS');
  assert.deepEqual(pl.income, [100000, 100000, 100000]);
  assert.deepEqual(pl.netIncome, [32000, 32000, 32000]);
});

test('overhead: guesses, the owner\'s choices win, doctor pay left out', () => {
  assert.equal(O.guess('CEREC blocks'), 'lab');
  assert.equal(O.guess('Officer salary'), 'skip');
  assert.equal(O.guess('Office supplies'), 'other');
  assert.equal(O.guess('Payroll taxes'), 'staff');
  assert.equal(O.guess('Rent'), 'facility');
  const pl = parseProfitAndLoss(profitAndLoss('2026-01-01', '2026-06-30'));
  const trend = pl.months.map((m) => ({ from: m.from, collections: 90000 }));
  const a = O.summarize(pl, {}, trend);
  assert.equal(a.last3.overhead, 3 * 53000);
  assert.equal(a.last3.groups.skip, 3 * 15000);
  assert.equal(a.last3.groups.lab, 3 * 10000);
  assert.equal(Math.round(a.last3.rate * 1000), Math.round((53000 / 90000) * 1000));
  assert.equal(Math.round(a.last3.profit * 100), 47);
  assert.ok(a.prev3);
  const b = O.summarize(pl, { 73: 'skip' }, trend); // the owner moves Software out of overhead
  assert.equal(b.last3.overhead, 3 * 51500);
  assert.equal(b.accounts.find((x) => x.key === '73').guessed, false);
});

test('QuickBooks: keys first, then connect (owner only), tokens kept in /config, overhead on the pages', async () => {
  const dir = tmp();
  const intuit = fakeIntuit();
  const settings = {};
  const s = await start({ reports, targetsFile: path.join(dir, 'targets.json'), qbo: { settings, file: path.join(dir, 'quickbooks.json'), fetch: intuit.fetch, urls: URLS } });
  try {
    assert.deepEqual((await s.req('/manifest.json', { roles: 'system' })).json.uses, ['quickbooks']);
    // No keys yet: how to get them.
    let page = await s.req('/settings');
    assert.match(page.text, /Settings → Connections → QuickBooks Online/);
    assert.doesNotMatch(page.text, /Connect QuickBooks<\/button>/);
    assert.match((await s.req('/')).text, /Connect QuickBooks to see overhead/);

    Object.assign(settings, KEYS);
    page = await s.req('/settings');
    assert.match(page.text, /action="\/m\/numbers\/qbo\/connect"/);
    assert.equal((await s.req('/qbo/connect', { method: 'POST', roles: 'admin', body: '', headers: { origin: ORIGIN } })).status, 403);
    assert.equal((await s.req('/qbo/callback?code=x&state=y&realmId=1', { roles: 'admin' })).status, 403);

    const c = await connect(s);
    assert.equal(c.q.get('client_id'), KEYS.QBO_CLIENT_ID);
    assert.equal(c.q.get('scope'), 'com.intuit.quickbooks.accounting');
    assert.equal(c.q.get('redirect_uri'), `${ORIGIN}/m/numbers/qbo/callback`);
    assert.match(c.go.text, /Continue to QuickBooks/);

    // A made-up state is refused; the real one works once.
    let back = await c.finish('good-code', 'not-the-state');
    assert.equal(back.status, 303);
    assert.match(back.headers.location, /qbo=state/);
    back = await c.finish();
    assert.equal(back.headers.location, '/m/numbers/settings?qbo=connected#quickbooks');
    assert.match((await c.finish()).headers.location, /qbo=state/); // used up

    const file = path.join(dir, 'quickbooks.json');
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.refreshToken, 'rt-1');
    assert.equal(saved.realmId, '4620816365');
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);

    page = await s.req('/settings?qbo=connected');
    assert.match(page.text, /Connected to <strong>Invented Dental Co<\/strong>/);
    assert.match(page.text, /name="acct_74"/);
    assert.match(page.text, /Guess: Not overhead/);

    // At a glance (owner): the group table and two new vital signs.
    const glance = await s.req('/?_x=1');
    assert.match(glance.text, /Where the money goes/);
    assert.match(glance.text, /Overhead ÷ collections/);
    assert.match(glance.text, /Profit before doctor pay/);
    assert.match(glance.text, /58\.9%/); // 53,000 ÷ 90,000
    assert.match(glance.text, /sorted by a guess/);

    // Admins never see it, and their visit doesn't call QuickBooks.
    const before = intuit.calls.length;
    const admin = await s.req('/?_y=1', { roles: 'admin' });
    assert.doesNotMatch(admin.text, /Where the money goes|Overhead ÷ collections/);
    assert.equal(intuit.calls.length, before);

    // The owner sorts the accounts; "Guess" goes back to the guess.
    assert.equal((await s.req('/settings', { method: 'POST', body: 'acct_74=skip&acct_73=skip&acct_50=' })).status, 303);
    const t = JSON.parse(fs.readFileSync(path.join(dir, 'targets.json'), 'utf8'));
    assert.deepEqual(t.accounts, { 73: 'skip', 74: 'skip' });

    // Nothing from the books or the sign-in is logged.
    const logs = s.logs.join('\n');
    for (const secret of ['rt-1', 'at-1', 'good-code', 'Invented Dental', 'csecret', 'Officer', '53000', '53,000', c.q.get('state')]) assert.ok(!logs.includes(secret), `log has ${secret}`);
    assert.match(logs, /"event":"qbo_connected"/);

    // Disconnect: told to QuickBooks, forgotten here.
    back = await s.req('/qbo/disconnect', { method: 'POST', body: '' });
    assert.match(back.headers.location, /qbo=disconnected/);
    assert.ok(intuit.calls.some((x) => x.path === '/v2/oauth2/tokens/revoke'));
    assert.equal(fs.existsSync(file), false);
    assert.match((await s.req('/?_z=1')).text, /Connect QuickBooks to see overhead/);
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('QuickBooks: a new refresh token is saved; an ended connection asks to reconnect', async () => {
  const dir = tmp();
  const intuit = fakeIntuit();
  let clock = Date.now();
  const s = await start({ reports, now: () => clock, targetsFile: path.join(dir, 'targets.json'), qbo: { settings: { ...KEYS }, file: path.join(dir, 'quickbooks.json'), fetch: intuit.fetch, urls: URLS } });
  try {
    const c = await connect(s);
    await c.finish();
    clock += 2 * 60 * 60 * 1000; // past the access token and the hourly cache
    const page = await s.req('/', { time: clock });
    assert.match(page.text, /Where the money goes/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'quickbooks.json'), 'utf8')).refreshToken, 'rt-2');

    intuit.st.refreshValid = false;
    clock += 2 * 60 * 60 * 1000;
    const again = await s.req('/', { time: clock });
    assert.match(again.text, /Reconnect QuickBooks/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'quickbooks.json'), 'utf8')).needsReconnect, true);
    assert.match((await s.req('/settings', { time: clock })).text, /Reconnect QuickBooks<\/button>/);
  } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
