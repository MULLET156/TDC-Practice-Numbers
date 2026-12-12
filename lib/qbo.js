'use strict';
/**
 * QuickBooks Online (Ryan, 2026-12-11; CONTRACT §4 "uses": ["quickbooks"], §8): the monthly
 * Profit and Loss, read only, for overhead and profit. Owner only.
 *
 *  - The app keys (QBO_CLIENT_ID, QBO_CLIENT_SECRET) come from module.env, written by the
 *    Dashboard's Settings → Connections → QuickBooks Online card.
 *  - The owner connects once from Targets and staff costs (OAuth 2, Accounting scope). The
 *    company id and refresh token are kept in $TDC_CONFIG/quickbooks.json (mode 600); the
 *    one-hour access token stays in memory. QuickBooks hands out a new refresh token now and
 *    then; it is saved straight away.
 *  - Nothing from the books is ever logged: events name what happened, never amounts,
 *    account names, codes or tokens.
 *  - Only outbound HTTPS to Intuit (Node's built-in fetch). No dependencies.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const URLS = {
  auth: 'https://appcenter.intuit.com/connect/oauth2',
  token: 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer',
  revoke: 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke',
  api: 'https://quickbooks.api.intuit.com',
  sandbox: 'https://sandbox-quickbooks.api.intuit.com',
};
const SCOPE = 'com.intuit.quickbooks.accounting';
const STATE_MS = 10 * 60 * 1000; // a sign-in must finish within 10 minutes
const CACHE_MS = 60 * 60 * 1000; // the books change slowly: an hour
const TIMEOUT_MS = 20 * 1000;
const on = (v) => /^(1|on|true|yes)$/i.test(String(v || '').trim());

class QboError extends Error {
  constructor(code, status) { super(`QuickBooks: ${code}`); this.code = code; this.status = status; }
}

/**
 * @param {object} o
 * @param {(k: string) => string|undefined} o.getSetting  settings (module.env wins)
 * @param {string|null} o.file   where the connection is kept ($TDC_CONFIG/quickbooks.json)
 * @param {Function} [o.fetchImpl]  fetch (tests pass a fake)
 * @param {object} [o.urls]  Intuit addresses (tests point them at nothing real)
 */
function createQbo({ getSetting, file, fetchImpl = globalThis.fetch, now = Date.now, log = () => {}, urls = {} }) {
  const U = { ...URLS, ...urls };
  const states = new Map(); // state → { user, redirectUri, at }
  const cache = new Map();
  let access = null; // { token, until }
  let refreshing = null;
  let saved = read();

  function read() {
    if (!file) return null;
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      return j && j.refreshToken && /^\d+$/.test(String(j.realmId)) ? j : null;
    } catch { return null; }
  }
  function write(j) {
    saved = j;
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(j, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  function forget() {
    saved = null; access = null; cache.clear();
    if (file) { try { fs.unlinkSync(file); } catch { /* already gone */ } }
  }
  const event = (name, extra = {}) => log(JSON.stringify({ time: new Date(now()).toISOString(), event: name, ...extra }));

  const keys = () => ({ id: String(getSetting('QBO_CLIENT_ID') || '').trim(), secret: String(getSetting('QBO_CLIENT_SECRET') || '').trim() });
  const configured = () => { const k = keys(); return !!(k.id && k.secret); };
  const sandbox = () => on(getSetting('QBO_SANDBOX'));
  const apiBase = () => (sandbox() ? U.sandbox : U.api);

  function status() {
    return {
      configured: configured(),
      connected: !!saved,
      needsReconnect: !!(saved && saved.needsReconnect),
      company: saved ? saved.company || null : null,
      connectedAt: saved ? saved.connectedAt || null : null,
      sandbox: sandbox(),
    };
  }

  async function call(url, opts) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    if (t.unref) t.unref();
    try {
      const r = await fetchImpl(url, { ...opts, signal: ctl.signal });
      const text = await r.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* not JSON */ }
      return { status: r.status, body };
    } catch { throw new QboError('unreachable'); } finally { clearTimeout(t); }
  }
  function tokenCall(params) {
    const k = keys();
    return call(U.token, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(params).toString(),
    });
  }
  const until = (secs, fallback) => now() + (Number(secs) > 0 ? Number(secs) : fallback) * 1000;

  /** Start a sign-in: the address to send the owner to. */
  function start({ user, redirectUri }) {
    if (!configured()) return { ok: false, why: 'qbo_keys' };
    for (const [k, v] of states) if (now() - v.at > STATE_MS) states.delete(k);
    const state = crypto.randomBytes(24).toString('base64url');
    states.set(state, { user, redirectUri, at: now() });
    const q = new URLSearchParams({ client_id: keys().id, response_type: 'code', scope: SCOPE, redirect_uri: redirectUri, state });
    return { ok: true, url: `${U.auth}?${q}` };
  }

  /** QuickBooks sent the owner back: swap the code for tokens and keep the connection. */
  async function finish({ user, code, state, realmId, error }) {
    const s = state ? states.get(state) : null;
    if (state) states.delete(state);
    if (!s || now() - s.at > STATE_MS || s.user !== user) return { ok: false, why: 'state' };
    if (error) return { ok: false, why: error === 'access_denied' ? 'denied' : 'error' };
    if (!code || !/^\d{1,30}$/.test(String(realmId || ''))) return { ok: false, why: 'error' };
    let r;
    try { r = await tokenCall({ grant_type: 'authorization_code', code: String(code), redirect_uri: s.redirectUri }); } catch { return { ok: false, why: 'unreachable' }; }
    if (r.status !== 200 || !r.body || !r.body.refresh_token || !r.body.access_token) {
      event('qbo_connect_failed', { status: r.status });
      return { ok: false, why: 'error' };
    }
    access = { token: r.body.access_token, until: until(r.body.expires_in, 3600) - 60000 };
    write({
      realmId: String(realmId), refreshToken: r.body.refresh_token,
      refreshExpiresAt: new Date(until(r.body.x_refresh_token_expires_in, 100 * 86400)).toISOString(),
      connectedAt: new Date(now()).toISOString(), connectedBy: user, company: null,
    });
    cache.clear();
    try { // the company name, so the owner can see the right books are connected
      const ci = await api(`/v3/company/${saved.realmId}/companyinfo/${saved.realmId}?minorversion=75`);
      const name = ci && ci.CompanyInfo && ci.CompanyInfo.CompanyName;
      if (name) write({ ...saved, company: String(name).slice(0, 120) });
    } catch { /* shown without a name */ }
    event('qbo_connected', { user });
    return { ok: true };
  }

  /** Disconnect: tell QuickBooks (best effort), then forget the tokens. */
  async function disconnect({ user }) {
    if (saved && configured()) {
      const k = keys();
      try {
        await call(U.revoke, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString('base64')}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ token: saved.refreshToken }) });
      } catch { /* forgotten here anyway */ }
    }
    forget();
    event('qbo_disconnected', { user });
  }

  async function token() {
    if (access && access.until > now()) return access.token;
    if (!refreshing) {
      refreshing = (async () => {
        const r = await tokenCall({ grant_type: 'refresh_token', refresh_token: saved.refreshToken });
        if (r.status === 400 && r.body && r.body.error === 'invalid_grant') {
          write({ ...saved, needsReconnect: true });
          throw new QboError('reconnect', r.status);
        }
        if (r.status !== 200 || !r.body || !r.body.access_token) throw new QboError(r.status === 401 ? 'keys' : 'down', r.status);
        access = { token: r.body.access_token, until: until(r.body.expires_in, 3600) - 60000 };
        if (r.body.refresh_token && r.body.refresh_token !== saved.refreshToken) {
          write({ ...saved, refreshToken: r.body.refresh_token, refreshExpiresAt: new Date(until(r.body.x_refresh_token_expires_in, 100 * 86400)).toISOString() });
        }
        return access.token;
      })().finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  async function api(p, retry = true) {
    const tok = await token();
    const r = await call(`${apiBase()}${p}`, { headers: { Authorization: `Bearer ${tok}`, Accept: 'application/json' } });
    if (r.status === 401 && retry) { access = null; return api(p, false); }
    if (r.status !== 200 || !r.body) throw new QboError(r.status === 401 || r.status === 403 ? 'reconnect' : 'down', r.status);
    return r.body;
  }

  /**
   * The Profit and Loss by month, from → to (whole months). Answers
   * { ok, months, accounts, income, netIncome } or { ok: false, why }.
   */
  async function profitAndLoss(from, to) {
    if (!configured()) return { ok: false, why: 'qbo_keys' };
    if (!saved) return { ok: false, why: 'qbo_connect' };
    if (saved.needsReconnect) return { ok: false, why: 'qbo_reconnect' };
    const key = `${saved.realmId}|${from}|${to}|${sandbox()}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_MS) return hit.v;
    try {
      const q = new URLSearchParams({ start_date: from, end_date: to, summarize_column_by: 'Month', minorversion: '75' });
      const body = await api(`/v3/company/${saved.realmId}/reports/ProfitAndLoss?${q}`);
      const v = { ok: true, ...parseProfitAndLoss(body) };
      cache.set(key, { at: now(), v });
      return v;
    } catch (e) {
      const why = e && e.code === 'reconnect' ? 'qbo_reconnect' : e && e.code === 'keys' ? 'qbo_keys_wrong' : 'qbo_down';
      if (why === 'qbo_reconnect' && saved && !saved.needsReconnect) write({ ...saved, needsReconnect: true });
      event('qbo_failed', { reason: why, ...(e && e.status ? { status: e.status } : {}) });
      if (hit && why === 'qbo_down') return hit.v; // QuickBooks briefly down: an older answer beats none
      return { ok: false, why };
    }
  }

  return { status, start, finish, disconnect, profitAndLoss, clear: () => cache.clear() };
}

// ------------------------------------------------------------------ the report

const num = (v) => { const n = parseFloat(String(v === undefined || v === null ? '' : v).replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const meta = (col, name) => { const m = (col.MetaData || []).find((x) => x.Name === name); return m ? m.Value : null; };

/** An account's key for the owner's sorting: QuickBooks' id, or a short hash of its name. */
function accountKey(id, name) {
  if (/^\d{1,20}$/.test(String(id || ''))) return String(id);
  return `h${crypto.createHash('sha256').update(String(name)).digest('hex').slice(0, 12)}`;
}

/**
 * Flatten QuickBooks' Profit and Loss (summarized by month) into
 * { months: [{from,to,label}], accounts: [{key,name,group,values}], income: [], netIncome: [] }.
 * Only "Data" rows are accounts: a parent account's own amount is a Data row in its section,
 * so nothing is counted twice. Groups: Income, COGS, Expenses, OtherIncome, OtherExpenses.
 */
function parseProfitAndLoss(body) {
  const cols = (body && body.Columns && body.Columns.Column) || [];
  const idx = [];
  const months = [];
  cols.forEach((c, i) => {
    const from = meta(c, 'StartDate'); const to = meta(c, 'EndDate');
    if (i > 0 && from && to && c.ColType !== 'Account' && !/^total$/i.test(c.ColTitle || '')) { idx.push(i); months.push({ from, to, label: c.ColTitle || from.slice(0, 7) }); }
  });
  const accounts = [];
  const totals = {};
  const vals = (cd) => idx.map((i) => num(cd[i] && cd[i].value));
  function walk(rows, group) {
    for (const row of rows || []) {
      const g = row.group || group;
      if (row.ColData) {
        const first = row.ColData[0] || {};
        const name = String(first.value || '').trim();
        if (name) accounts.push({ key: accountKey(first.id, name), name, group: g || 'Other', values: vals(row.ColData) });
      }
      if (row.Rows) walk(row.Rows.Row, g);
      if (row.group && row.Summary && row.Summary.ColData && !(row.group in totals)) totals[row.group] = vals(row.Summary.ColData);
    }
  }
  walk(body && body.Rows && body.Rows.Row, null);
  const zero = months.map(() => 0);
  return { months, accounts, income: totals.Income || zero, netIncome: totals.NetIncome || zero };
}

module.exports = { createQbo, parseProfitAndLoss, accountKey, URLS, SCOPE };
