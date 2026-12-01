'use strict';
// Production per doctor day (Ryan, 2026-11-30): a doctor day is a day a doctor
// completed production; hygiene-only days are counted separately. Invented numbers.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../lib/workdays');
const { start } = require('./helpers');

test('days are sorted into doctor days and hygiene-only days', () => {
  const all = [{ ProcDate: '2026-11-02', GrossProduction: 9000 }, { ProcDate: '2026-11-03', GrossProduction: 1800 }, { ProcDate: '2026-11-04', GrossProduction: 7000 }, { ProcDate: '2026-11-05', GrossProduction: 0 }];
  const doctors = [{ ProcDate: '2026-11-02', GrossProduction: 6000 }, { ProcDate: '2026-11-04', GrossProduction: 3000 }, { ProcDate: '2026-11-04', GrossProduction: 1500 }];
  const days = W.classify(all, doctors);
  assert.deepEqual(days.map((d) => d.kind), ['doctor', 'hygiene', 'doctor']);
  const s = W.summarize(days, '2026-11-01', '2026-11-30');
  assert.deepEqual(s, { doctorDays: 2, doctorProduction: 16000, perDoctorDay: 8000, hygieneDays: 1, hygieneProduction: 1800, perHygieneDay: 1800 });
  assert.equal(W.summarize(days, '2026-12-01', '2026-12-31').perDoctorDay, null, 'no doctor days: no number');
});

test('weeks line up with the same week 52 weeks back; weekdays start on Monday', () => {
  assert.equal(W.isoWeek('2026-11-26'), 48); // Thanksgiving 2026
  const w = W.weeks('2026-11-01', '2026-11-30');
  assert.equal(w[0].from, '2026-11-01'); // a Sunday: the week is cut at the range start
  const tg = w.find((x) => x.week === 48);
  assert.equal(tg.lyFrom, '2025-11-24');
  assert.equal(W.isoWeek(tg.lyFrom), 48, 'Thanksgiving week 2025 too');
  const days = W.classify([{ ProcDate: '2026-11-02', GrossProduction: 5000 }, { ProcDate: '2026-11-09', GrossProduction: 7000 }], [{ ProcDate: '2026-11-02', GrossProduction: 1 }, { ProcDate: '2026-11-09', GrossProduction: 1 }]);
  const byDay = W.byWeekday(days, '2026-11-01', '2026-11-30');
  assert.equal(byDay[0].name, 'Monday');
  assert.equal(byDay[0].perDoctorDay, 6000);
});

test('months against a year earlier: this month so far against the same dates', () => {
  const m = W.monthsYoY('2026-11-30');
  assert.equal(m.length, 12);
  assert.deepEqual([m[11].from, m[11].to, m[11].lyFrom, m[11].lyTo], ['2026-11-01', '2026-11-30', '2025-11-01', '2025-11-30']);
  const mid = W.monthsYoY('2026-11-17');
  assert.equal(mid[11].lyTo, '2025-11-17');
  assert.equal(mid[10].lyTo, '2025-10-31');
});

test('the Per doctor day page and the card on At a glance', async () => {
  const s = await start();
  try {
    const r = await s.req('/per-day');
    assert.equal(r.status, 200);
    assert.match(r.text, /Production per doctor day/);
    assert.match(r.text, /By month, against a year earlier/);
    assert.match(r.text, /By week, against the same week a year earlier/);
    assert.match(r.text, /hygiene-only/);
    const g = await s.req('/');
    assert.match(g.text, /Production per doctor day/);
    // The helper's doctor works the first day of a range ($1,300 that day, hygiene only on the last).
    assert.match(r.text, /\$1,300/);
  } finally { await s.close(); }
});
