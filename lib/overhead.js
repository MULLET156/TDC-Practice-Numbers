'use strict';
/**
 * Overhead and profit from QuickBooks (Ryan, 2026-12-11). Owner only.
 *
 * Overhead is every cost of running the practice except the doctor's own pay, as a share
 * of collections (Open Dental, same months). Each expense account in QuickBooks goes in one
 * group; the owner can change any of them on Targets and staff costs. Until then a guess
 * from the account name is used, marked "guessed".
 *
 * Typical shares of collections (sources in README "Overhead"):
 *  - Total overhead about 60% (Dental Economics, dental CPA); 60–65% average (ADA); 55–65% healthy.
 *  - Staff 25–30% (the owner's staff cost targets).
 *  - Dental supplies 5–7%; lab 7–10% (milling blocks count as lab: Dental Economics);
 *    facility and equipment 7–10%; marketing 2–5%; office and other about 9%.
 */
const P = require('./periods');

const GROUPS = [
  { id: 'staff', name: 'Staff', note: 'Team pay, payroll taxes, benefits' },
  { id: 'supplies', name: 'Dental supplies', note: 'Clinical supplies and small instruments', lo: 0.05, hi: 0.07 },
  { id: 'lab', name: 'Lab and milling', note: 'Lab bills and CEREC / zirconia blocks', lo: 0.07, hi: 0.10 },
  { id: 'facility', name: 'Facility and equipment', note: 'Rent, utilities, repairs, equipment leases', lo: 0.07, hi: 0.10 },
  { id: 'marketing', name: 'Marketing', note: 'Advertising, website, referrals', lo: 0.02, hi: 0.05 },
  { id: 'other', name: 'Office and other', note: 'Software, phones, card fees, insurance, accounting', lo: null, hi: 0.09 },
  { id: 'skip', name: 'Not overhead', note: 'Doctor pay, loan payments and interest, depreciation, owner perks' },
];
const GROUP_IDS = new Set(GROUPS.map((g) => g.id));
const COST_GROUPS = new Set(['COGS', 'Expenses', 'OtherExpenses']);

/** A first guess from the account name; the owner can change it. */
function guess(name) {
  const n = String(name).toLowerCase();
  if (/office suppl|postage|software|subscription|phone|internet/.test(n)) return 'other';
  if (/officer|owner|doctor|dentist|associate|draw|distribution|depreciat|amortiz|interest|loan|principal|guaranteed payment|income tax|charit|donation|personal|meals|travel|entertain/.test(n)) return 'skip';
  if (/payroll|wage|salar|bonus|benefit|401|retire|health ins|workers.?comp|staff|employee|uniform|continuing ed/.test(n)) return 'staff';
  if (/\blab\b|labs\b|laborator|milling|blocks?\b|cerec|zirconia/.test(n)) return 'lab';
  if (/market|advertis|promot|website|seo\b|referral/.test(n)) return 'marketing';
  if (/dental suppl|clinical suppl|supplies|implant/.test(n)) return 'supplies';
  if (/rent|lease|utilit|electric|power|water|garbage|sewer|janitor|cleaning|repair|maint|building|property|equipment/.test(n)) return 'facility';
  return 'other';
}

const sum = (a) => a.reduce((s, x) => s + x, 0);

/**
 * @param {object} pl  qbo.profitAndLoss() answer (ok)
 * @param {object} map  the owner's account → group (settings.accounts)
 * @param {Array} trend  data.trend() (collections by month)
 */
function summarize(pl, map, trend) {
  const coll = new Map(trend.filter((m) => m.collections !== null).map((m) => [m.from.slice(0, 7), m.collections]));
  const accounts = pl.accounts.filter((a) => COST_GROUPS.has(a.group)).map((a) => {
    const chosen = map && GROUP_IDS.has(map[a.key]) ? map[a.key] : null;
    return { ...a, total: sum(a.values), group: chosen || guess(a.name), guessed: !chosen, qbGroup: a.group };
  });
  const months = pl.months.map((m, i) => {
    const groups = Object.fromEntries(GROUPS.map((g) => [g.id, 0]));
    for (const a of accounts) groups[a.group] += a.values[i] || 0;
    const overhead = sum(GROUPS.filter((g) => g.id !== 'skip').map((g) => groups[g.id]));
    const k = m.from.slice(0, 7);
    return { ...m, key: k, groups, overhead, collections: coll.has(k) ? coll.get(k) : null, income: pl.income[i] || 0, net: pl.netIncome[i] || 0 };
  });
  const span = (list) => {
    if (!list.length) return null;
    const t = { from: list[0].from, to: list[list.length - 1].to, months: list.length, overhead: 0, collections: 0, income: 0, net: 0, groups: Object.fromEntries(GROUPS.map((g) => [g.id, 0])), missingCollections: list.some((m) => m.collections === null) };
    for (const m of list) {
      t.overhead += m.overhead; t.income += m.income; t.net += m.net; t.collections += m.collections || 0;
      for (const g of GROUPS) t.groups[g.id] += m.groups[g.id];
    }
    t.rate = !t.missingCollections && t.collections > 0 ? t.overhead / t.collections : null;
    t.profit = t.income > 0 ? (t.income - t.overhead) / t.income : null; // before the doctor's pay
    t.label = P.shortLabel(t.from, t.to);
    return t;
  };
  const n = months.length;
  return {
    ok: true, months, accounts,
    last3: span(months.slice(Math.max(0, n - 3))),
    prev3: n >= 6 ? span(months.slice(n - 6, n - 3)) : null,
    guessed: accounts.filter((a) => a.guessed && a.total !== 0).length,
    spark: months.map((m) => (m.collections > 0 ? m.overhead / m.collections : null)),
    profitSpark: months.map((m) => (m.income > 0 ? (m.income - m.overhead) / m.income : null)),
  };
}

/** The last 12 full months of the books, summarized (owner only). */
async function load(qbo, data, settings) {
  if (!qbo) return { ok: false, why: 'qbo_keys' };
  const st = qbo.status();
  if (!st.configured) return { ok: false, why: 'qbo_keys' };
  if (!st.connected) return { ok: false, why: 'qbo_connect' };
  const months = P.trendMonths(data.today()).slice(0, 12); // 12 full months, not this one
  const [pl, trend] = await Promise.all([qbo.profitAndLoss(months[0].from, months[11].to), data.trend()]);
  if (!pl.ok) return pl;
  return summarize(pl, (settings && settings.accounts) || {}, trend);
}

module.exports = { GROUPS, GROUP_IDS, guess, summarize, load };
