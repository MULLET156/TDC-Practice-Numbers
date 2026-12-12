'use strict';
/**
 * Practice health (Ryan, 2026-12-11): the vital signs dental practice experts agree on,
 * each over the last 90 days against a healthy range, with a status and, where the data
 * is already monthly, a 12-month line. Totals only, no names.
 *
 * Healthy ranges (sources in README "Practice health"):
 *  - Collections ÷ net production: 98–99% (Dental Economics; Levin Group 99%); the owner's goal wins.
 *  - Case acceptance by dollars: average 42–45%, top practices 75% (Henry Schein One 2026); above 60% is solid.
 *  - Hygiene share of production: about a third (Dental Economics ~35%; Michigan DA 65/35).
 *  - Hygiene reappointment: 90% (ADA "Measuring Success").
 *  - Production per day: at least $3,500 per doctor and about $1,000 per hygienist (Dental Economics).
 *  - New patients at least as many as are lost (Aldrich Advisors; active patients holding or growing).
 *  - A/R over 90 days: the owner's goal, typically under 15% of A/R.
 *  - Staff cost: 25–30% of collections (owner only).
 *  - Overhead (QuickBooks, owner only): 55–65% of collections (ADA average 60–65%; Dental
 *    Economics CPA 60%); profit before the doctor's pay is what's left, 35%+.
 */
const P = require('./periods');
const W = require('./workdays');

const span = (from, to) => ({ from, to, label: P.label(from, to), short: P.shortLabel(from, to) });

/** The last 90 days, the 90 before, and the same 90 a year ago. */
function window90(today, endOffset = 0) {
  const to = P.addDays(today, -endOffset);
  const from = P.addDays(to, -89);
  return {
    key: 'health', name: 'Last 90 days',
    cur: span(from, to),
    prev: span(P.addDays(from, -90), P.addDays(from, -1)),
    lastYear: span(P.shiftYears(from, -1), P.shiftYears(to, -1)),
    prevName: 'the 90 days before',
  };
}

const STATUS = { ok: 'Healthy', warn: 'Watch', alert: 'Off', new: 'No data' };

async function gather(data, { owner = false, settings = null } = {}) {
  const t = data.today();
  const r = window90(t);
  // Treatment planned 1 to 4 months ago: newer plans haven't had time to be scheduled.
  const ra = window90(t, 30);
  const months = P.trendMonths(t);
  const [cmp, acc, rc, wd, hy, fl, ar, pm, provs, sc] = await Promise.all([
    data.compare(r), data.acceptance(ra), data.recall(r), data.perDay(r, months[0].from), data.hygiene(r),
    data.flow(), data.report('ar_aging_totals', {}),
    data.report('production_by_month', { from: months[0].from, to: t }, { limit: 2000 }),
    data.providers(),
    owner && settings ? data.staffCost(r, settings) : Promise.resolve(null),
  ]);
  return { t, r, ra, months, cmp, acc, rc, wd, hy, fl, ar, pm, provs, sc, settings };
}

function band(v, lo, hi) { // inside, near, or outside the healthy range
  if (v === null || v === undefined || Number.isNaN(v)) return 'new';
  if ((lo === null || v >= lo) && (hi === null || v <= hi)) return 'ok';
  const edge = v < (lo ?? -Infinity) ? lo : hi;
  // "Near": within 3 points for a rate (or 60% of a two-sided range's width), within 25% for dollars.
  const isRate = Math.abs(edge) <= 1.5;
  const slack = isRate ? (lo !== null && hi !== null ? Math.max((hi - lo) * 0.6, 0.03) : 0.03) : Math.abs(edge) * 0.25;
  return Math.abs(v - edge) <= slack ? 'warn' : 'alert';
}

/** Build the vital signs from gathered data and the owner's targets. */
function vitals(g, T) {
  const out = [];
  const c = g.cmp.cur || {}; const p = g.cmp.prev || {}; const l = g.cmp.ly || {};

  // 1. Collections ÷ net production (rolling 90 days)
  out.push({ id: 'collect', label: 'Collections ÷ net production', href: '/collections', fmt: 'pct',
    value: c.rate ?? null, prev: p.rate ?? null, ly: l.rate ?? null, lo: T.collectionRate, hi: null,
    range: `${(T.collectionRate * 100).toFixed(0)}%+`, source: 'goal',
    why: c.rate === null || c.rate === undefined ? (c.why && Object.values(c.why)[0]) || 'none' : null,
    note: 'Insurance pays weeks late, so 90 days gives a steadier read than one month.' });

  // 2. Case acceptance by dollars (planned 1–4 months ago)
  const a = g.acc.cur;
  out.push({ id: 'accept', label: 'Case acceptance (dollars)', href: '/production', fmt: 'pct',
    value: a && a.ok ? a.rate : null, prev: g.acc.prev && g.acc.prev.ok ? g.acc.prev.rate : null, ly: g.acc.ly && g.acc.ly.ok ? g.acc.ly.rate : null,
    lo: 0.60, hi: null, range: 'solid 60%+ · top practices 75%', source: 'industry', why: a && !a.ok ? a.why : null,
    note: `Treatment planned ${g.ra.cur.short}: done or scheduled since.` });

  // 3. Hygiene share of production, with a 12-month line from production_by_month
  const hygSet = new Set([...g.provs].filter(([, x]) => x.hygienist).map(([n]) => n));
  const share = (x) => (x && x.ok && x.office > 0 ? x.gross / x.office : null);
  let spark = null;
  if (g.pm.ok) {
    spark = g.months.map((m) => {
      const k = m.from.slice(0, 7); let all = 0; let hyg = 0;
      for (const row of g.pm.rows) if (String(row.Month).slice(0, 7) === k) { const v = Number(row.GrossProduction) || 0; all += v; if (hygSet.has(Number(row.ProvNum))) hyg += v; }
      return all > 0 ? hyg / all : null;
    });
  }
  out.push({ id: 'hygshare', label: 'Hygiene share of production', href: '/hygiene', fmt: 'pct',
    value: g.hy.ok ? share(g.hy.cur) : null, prev: g.hy.ok ? share(g.hy.prev) : null, ly: g.hy.ok ? share(g.hy.ly) : null,
    lo: T.hygShareLow, hi: T.hygShareHigh, range: `${(T.hygShareLow * 100).toFixed(0)}–${(T.hygShareHigh * 100).toFixed(0)}%`, source: 'industry', spark,
    why: g.hy.ok ? null : g.hy.why, note: 'About a third is typical; well below usually means not enough hygiene time.' });

  // 4. Hygiene reappointment
  const re = g.rc.reap || {};
  out.push({ id: 'reappoint', label: 'Hygiene reappointment', href: '/hygiene', fmt: 'pct',
    value: re.cur ? re.cur.rate : null, prev: re.prev ? re.prev.rate : null, ly: re.ly ? re.ly.rate : null,
    lo: 0.90, hi: null, range: '90%+', source: 'industry', why: g.rc.reapOk ? null : g.rc.reapWhy,
    note: 'Hygiene patients who left with their next hygiene visit booked.' });

  // 5. Production per doctor day, with a 12-month line
  let dspark = null;
  if (g.wd.ok) dspark = g.months.map((m) => { const s = W.summarize(g.wd.days, m.from, m.to < g.t ? m.to : g.t); return s.perDoctorDay; });
  out.push({ id: 'docday', label: 'Production per doctor day', href: '/per-day', fmt: 'money',
    value: g.wd.ok ? g.wd.cur.perDoctorDay : null, prev: g.wd.ok ? g.wd.prev.perDoctorDay : null, ly: g.wd.ok && g.wd.ly ? g.wd.ly.perDoctorDay : null,
    lo: 3500, hi: null, range: '$3,500+ per doctor', source: 'industry', spark: dspark, why: g.wd.ok ? null : g.wd.why,
    note: 'Gross production on days a doctor worked ÷ those days.' });

  // 6. Production per hygienist day
  out.push({ id: 'hygday', label: 'Production per hygienist day', href: '/hygiene', fmt: 'money',
    value: g.hy.ok ? g.hy.cur.perHygienistDay : null, prev: null, ly: null,
    lo: 1000, hi: null, range: 'about $1,000', source: 'industry', why: g.hy.ok ? null : g.hy.why,
    note: 'Hygienist production ÷ days each hygienist worked.' });

  // 7. Patients coming and leaving: active patients now vs a year ago, 12-month line
  const f = g.fl;
  const growth = f.ok && f.yearAgo.active > 0 ? (f.latest.active - f.yearAgo.active) / f.yearAgo.active : null;
  out.push({ id: 'active', label: 'Active patients, past year', href: '/patients', fmt: 'growth',
    value: growth, prev: null, ly: null, lo: 0, hi: null, range: 'holding or growing', source: 'industry',
    spark: f.ok ? f.rows.map((x) => x.active) : null, why: f.ok ? null : f.why,
    detail: f.ok ? { now: f.latest.active, then: f.yearAgo.active } : null,
    note: 'Seen in the last 18 months. Growing means more new and returning patients than lost.' });

  // 8. A/R over 90 days
  const t3 = g.ar.ok && g.ar.rows[0] ? Number(g.ar.rows[0].BalOver90) || 0 : null;
  out.push({ id: 'ar90', label: 'A/R over 90 days', href: '/ar', fmt: 'money', lowerIsBetter: true,
    value: t3, prev: null, ly: null, lo: null, hi: T.arOver90Max, range: `at most $${Math.round(T.arOver90Max).toLocaleString('en-US')}`, source: 'goal',
    why: g.ar.ok ? null : g.ar.why, note: 'As of today.' });

  // 9. Staff cost (owner only)
  if (g.sc && g.sc.cur && g.sc.cur.ok && Object.keys(g.sc.cur.titles).length) {
    const sh = (x, k) => (x && x.ok && g.cmp[k] && g.cmp[k].collections > 0 ? x.cost / g.cmp[k].collections : null);
    out.push({ id: 'staff', label: 'Staff cost ÷ collections', href: '/', fmt: 'pct', lowerIsBetter: true, owner: true,
      value: sh(g.sc.cur, 'cur'), prev: sh(g.sc.prev, 'prev'), ly: g.sc.ly ? sh(g.sc.ly, 'ly') : null,
      lo: null, hi: T.staffCostHigh, range: `${(T.staffCostLow * 100).toFixed(0)}–${(T.staffCostHigh * 100).toFixed(0)}%`, source: 'industry',
      note: 'Owner only. Hours × your hourly cost per job title.' });
  }

  // 10–11. Overhead and profit from QuickBooks (owner only; last 3 full months).
  const oh = g.oh;
  if (oh && (oh.ok || ['qbo_down', 'qbo_reconnect', 'qbo_keys_wrong'].includes(oh.why))) {
    const a = oh.ok ? oh.last3 : null; const b = oh.ok ? oh.prev3 : null;
    const lo = T.overheadLow ?? 0.55; const hi = T.overheadHigh ?? 0.65;
    const p2 = (x) => (x * 100).toFixed(0);
    out.push({ id: 'overhead', label: 'Overhead ÷ collections', href: '/#overhead', fmt: 'pct', lowerIsBetter: true, owner: true, prevName: '3 months before',
      value: a ? a.rate : null, prev: b ? b.rate : null, ly: null, lo: null, hi, range: `${p2(lo)}–${p2(hi)}%`, source: 'industry',
      spark: oh.ok ? oh.spark : null, why: oh.ok ? (a && a.rate === null ? 'none' : null) : oh.why,
      note: a ? `QuickBooks, ${a.label}, ÷ Open Dental collections. Everything but the doctor's pay.` : 'From QuickBooks.' });
    out.push({ id: 'profit', label: 'Profit before doctor pay', href: '/#overhead', fmt: 'pct', owner: true, prevName: '3 months before',
      value: a ? a.profit : null, prev: b ? b.profit : null, ly: null, lo: 1 - hi, hi: null, range: `${p2(1 - hi)}%+`, source: 'industry',
      spark: oh.ok ? oh.profitSpark : null, why: oh.ok ? (a && a.profit === null ? 'none' : null) : oh.why,
      note: 'Income in QuickBooks less overhead, as a share of income: what is left for the doctor.' });
  }

  for (const v of out) {
    v.status = v.why && (v.value === null || v.value === undefined) ? 'new' : band(v.value, v.lo, v.hi);
    v.word = STATUS[v.status];
  }
  return out;
}

const fmtV = (v, kind) => {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (kind === 'pct') return `${(v * 100).toFixed(1)}%`;
  if (kind === 'growth') return `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`;
  return `$${Math.round(v).toLocaleString('en-US')}`;
};

/** Up to three plain sentences on what moved most against the 90 days before. */
function changes(list) {
  const moves = [];
  for (const v of list) {
    if (v.value === null || v.value === undefined || v.prev === null || v.prev === undefined) continue;
    const scale = v.fmt === 'money' ? Math.max(Math.abs(v.prev), 1) : 0.05; // money relative; percents per 5 points
    const size = v.fmt === 'money' ? Math.abs(v.value - v.prev) / scale : Math.abs(v.value - v.prev) / scale;
    if (size < (v.fmt === 'money' ? 0.08 : 0.4)) continue; // ignore small wobbles (8%, or 2 points)
    const up = v.value > v.prev;
    const good = v.lowerIsBetter ? !up : up;
    moves.push({ size, text: `${v.label} ${up ? 'rose' : 'fell'} from ${fmtV(v.prev, v.fmt)} to ${fmtV(v.value, v.fmt)}`, good, id: v.id });
  }
  moves.sort((a, b) => b.size - a.size);
  return moves.slice(0, 3);
}

module.exports = { window90, gather, vitals, changes, band, fmtV, STATUS };
