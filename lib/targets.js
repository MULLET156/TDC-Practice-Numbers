'use strict';
/**
 * Owner settings kept by Practice Numbers itself (Ryan, 2026-12-02): an hourly staff
 * cost per job title (no one's pay) and the "typical" targets shown faintly on the
 * pages. Stored as JSON in the module's own folder ($TDC_CONFIG/targets.json), never in
 * Open Dental, never logged. Owner role only (lib/app.js).
 */
const fs = require('node:fs');
const path = require('node:path');

const TITLES = [
  { id: 'front', name: 'Front desk' },
  { id: 'assistant', name: 'Assistant' },
  { id: 'hygienist', name: 'Hygienist' },
  { id: 'other', name: 'Other' },
];
// Common industry rules of thumb, shown as "typical" (Ryan chose to show them, 2026-12-02).
const DEFAULT_TARGETS = { hygShareLow: 0.30, hygShareHigh: 0.35, collectionRate: 0.98, staffCostLow: 0.25, staffCostHigh: 0.30, hygWageMult: 3, arOver90Max: 20000, arOver90Share: 0.15, overheadLow: 0.55, overheadHigh: 0.65 };
const FIELDS = {
  hygShareLow: { label: 'Hygiene share of production, low', pct: true },
  hygShareHigh: { label: 'Hygiene share of production, high', pct: true },
  collectionRate: { label: 'Collection rate goal (collections ÷ net production)', pct: true },
  arOver90Max: { label: 'A/R over 90 days goal, at most', money: true },
  arOver90Share: { label: 'A/R over 90 days, typical share of A/R', pct: true },
  staffCostLow: { label: 'Staff cost as % of collections, low', pct: true },
  staffCostHigh: { label: 'Staff cost as % of collections, high', pct: true },
  hygWageMult: { label: 'Hygienist production ÷ hygienist cost', mult: true },
  overheadLow: { label: 'Overhead as % of collections, low', pct: true },
  overheadHigh: { label: 'Overhead as % of collections, high', pct: true },
};
// QuickBooks expense groups (lib/overhead.js); kept here so saving needs no QuickBooks call.
const ACCOUNT_GROUPS = ['staff', 'supplies', 'lab', 'facility', 'marketing', 'other', 'skip'];

function blank() { return { rates: Object.fromEntries(TITLES.map((t) => [t.id, null])), targets: { ...DEFAULT_TARGETS }, employees: {}, accounts: {} }; }

function createTargets(file) {
  let cur = blank();
  function load() {
    cur = blank();
    if (!file) return cur;
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const t of TITLES) { const v = Number(j.rates && j.rates[t.id]); cur.rates[t.id] = j.rates && j.rates[t.id] !== null && Number.isFinite(v) ? v : null; }
      for (const k of Object.keys(DEFAULT_TARGETS)) { const v = Number(j.targets && j.targets[k]); if (j.targets && j.targets[k] !== undefined && Number.isFinite(v)) cur.targets[k] = v; }
      if (j.employees && typeof j.employees === 'object') {
        for (const [k, v] of Object.entries(j.employees)) if (/^\d+$/.test(k) && TITLES.some((t) => t.id === v)) cur.employees[k] = v;
      }
      if (j.accounts && typeof j.accounts === 'object') {
        for (const [k, v] of Object.entries(j.accounts)) if (/^[a-z0-9]{1,24}$/i.test(k) && ACCOUNT_GROUPS.includes(v)) cur.accounts[k] = v;
      }
    } catch { /* no file yet, or unreadable: defaults */ }
    return cur;
  }
  /** Apply a submitted form ({ name: value }). Returns { ok, errors }. */
  function save(form) {
    const next = JSON.parse(JSON.stringify(cur));
    const errors = [];
    const num = (raw) => (String(raw || '').trim() === '' ? null : Number(String(raw).replace(/[$,%\s]/g, '')));
    for (const t of TITLES) {
      const v = num(form[`rate_${t.id}`]);
      if (v !== null && !(Number.isFinite(v) && v >= 0 && v <= 500)) errors.push(`${t.name}: an hourly cost between $0 and $500, or blank.`);
      else next.rates[t.id] = v;
    }
    for (const [k, f] of Object.entries(FIELDS)) {
      const v = num(form[`target_${k}`]);
      if (v === null) { next.targets[k] = DEFAULT_TARGETS[k]; continue; }
      if (f.pct && !(Number.isFinite(v) && v >= 0 && v <= 100)) errors.push(`${f.label}: a percent from 0 to 100.`);
      else if (f.mult && !(Number.isFinite(v) && v > 0 && v <= 20)) errors.push(`${f.label}: a number from 0 to 20.`);
      else if (f.money && !(Number.isFinite(v) && v >= 0 && v <= 10000000)) errors.push(`${f.label}: a dollar amount.`);
      else next.targets[k] = f.pct ? v / 100 : v;
    }
    for (const [k, v] of Object.entries(form)) {
      const m = /^emp_(\d+)$/.exec(k);
      if (!m) continue;
      if (TITLES.some((t) => t.id === v)) next.employees[m[1]] = v; else delete next.employees[m[1]];
    }
    // QuickBooks accounts: "acct_<key>" = a group; "guess" (or blank) goes back to the guess.
    for (const [k, v] of Object.entries(form)) {
      const m = /^acct_([a-z0-9]{1,24})$/i.exec(k);
      if (!m) continue;
      if (ACCOUNT_GROUPS.includes(v)) next.accounts[m[1]] = v; else delete next.accounts[m[1]];
    }
    if (next.targets.overheadLow > next.targets.overheadHigh) errors.push('Overhead: the low end must be below the high end.');
    if (errors.length) return { ok: false, errors };
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(tmp, file);
    }
    cur = next;
    return { ok: true, errors: [] };
  }
  load();
  return { get: () => cur, load, save };
}

module.exports = { createTargets, TITLES, FIELDS, DEFAULT_TARGETS, ACCOUNT_GROUPS };
