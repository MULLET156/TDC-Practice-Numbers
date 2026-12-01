'use strict';
// Production per working day (Ryan, 2026-11-30).
//
// A **doctor day** is a day a doctor was there: any provider who isn't marked
// as a hygienist in Open Dental (Providers → "Is Secondary Provider (Hygienist)")
// completed production that day. A **hygiene-only day** has completed
// production, but none by a doctor. They're separate statistics: production
// per doctor day counts only the production on doctor days.
//
// Pure functions over [{ date, total, doctor, kind }] from data.dayStats().

const P = require('./periods');

const r2 = (n) => Math.round(n * 100) / 100;

/** Totals for the days between from and to (inclusive). */
function summarize(days, from, to) {
  let docDays = 0; let docProd = 0; let hygDays = 0; let hygProd = 0;
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    if (d.kind === 'doctor') { docDays++; docProd += d.total; } else if (d.kind === 'hygiene') { hygDays++; hygProd += d.total; }
  }
  return {
    doctorDays: docDays,
    doctorProduction: r2(docProd),
    perDoctorDay: docDays ? r2(docProd / docDays) : null,
    hygieneDays: hygDays,
    hygieneProduction: r2(hygProd),
    perHygieneDay: hygDays ? r2(hygProd / hygDays) : null,
  };
}

/** Sort days into doctor / hygiene-only from the day totals and the doctors' day totals. */
function classify(allRows, doctorRows) {
  const doc = new Map();
  for (const r of doctorRows) {
    const k = String(r.ProcDate).slice(0, 10);
    doc.set(k, (doc.get(k) || 0) + (Number(r.GrossProduction) || 0));
  }
  return allRows.map((r) => {
    const date = String(r.ProcDate).slice(0, 10);
    const total = Number(r.GrossProduction) || 0;
    const doctor = doc.get(date) || 0;
    return { date, total, doctor, kind: doctor > 0 ? 'doctor' : total > 0 ? 'hygiene' : 'none' };
  }).filter((d) => d.kind !== 'none').sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Monday of the week a date falls in. */
function weekStart(s) {
  const dow = new Date(`${s}T12:00:00Z`).getUTCDay(); // 0 Sunday
  return P.addDays(s, -((dow + 6) % 7));
}
/** ISO week number (1–53). */
function isoWeek(s) {
  const thu = P.addDays(weekStart(s), 3);
  const jan1 = `${thu.slice(0, 4)}-01-01`;
  return Math.floor(P.daysBetween(jan1, thu) / 7) + 1;
}

/**
 * Weeks (Monday–Sunday) overlapping from..to, each with the same week a year
 * earlier: 52 weeks (364 days) back, so the weekdays and week numbers line up.
 */
function weeks(from, to) {
  const out = [];
  for (let w = weekStart(from); w <= to; w = P.addDays(w, 7)) {
    const a = w < from ? from : w; let b = P.addDays(w, 6); if (b > to) b = to;
    out.push({ from: a, to: b, week: isoWeek(w), lyFrom: P.addDays(a, -364), lyTo: P.addDays(b, -364) });
  }
  return out;
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Per doctor day by weekday (Monday first), for days between from and to. */
function byWeekday(days, from, to) {
  const acc = WEEKDAYS.map((name) => ({ name, doctorDays: 0, production: 0 }));
  for (const d of days) {
    if (d.kind !== 'doctor' || d.date < from || d.date > to) continue;
    const i = (new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7;
    acc[i].doctorDays++; acc[i].production += d.total;
  }
  return acc.map((x) => ({ ...x, production: r2(x.production), perDoctorDay: x.doctorDays ? r2(x.production / x.doctorDays) : null }));
}

/** The last n months (oldest first), each with the same month a year earlier. */
function monthsYoY(today, n = 12) {
  return P.trendMonths(today, n).map((m) => {
    const lyFrom = P.shiftYears(m.from, -1);
    const lyTo = m.to < P.monthEnd(m.from) ? P.shiftYears(m.to, -1) : P.monthEnd(lyFrom);
    return { ...m, lyFrom, lyTo };
  });
}

module.exports = { summarize, classify, weekStart, isoWeek, weeks, byWeekday, monthsYoY, WEEKDAYS };
