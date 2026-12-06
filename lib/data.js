'use strict';

/** Patient name for lists, DESIGN.md §5 "Names of people": "J. Smith" (preferred name's initial when there is one). */
function shortName(r) {
  const last = String(r.LName || '').trim();
  const first = String(r.Preferred || '').trim() || String(r.FName || '').trim();
  const ini = first ? `${first[0].toUpperCase()}.` : '';
  return [ini, last].filter(Boolean).join(' ');
}
// Everything this module asks Open Dental, always through the gateway with
// this module's own key (CONTRACT §7), using the shared core/ code.
//
// - Totals are cached in memory only, for a few minutes (CONTRACT §1).
//   Nothing from Open Dental is ever written to disk.
// - Patient lists (A/R by family, claims) are never cached at all.
// - A report that fails doesn't break the page: its section says
//   "Not available yet" (the gateway doesn't have it) or "Not responding".

const { runReport } = require('../vendor/opendental-core/reports');
const P = require('./periods');
const W = require('./workdays');

const CACHE_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 400;
const CONCURRENCY = 6;

/** CDT codes behind the hygiene numbers (adult and child prophy, D4346 and perio maintenance = one visit each). */
const HYG = {
  visits: ['D1110', 'D1120', 'D4346', 'D4910'],
  perioVisits: ['D4346', 'D4910'],
  srp: ['D4341', 'D4342'],
  fluoride: ['D1206', 'D1208'],
  exams: ['D0120', 'D0150', 'D0180'],
  bitewings: ['D0272', 'D0273', 'D0274'],
  sealants: ['D1351'],
};
HYG.all = [...new Set(Object.values(HYG).flat())];

/** Why a report failed, in one word the pages understand. */
function reason(err) {
  const status = err && err.status;
  const code = err && err.code;
  if (status === 501 || code === 'not_implemented') return 'not_ready';
  if (status === 404 || code === 'not_found') return 'not_ready'; // an older gateway without this report
  // The gateway checks the key's report list before the report itself, so a report that
  // gateway doesn't have yet comes back as "may not run report" (403): not ready, not refused.
  if (status === 403 && /may not run report/i.test(String((err && err.message) || ''))) return 'not_ready';
  if (status === 429 || code === 'rate_limited') return 'busy';
  if (status === 403) return 'not_allowed';
  if (status === 401) return 'bad_key';
  if (code === 'config') return 'config';
  return 'down';
}

function createData({ client, now = () => Date.now(), tz: tzDefault = 'America/Los_Angeles', countCodes = [] } = {}) {
  // The office time zone: from the Dashboard's X-TDC-Office header when it sends one (CONTRACT §3).
  let tz = tzDefault;
  const cache = new Map();
  let active = 0; const queue = [];

  function limit(fn) {
    return new Promise((resolve, reject) => {
      const run = () => {
        active++;
        Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; if (queue.length) queue.shift()(); });
      };
      if (active < CONCURRENCY) run(); else queue.push(run);
    });
  }

  // Fresh for CACHE_MS. After that, the last good answer of the same office day is
  // still served at once while a new one is fetched in the background (issue #24:
  // a cold cache took 93 s on the live gateway). A new day starts empty.
  function cached(key, fn) {
    const hit = cache.get(key);
    const t = now();
    const day = today();
    if (hit && hit.day === day && (t - hit.t < CACHE_MS || hit.good)) {
      if (t - hit.t >= CACHE_MS && hit.good && !hit.refreshing) {
        hit.refreshing = true;
        fn().then((v) => { cache.set(key, { t: now(), day, p: Promise.resolve(v), good: true }); },
          () => { hit.refreshing = false; hit.t = now() - CACHE_MS + 30000; }); // keep the old answer; try again in 30 s
      }
      return hit.p;
    }
    const entry = { t, day, good: false };
    entry.p = fn().then((v) => { entry.good = true; return v; }, (e) => { if (cache.get(key) === entry) cache.delete(key); throw e; });
    cache.set(key, entry);
    if (cache.size > MAX_ENTRIES) {
      for (const [k, v] of cache) { if (cache.size <= MAX_ENTRIES) break; if (v.day !== day || k !== key) cache.delete(k); }
    }
    return entry.p;
  }

  /** Run a totals report: { ok: true, rows } or { ok: false, why }. Never throws. */
  async function report(name, params = {}, opts = {}) {
    const run = () => limit(() => runReport(client, name, params, opts));
    try {
      const res = opts.noCache ? await run() : await cached(`${name}|${JSON.stringify(params)}|${opts.limit || ''}`, run);
      return { ok: true, rows: res.rows || [], truncated: !!res.truncated };
    } catch (err) {
      return { ok: false, why: reason(err) };
    }
  }

  const today = () => P.todayIn(tz, new Date(now()));

  /** Provider names by ProvNum (not patient data). */
  async function providers() {
    try {
      const rows = await cached('providers', () => limit(() => client.request('GET', '/providers')));
      const map = new Map();
      for (const p of Array.isArray(rows) ? rows : []) {
        const name = [p.FName, p.LName].filter(Boolean).join(' ').trim();
        map.set(Number(p.ProvNum), { abbr: p.Abbr || `#${p.ProvNum}`, name: name || p.Abbr || `Provider ${p.ProvNum}`, hidden: !!Number(p.IsHidden), hygienist: p.IsSecondary === true || String(p.IsSecondary).toLowerCase() === 'true' || Number(p.IsSecondary) === 1 });
      }
      return map;
    } catch { return new Map(); }
  }

  const sum = (res, col) => (res && res.ok ? res.rows.reduce((s, r) => s + (Number(r[col]) || 0), 0) : null);
  const r2 = (n) => (n === null ? null : Math.round(n * 100) / 100);

  /**
   * The money totals for one period. Each value is a number, or null when its
   * report isn't available (the page shows "Not available yet").
   */
  async function totals(from, to) {
    const p = { from, to };
    const [prod, adj, wo, pat, ins, np] = await Promise.all([
      report('production_by_provider', p),
      report('adjustments_by_provider', p),
      report('writeoffs_by_provider', p),
      report('patient_payments_by_provider', p),
      report('insurance_payments_by_provider', p),
      report('new_patients', p),
    ]);
    const gross = r2(sum(prod, 'GrossProduction'));
    const adjustments = r2(sum(adj, 'Adjustments'));
    const writeoffs = r2(sum(wo, 'WriteOffs'));
    const patient = r2(sum(pat, 'PatientPayments'));
    const insurance = r2(sum(ins, 'InsurancePayments'));
    const net = gross !== null && adjustments !== null && writeoffs !== null ? r2(gross + adjustments - writeoffs) : null;
    const deductions = adjustments !== null && writeoffs !== null ? r2(writeoffs - adjustments) : null;
    const collections = patient !== null && insurance !== null ? r2(patient + insurance) : null;
    const rate = collections !== null && net !== null && net > 0 ? collections / net : null; // no rate on zero or negative net (issue #18)
    const newPatients = np.ok ? Number((np.rows[0] || {}).NewPatients) || 0 : null;
    const procCount = prod.ok ? prod.rows.reduce((s, r) => s + (Number(r.ProcCount) || 0), 0) : null;
    const why = {};
    for (const [k, res] of Object.entries({ production_by_provider: prod, adjustments_by_provider: adj, writeoffs_by_provider: wo, patient_payments_by_provider: pat, insurance_payments_by_provider: ins, new_patients: np })) {
      if (!res.ok) why[k] = res.why;
    }
    return { gross, adjustments, writeoffs, deductions, net, patient, insurance, collections, rate, newPatients, procCount, why, raw: { prod, adj, wo, pat, ins } };
  }

  /** Totals for the range, the previous period and last year, together. */
  async function compare(range) {
    const [cur, prev, ly] = await Promise.all([
      totals(range.cur.from, range.cur.to),
      totals(range.prev.from, range.prev.to),
      range.lastYear ? totals(range.lastYear.from, range.lastYear.to) : Promise.resolve(null),
    ]);
    return { cur, prev, ly };
  }

  /** Scheduled production from tomorrow to the end of this month. */
  async function scheduledRestOfMonth() {
    const t = today();
    const end = P.monthEnd(t);
    if (t >= end) return { ok: true, amount: 0, appointments: 0, doctorDays: 0, hygieneDays: 0, from: null, to: end };
    const from = P.addDays(t, 1);
    const res = await report('scheduled_production', { from, to: end });
    if (!res.ok) return { ok: false, why: res.why, from, to: end };
    // Days ahead with a doctor on the schedule, and hygiene-only days (for the per-day forecast).
    const provs = await providers();
    const dates = new Map();
    for (const r of res.rows) {
      const d = String(r.AptDate).slice(0, 10);
      const p = provs.get(Number(r.ProvNum));
      const isDoc = p ? !p.hygienist : true;
      if (!(Number(r.ScheduledProduction) > 0)) continue;
      dates.set(d, isDoc || dates.get(d) === 'doctor' ? 'doctor' : 'hygiene');
    }
    const kinds = [...dates.values()];
    return { ok: true, amount: r2(sum(res, 'ScheduledProduction')), appointments: sum(res, 'Appointments'), doctorDays: kinds.filter((k) => k === 'doctor').length, hygieneDays: kinds.filter((k) => k === 'hygiene').length, from, to: end };
  }

  /**
   * Every day with production between from and to, sorted into doctor days and
   * hygiene-only days (lib/workdays.js): one production_by_day call for the office
   * and one per doctor (providers not marked as hygienists, hidden ones included,
   * so past years count right).
   */
  async function dayStats(from, to) {
    const provs = await providers();
    if (!provs.size) return { ok: false, why: 'down' };
    const doctors = [...provs].filter(([, p]) => !p.hygienist).map(([n]) => n);
    const [all, ...docs] = await Promise.all([
      report('production_by_day', { from, to }, { limit: 1000 }),
      ...doctors.map((n) => report('production_by_day', { from, to, provider: n }, { limit: 1000 })),
    ]);
    if (!all.ok) return { ok: false, why: all.why };
    const bad = docs.find((d) => !d.ok);
    if (bad) return { ok: false, why: bad.why };
    return { ok: true, doctors: doctors.length, days: W.classify(all.rows, docs.flatMap((d) => d.rows)) };
  }

  /**
   * 13 months of gross production and collections, oldest first: one
   * production_by_day call and one collections_by_month call.
   */
  async function trend() {
    const months = P.trendMonths(today());
    const first = months[0].from; const last = months[months.length - 1].to;
    const [byDay, coll] = await Promise.all([
      report('production_by_day', { from: first, to: last }, { limit: 1000 }),
      report('collections_by_month', { from: first, to: last }),
    ]);
    const cm = new Map(coll.ok ? coll.rows.map((r) => [String(r.Month).slice(0, 7), r]) : []);
    return months.map((m) => {
      const production = byDay.ok ? r2(byDay.rows.filter((r) => String(r.ProcDate).slice(0, 10) >= m.from && String(r.ProcDate).slice(0, 10) <= m.to).reduce((s, r) => s + (Number(r.GrossProduction) || 0), 0)) : null;
      const c = cm.get(m.from.slice(0, 7));
      const collections = coll.ok ? r2(c ? Number(c.TotalCollections) || 0 : 0) : null;
      return { ...m, production, collections, patient: coll.ok && c ? Number(c.PatientPayments) || 0 : null, insurance: coll.ok && c ? Number(c.InsurancePayments) || 0 : null, why: byDay.ok ? null : byDay.why, collWhy: coll.ok ? null : coll.why };
    });
  }

  /** Production per provider (gross, adjustments, write-offs, net) for a period. */
  async function byProvider(t) {
    const provs = await providers();
    const rows = new Map();
    const get = (n) => { if (!rows.has(n)) rows.set(n, { provNum: n, gross: 0, adjustments: 0, writeoffs: 0, procs: 0, patient: 0, insurance: 0 }); return rows.get(n); };
    const add = (res, col, key) => { if (res.ok) for (const r of res.rows) get(Number(r.ProvNum))[key] += Number(r[col]) || 0; };
    add(t.raw.prod, 'GrossProduction', 'gross'); add(t.raw.prod, 'ProcCount', 'procs');
    add(t.raw.adj, 'Adjustments', 'adjustments'); add(t.raw.wo, 'WriteOffs', 'writeoffs');
    add(t.raw.pat, 'PatientPayments', 'patient'); add(t.raw.ins, 'InsurancePayments', 'insurance');
    return [...rows.values()].map((r) => {
      const p = provs.get(r.provNum) || { abbr: r.provNum ? `#${r.provNum}` : 'None', name: r.provNum ? `Provider ${r.provNum}` : 'No provider' };
      return { ...r, abbr: p.abbr, name: p.name, net: r2(r.gross + r.adjustments - r.writeoffs), collections: r2(r.patient + r.insurance) };
    }).sort((a, b) => b.gross - a.gross || b.collections - a.collections);
  }

  /** Gross production per bucket (day, week or month) for a period. */
  async function byDay(from, to) {
    const res = await report('production_by_day', { from, to }, { limit: 1000 });
    if (!res.ok) return { ok: false, why: res.why };
    const bk = P.buckets(from, to);
    for (const b of bk) { b.amount = 0; b.procs = 0; }
    for (const r of res.rows) {
      const d = String(r.ProcDate).slice(0, 10);
      const b = bk.find((x) => d >= x.from && d <= x.to);
      if (b) { b.amount += Number(r.GrossProduction) || 0; b.procs += Number(r.ProcCount) || 0; }
    }
    for (const b of bk) b.amount = r2(b.amount);
    return { ok: true, buckets: bk };
  }

  async function byCode(from, to) {
    const res = await report('production_by_code', { from, to, limit: 25 });
    if (!res.ok) return { ok: false, why: res.why };
    return { ok: true, rows: res.rows.map((r) => ({ code: r.ProcCode, descript: r.Descript, qty: Number(r.Qty) || 0, amount: Number(r.Production) || 0 })) };
  }

  /** How many of the counted codes (setting COUNT_CODES) were completed, this period and the previous. */
  async function counts(range) {
    if (!countCodes.length) return { ok: true, rows: [] };
    const codes = countCodes.join(',');
    const [cur, prev] = await Promise.all([
      report('procedure_counts', { from: range.cur.from, to: range.cur.to, codes }),
      report('procedure_counts', { from: range.prev.from, to: range.prev.to, codes }),
    ]);
    if (!cur.ok) return { ok: false, why: cur.why };
    const tally = (res) => { const m = new Map(); if (res.ok) for (const r of res.rows) m.set(r.ProcCode, (m.get(r.ProcCode) || 0) + (Number(r.Qty) || 0)); return m; };
    const c = tally(cur); const p = tally(prev);
    const names = new Map(cur.rows.map((r) => [r.ProcCode, r.Descript]));
    return { ok: true, prevOk: prev.ok, rows: countCodes.map((code) => ({ code, descript: names.get(code) || '', qty: c.get(code) || 0, prev: prev.ok ? p.get(code) || 0 : null })) };
  }

  /**
   * Hygiene (Ryan, 2026-12-02): what the hygienists (Open Dental IsSecondary) produce,
   * per visit and per day worked, and how often the usual add-ons are done.
   * A visit is estimated from the recall codes (one per visit); counts are office-wide
   * because procedure_counts has no provider.
   */
  async function hygiene(range) {
    const provs = await providers();
    const hyg = [...provs].filter(([, p]) => p.hygienist).map(([n]) => n);
    const codes = HYG.all.join(',');
    const one = async (from, to) => {
      const [prod, cnt] = await Promise.all([
        report('production_by_provider', { from, to }),
        report('procedure_counts', { from, to, codes }, { limit: 5000 }),
      ]);
      if (!prod.ok) return { ok: false, why: prod.why };
      let gross = 0; let office = 0;
      for (const r of prod.rows) { const g = Number(r.GrossProduction) || 0; office += g; if (hyg.includes(Number(r.ProvNum))) gross += g; }
      const q = new Map();
      if (cnt.ok) for (const r of cnt.rows) q.set(r.ProcCode, (q.get(r.ProcCode) || 0) + (Number(r.Qty) || 0));
      const n = (list) => (cnt.ok ? list.reduce((t, c) => t + (q.get(c) || 0), 0) : null);
      const visits = n(HYG.visits);
      const per = (x) => (x === null || !visits ? null : x / visits);
      return {
        ok: true, countsOk: cnt.ok, countsWhy: cnt.ok ? null : cnt.why, gross: r2(gross), office: r2(office), share: office > 0 ? gross / office : null,
        visits, perVisit: visits ? r2(gross / visits) : null,
        perioVisits: n(HYG.perioVisits), perio: per(n(HYG.perioVisits)), srpQuads: n(HYG.srp),
        fluoride: per(n(HYG.fluoride)), exams: per(n(HYG.exams)), bitewings: n(HYG.bitewings), sealants: n(HYG.sealants),
        byCode: HYG.all.map((c) => ({ code: c, qty: cnt.ok ? q.get(c) || 0 : null })),
      };
    };
    const [cur, prev, ly, ...days] = await Promise.all([
      one(range.cur.from, range.cur.to), one(range.prev.from, range.prev.to),
      range.lastYear ? one(range.lastYear.from, range.lastYear.to) : Promise.resolve(null),
      ...hyg.map((n) => report('production_by_day', { from: range.cur.from, to: range.cur.to, provider: n }, { limit: 1000 })),
    ]);
    if (!cur.ok) return { ok: false, why: cur.why };
    const people = hyg.map((n, i) => {
      const d = days[i];
      const worked = d.ok ? d.rows.filter((r) => (Number(r.GrossProduction) || 0) > 0).length : null;
      const gross = d.ok ? r2(d.rows.reduce((t, r) => t + (Number(r.GrossProduction) || 0), 0)) : null;
      const p = provs.get(n);
      return { provNum: n, abbr: p.abbr, name: p.name, hidden: p.hidden, gross, days: worked, perDay: worked ? r2(gross / worked) : null };
    }).filter((x) => !x.hidden || x.gross);
    const worked = people.reduce((t, x) => t + (x.days || 0), 0);
    cur.hygienistDays = worked; cur.perHygienistDay = worked ? r2(cur.gross / worked) : null;
    return { ok: true, cur, prev: prev && prev.ok ? prev : null, ly: ly && ly.ok ? ly : null, people, hygienists: hyg.length };
  }

  /**
   * This month's goal (Ryan, 2026-12-02): the same goal as the Daysheet, from Open Dental's
   * hourly provider goals × scheduled hours (goals_by_day). Produced so far, scheduled from
   * tomorrow, projected = both, split doctor / hygiene. Always the current month.
   */
  async function goal() {
    const t = today();
    const from = P.monthStart(t); const to = P.monthEnd(t);
    const [g, prod, provs] = await Promise.all([
      report('goals_by_day', { from, to }, { limit: 5000 }),
      report('production_by_provider', { from, to: t }),
      providers(),
    ]);
    if (!g.ok) return { ok: false, why: g.why, from, to };
    const side = () => ({ goal: 0, produced: 0, scheduled: 0 });
    const doctor = side(); const hygiene = side();
    const doctorDaysLeft = new Set();
    for (const r of g.rows) {
      const s2 = Number(r.IsHygienist) ? hygiene : doctor;
      s2.goal += Number(r.Goal) || 0;
      const d = String(r.Date).slice(0, 10);
      if (d > t) {
        s2.scheduled += Number(r.ScheduledProduction) || 0;
        if (!Number(r.IsHygienist) && (Number(r.Hours) > 0 || Number(r.ScheduledProduction) > 0)) doctorDaysLeft.add(d);
      }
    }
    if (prod.ok) {
      for (const r of prod.rows) {
        const p = provs.get(Number(r.ProvNum));
        (p && p.hygienist ? hygiene : doctor).produced += Number(r.GrossProduction) || 0;
      }
    }
    for (const s2 of [doctor, hygiene]) { for (const k of Object.keys(s2)) s2[k] = r2(s2[k]); s2.projected = r2(s2.produced + s2.scheduled); s2.pct = s2.goal > 0 ? s2.projected / s2.goal : null; }
    const total = { goal: r2(doctor.goal + hygiene.goal), produced: r2(doctor.produced + hygiene.produced), scheduled: r2(doctor.scheduled + hygiene.scheduled) };
    total.projected = r2(total.produced + total.scheduled);
    total.pct = total.goal > 0 ? total.projected / total.goal : null;
    total.producedPct = total.goal > 0 ? total.produced / total.goal : null;
    const left = doctorDaysLeft.size;
    // What each doctor day left has to bring in (production already scheduled counts toward it).
    total.neededPerDay = total.goal > total.produced && left ? r2((total.goal - total.produced) / left) : null;
    return { ok: true, producedOk: prod.ok, why: prod.ok ? null : prod.why, from, to, today: t, total, doctor, hygiene, doctorDaysLeft: left };
  }

  /** Recall as of today, and reappointment for a range and what it's compared with (Hygiene page). */
  async function recall(range) {
    const reap = (a) => (a ? report('reappointment_rate', { from: a.from, to: a.to }) : Promise.resolve(null));
    const [totals, cur, prev, ly] = await Promise.all([report('recall_totals', {}), reap(range.cur), reap(range.prev), reap(range.lastYear)]);
    const rate = (x) => {
      if (!x || !x.ok || !x.rows[0]) return null;
      const v = Number(x.rows[0].HygieneVisits) || 0; const b = Number(x.rows[0].Reappointed) || 0;
      return { visits: v, reappointed: b, rate: v ? b / v : null };
    };
    const t = totals.ok && totals.rows[0] ? totals.rows[0] : null;
    const n = (k) => (t ? Number(t[k]) || 0 : null);
    return {
      totalsOk: !!t, totalsWhy: totals.ok ? (t ? null : 'none') : totals.why,
      withRecall: n('PatientsWithRecall'), due: n('DueOrOverdue'), dueBooked: n('DueWithAppointment'), dueNotBooked: n('DueWithoutAppointment'),
      over6: n('OverdueOver6Months'), booked: n('WithFutureAppointment'),
      bookedShare: t && n('PatientsWithRecall') ? n('WithFutureAppointment') / n('PatientsWithRecall') : null,
      reapOk: !!(cur && cur.ok), reapWhy: cur && !cur.ok ? cur.why : null,
      reap: { cur: rate(cur), prev: rate(prev), ly: rate(ly) },
    };
  }

  /** Hours clocked in Open Dental's time clock (staff_hours), for a range and its comparisons. */
  async function staffHours(range) {
    const one = async (a) => {
      if (!a) return null;
      const r = await report('staff_hours', { from: a.from, to: a.to }, { limit: 1000 });
      if (!r.ok) return { ok: false, why: r.why };
      return { ok: true, hours: r2(sum(r, 'Hours')), days: r.rows.filter((x) => Number(x.Hours) > 0).length };
    };
    const [cur, prev, ly] = await Promise.all([one(range.cur), one(range.prev), one(range.lastYear)]);
    return { cur, prev, ly };
  }

  /**
   * Staff cost (owner only; Ryan, 2026-12-02): hours per employee from the time clock ×
   * the owner's hourly cost for that employee's job title (lib/targets.js). No one's own
   * pay is stored; staff without a job title are counted apart.
   */
  async function staffCost(range, settings) {
    const one = async (a) => {
      if (!a) return null;
      const r = await report('staff_hours_by_employee', { from: a.from, to: a.to }, { limit: 500 });
      if (!r.ok) return { ok: false, why: r.why };
      const titles = {}; let cost = 0; let unassigned = 0; let unpriced = 0; let hygHours = 0;
      for (const e of r.rows) {
        const h = Number(e.Hours) || 0;
        if (!(h > 0)) continue;
        const title = settings.employees[String(e.EmployeeNum)];
        if (!title) { unassigned += h; continue; }
        const rate = settings.rates[title];
        const t = titles[title] || (titles[title] = { hours: 0, cost: 0, people: 0, priced: rate !== null && rate !== undefined });
        t.hours += h; t.people += 1;
        if (title === 'hygienist') hygHours += h;
        if (rate === null || rate === undefined) { unpriced += h; continue; }
        t.cost += h * rate; cost += h * rate;
      }
      for (const t of Object.values(titles)) { t.hours = r2(t.hours); t.cost = r2(t.cost); }
      return { ok: true, cost: r2(cost), titles, unassigned: r2(unassigned), unpriced: r2(unpriced), hygHours: r2(hygHours),
        hygCost: settings.rates.hygienist !== null && settings.rates.hygienist !== undefined ? r2(hygHours * settings.rates.hygienist) : null };
    };
    const [cur, prev, ly] = await Promise.all([one(range.cur), one(range.prev), one(range.lastYear)]);
    return { cur, prev, ly };
  }

  /** Case acceptance (case_acceptance): treatment planned in the dates, and what came of it. */
  async function acceptance(range) {
    const one = async (a) => {
      if (!a) return null;
      const r = await report('case_acceptance', { from: a.from, to: a.to }, { limit: 500 });
      if (!r.ok) return { ok: false, why: r.why };
      const t = { planned: 0, plannedAmt: 0, done: 0, doneAmt: 0, sameAmt: 0, sched: 0, schedAmt: 0, unsched: 0, unschedAmt: 0, toSchedule: 0, toDiscuss: 0 };
      const provs = r.rows.map((x) => {
        const o = { provNum: Number(x.ProvNum), abbr: x.Provider, plannedAmt: Number(x.PlannedAmount) || 0, acceptedAmt: (Number(x.CompletedAmount) || 0) + (Number(x.ScheduledAmount) || 0), unschedAmt: Number(x.UnscheduledAmount) || 0, sameAmt: Number(x.SameDayAmount) || 0 };
        o.rate = o.plannedAmt > 0 ? o.acceptedAmt / o.plannedAmt : null;
        t.planned += Number(x.Planned) || 0; t.plannedAmt += o.plannedAmt; t.done += Number(x.Completed) || 0; t.doneAmt += Number(x.CompletedAmount) || 0;
        t.sameAmt += o.sameAmt; t.sched += Number(x.Scheduled) || 0; t.schedAmt += Number(x.ScheduledAmount) || 0;
        t.unsched += Number(x.Unscheduled) || 0; t.unschedAmt += o.unschedAmt; t.toSchedule += Number(x.UnscheduledSchedule) || 0; t.toDiscuss += Number(x.UnscheduledDiscuss) || 0;
        return o;
      }).filter((o) => o.plannedAmt > 0);
      for (const k of Object.keys(t)) if (/Amt$/.test(k)) t[k] = r2(t[k]);
      t.acceptedAmt = r2(t.doneAmt + t.schedAmt);
      t.rate = t.plannedAmt > 0 ? t.acceptedAmt / t.plannedAmt : null;
      // Without work charted straight to complete the day it was planned (a crown seated the same visit).
      const base = t.plannedAmt - t.sameAmt;
      t.rateNoSameDay = base > 0 ? (t.acceptedAmt - t.sameAmt) / base : null;
      return { ok: true, ...t, provs };
    };
    const [cur, prev, ly] = await Promise.all([one(range.cur), one(range.prev), one(range.lastYear)]);
    return { cur, prev, ly };
  }

  /** New patients by referral source (new_patients_by_source); names only for sources, never people. */
  async function sources(range) {
    const one = async (a) => {
      const r = await report('new_patients_by_source', { from: a.from, to: a.to }, { limit: 500 });
      if (!r.ok) return { ok: false, why: r.why };
      const rows = r.rows.map((x) => ({ source: String(x.Source || 'Unknown'), patients: Number(x.Patients) || 0, production: r2(Number(x.Production) || 0) }))
        .filter((x) => x.patients > 0).sort((a2, b) => b.patients - a2.patients || b.production - a2.production);
      return { ok: true, rows, patients: rows.reduce((t, x) => t + x.patients, 0), production: r2(rows.reduce((t, x) => t + x.production, 0)) };
    };
    const [cur, prev] = await Promise.all([one(range.cur), one(range.prev)]);
    return { cur, prev: prev && prev.ok ? prev : null };
  }

  /** Completed visits (visit_counts): office and per provider, for production per visit. */
  async function visits(range) {
    const one = async (a) => {
      if (!a) return null;
      const r = await report('visit_counts', { from: a.from, to: a.to }, { limit: 5000 });
      if (!r.ok) return { ok: false, why: r.why };
      let visits = 0; let patients = 0; const by = new Map();
      for (const x of r.rows) {
        const pn = Number(x.ProvNum);
        if (pn === 0) { visits += Number(x.Visits) || 0; patients += Number(x.Patients) || 0; continue; }
        const o = by.get(pn) || { provNum: pn, abbr: x.Provider, hygienist: !!x.IsHygienist, visits: 0 };
        o.visits += Number(x.Visits) || 0; by.set(pn, o);
      }
      return { ok: true, visits, patients, byProv: by };
    };
    const [cur, prev, ly] = await Promise.all([one(range.cur), one(range.prev), one(range.lastYear)]);
    return { cur, prev, ly };
  }

  /**
   * More on new patients (Ryan, 2026-12-04; opendental-claude #95). Counts only.
   * byMonth: 13 months by source. retention: new patients from 12 to 7 months ago (so all
   * had their full 6 months), how many came back. byProv: by first-visit provider.
   * acceptance: treatment planned for new patients, as case acceptance. seen: distinct patients.
   */
  async function newPatientStats(range) {
    const t = today();
    const months = P.trendMonths(t);
    const retFrom = P.monthStart(P.addMonths(t, -12)); const retTo = P.monthEnd(P.addMonths(t, -7));
    const acc = async (a) => {
      if (!a) return null;
      const r = await report('new_patient_acceptance', { from: a.from, to: a.to });
      if (!r.ok) return { ok: false, why: r.why };
      const x = r.rows[0] || {};
      const n = (k) => Number(x[k]) || 0;
      const plannedAmt = n('PlannedAmount'); const acceptedAmt = n('CompletedAmount') + n('ScheduledAmount');
      return { ok: true, patients: n('Patients'), planned: n('Planned'), plannedAmt: r2(plannedAmt), acceptedAmt: r2(acceptedAmt), unschedAmt: r2(n('UnscheduledAmount')),
        toSchedule: n('UnscheduledSchedule'), toDiscuss: n('UnscheduledDiscuss'), rate: plannedAmt > 0 ? acceptedAmt / plannedAmt : null };
    };
    const seen = async (a) => {
      if (!a) return null;
      const r = await report('patients_seen', { from: a.from, to: a.to });
      if (!r.ok) return { ok: false, why: r.why };
      const x = r.rows[0] || {};
      return { ok: true, patients: Number(x.Patients) || 0, visits: Number(x.Visits) || 0 };
    };
    const [bm, ret, bp, aCur, aPrev, aLy, sCur, sPrev, sLy] = await Promise.all([
      report('new_patients_by_month', { from: months[0].from, to: t }, { limit: 2000 }),
      report('new_patient_retention', { from: retFrom, to: retTo, months: 6 }),
      report('new_patients_by_provider', { from: range.cur.from, to: range.cur.to }, { limit: 200 }),
      acc(range.cur), acc(range.prev), acc(range.lastYear), seen(range.cur), seen(range.prev), seen(range.lastYear),
    ]);
    let byMonth = { ok: false, why: bm.why };
    if (bm.ok) {
      const totals = new Map();
      for (const x of bm.rows) totals.set(x.Source, (totals.get(x.Source) || 0) + (Number(x.Patients) || 0));
      const top = [...totals].filter(([k]) => k !== 'Unknown').sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
      const cols = [...top, 'All others'];
      byMonth = { ok: true, cols, months: months.map((m) => {
        const key = m.from.slice(0, 7);
        const row = { ...m, total: 0, by: Object.fromEntries(cols.map((c) => [c, 0])) };
        for (const x of bm.rows) {
          if (String(x.Month).slice(0, 7) !== key) continue;
          const n = Number(x.Patients) || 0;
          row.total += n; row.by[top.includes(x.Source) ? x.Source : 'All others'] += n;
        }
        return row;
      }) };
    }
    let retention = { ok: false, why: ret.why, from: retFrom, to: retTo };
    if (ret.ok) {
      const x = ret.rows[0] || {};
      const n = (k) => Number(x[k]) || 0;
      const base = n('NewPatients') - n('NotEligibleYet');
      retention = { ok: true, from: retFrom, to: retTo, newPatients: n('NewPatients'), base, hygiene: base > 0 ? n('ReturnedHygiene') / base : null, any: base > 0 ? n('ReturnedAny') / base : null,
        returnedHygiene: n('ReturnedHygiene'), returnedAny: n('ReturnedAny'), booked: n('NewPatients') > 0 ? n('BookedNow') / n('NewPatients') : null, bookedNow: n('BookedNow') };
    }
    const byProv = bp.ok ? { ok: true, rows: bp.rows.map((x) => ({ provNum: Number(x.ProvNum), abbr: x.Provider, hygienist: !!x.IsHygienist, patients: Number(x.Patients) || 0, first: r2(Number(x.FirstVisitProduction) || 0), since: r2(Number(x.Production) || 0) })).filter((x) => x.patients > 0) } : { ok: false, why: bp.why };
    return { byMonth, retention, byProv, acceptance: { cur: aCur, prev: aPrev, ly: aLy }, seen: { cur: sCur, prev: sPrev, ly: sLy } };
  }

  /**
   * Patients coming and leaving (Ryan, 2026-12-04: the big focus for 2027). patient_flow,
   * one row per month for 13 months: Active (completed visit in the last 18 months),
   * New, Returned (after a lapse), Lost, Net. Counts only.
   */
  async function flow() {
    const t = today();
    const months = P.trendMonths(t);
    // At most 6 months per call: opendental-claude 0.38.1 refuses longer ranges ("Query is too long").
    const chunks = [];
    for (let i = 0; i < months.length; i += 6) chunks.push(months.slice(i, i + 6));
    const parts = await Promise.all(chunks.map((c) => report('patient_flow', { from: c[0].from, to: c[c.length - 1].to, lapse_months: 18 }, { limit: 100 })));
    const bad = parts.find((x) => !x.ok);
    if (bad) return { ok: false, why: bad.why };
    const r = { rows: parts.flatMap((x) => x.rows) };
    const by = new Map(r.rows.map((x) => [String(x.Month).slice(0, 7), x]));
    const n = (x, k) => (x ? Number(x[k]) || 0 : 0);
    const rows = months.map((m) => {
      const x = by.get(m.from.slice(0, 7));
      return { ...m, has: !!x, active: n(x, 'Active'), new: n(x, 'New'), returned: n(x, 'Returned'), lost: n(x, 'Lost'), net: x && x.Net !== undefined ? Number(x.Net) || 0 : n(x, 'New') + n(x, 'Returned') - n(x, 'Lost') };
    });
    const year = t.slice(0, 4);
    const ytd = rows.filter((x) => x.from.startsWith(year));
    const sum = (list, k) => list.reduce((a, x) => a + x[k], 0);
    return { ok: true, rows, lapse: Number((r.rows[0] || {}).LapseMonths) || 18, latest: rows[rows.length - 1], yearAgo: rows[0],
      ytd: { new: sum(ytd, 'new'), returned: sum(ytd, 'returned'), lost: sum(ytd, 'lost'), net: sum(ytd, 'net'), months: ytd.length } };
  }

  /** Office-wide A/R snapshot plus claim totals (no patient names). */
  async function arSummary() {
    const [tot, out, unsent] = await Promise.all([
      report('ar_aging_totals', {}),
      report('outstanding_claims', { limit: 5000 }, { noCache: true }),
      report('unsent_claims', {}, { noCache: true }),
    ]);
    const res = { totals: null, claims: null, unsent: null, why: {} };
    if (tot.ok) {
      const r = tot.rows[0] || {};
      const n = (k) => Number(r[k]) || 0;
      res.totals = { b0: n('Bal_0_30'), b1: n('Bal_31_60'), b2: n('Bal_61_90'), b3: n('BalOver90'), insEst: n('InsEst'), total: n('BalTotal'), credits: n('CreditBalances') };
    } else res.why.ar_aging_totals = tot.why;
    // Claims: only counts and sums leave this function; the rows are dropped.
    if (out.ok) {
      const b = [0, 0, 0, 0].map(() => ({ count: 0, fee: 0, est: 0 }));
      for (const c of out.rows) {
        const d = Number(c.DaysOut) || 0;
        const i = d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : 3;
        b[i].count++; b[i].fee += Number(c.ClaimFee) || 0; b[i].est += Number(c.InsPayEst) || 0;
      }
      res.claims = { buckets: b.map((x) => ({ count: x.count, fee: r2(x.fee), est: r2(x.est) })), count: out.rows.length, fee: r2(b.reduce((s, x) => s + x.fee, 0)), est: r2(b.reduce((s, x) => s + x.est, 0)), truncated: out.truncated };
    } else res.why.outstanding_claims = out.why;
    if (unsent.ok) {
      const st = { U: 0, W: 0, H: 0 };
      for (const c of unsent.rows) if (st[c.ClaimStatus] !== undefined) st[c.ClaimStatus]++;
      res.unsent = { count: unsent.rows.length, fee: r2(sum(unsent, 'ClaimFee')), byStatus: st };
    } else res.why.unsent_claims = unsent.why;
    return res;
  }

  // ---- Patient lists: only after a tap, never cached, never logged. ----

  async function arFamilies() {
    const res = await report('ar_aging', { limit: 500 }, { noCache: true });
    if (!res.ok) return res;
    return { ok: true, truncated: res.truncated, rows: res.rows.map((r) => ({ patNum: r.PatNum, name: shortName(r), b0: +r.Bal_0_30 || 0, b1: +r.Bal_31_60 || 0, b2: +r.Bal_61_90 || 0, b3: +r.BalOver90 || 0, insEst: +r.InsEst || 0, total: +r.BalTotal || 0, patPortion: +r.PatPortion || 0 })) };
  }
  async function claimsOutstanding() {
    const res = await report('outstanding_claims', { limit: 1000 }, { noCache: true });
    if (!res.ok) return res;
    return { ok: true, truncated: res.truncated, rows: res.rows.map((c) => ({ claimNum: c.ClaimNum, name: shortName(c), carrier: c.CarrierName || '', service: String(c.DateService || '').slice(0, 10), sent: String(c.DateSent || '').slice(0, 10), daysOut: Number(c.DaysOut) || 0, fee: +c.ClaimFee || 0, est: +c.InsPayEst || 0, type: c.ClaimType === 'S' ? 'Secondary' : 'Primary' })) };
  }
  async function claimsUnsent() {
    const res = await report('unsent_claims', {}, { noCache: true });
    if (!res.ok) return res;
    const st = { U: 'Unsent', W: 'Waiting to send', H: 'On hold' };
    return { ok: true, rows: res.rows.map((c) => ({ claimNum: c.ClaimNum, name: shortName(c), carrier: c.CarrierName || '', service: String(c.DateService || '').slice(0, 10), status: st[c.ClaimStatus] || c.ClaimStatus, fee: +c.ClaimFee || 0, type: c.ClaimType === 'S' ? 'Secondary' : 'Primary' })) };
  }

  /** Use the office's time zone from the Dashboard (X-TDC-Office); null keeps the default. */
  function setTz(t) { tz = t || tzDefault; }

  /**
   * Per doctor day for the range, the period before and last year, from one
   * dayStats call covering all of them. Also returns the days (for charts).
   */
  async function perDay(range, extraFrom) {
    const starts = [range.cur.from, range.prev.from, range.lastYear ? range.lastYear.from : range.cur.from, extraFrom || range.cur.from].sort();
    const end = [range.cur.to, today()].sort()[1];
    const st = await dayStats(starts[0], end);
    if (!st.ok) return { ok: false, why: st.why };
    return {
      ok: true, days: st.days, doctors: st.doctors,
      cur: W.summarize(st.days, range.cur.from, range.cur.to),
      prev: W.summarize(st.days, range.prev.from, range.prev.to),
      ly: range.lastYear ? W.summarize(st.days, range.lastYear.from, range.lastYear.to) : null,
    };
  }

  return { today, setTz, report, dayStats, perDay, providers, totals, compare, scheduledRestOfMonth, trend, byProvider, byDay, byCode, counts, arSummary, arFamilies, claimsOutstanding, claimsUnsent, hygiene, HYG, goal, recall, staffHours, staffCost, acceptance, sources, visits, newPatientStats, flow, clear: () => cache.clear() };
}

module.exports = { createData, reason, shortName };
