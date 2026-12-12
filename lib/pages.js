'use strict';
// The pages of Practice Numbers. Built to DESIGN.md with the shared classes
// from the Dashboard's /shared/tdc.css; the few things the shared kit has no
// class for (number cards and charts) are in public/numbers.css and use only
// --tdc-* colours.
//
// Totals pages never show a patient. Patient lists (A/R by family, claims)
// load only after a tap, from /api/list/*, and are never cached.

const { esc, money, money2, moneyShort, count, pct, delta, deltaHtml, signed, dayShort } = require('./fmt');
const { columnChart, barChart, figure } = require('./charts');
const P = require('./periods');
const W = require('./workdays');

const PAGES = [
  { path: '/', label: 'At a glance', short: 'Glance', icon: 'chart', title: 'At a glance' },
  { path: '/production', label: 'Production', short: 'Production', icon: 'tooth', title: 'Production' },
  { path: '/per-day', label: 'Per doctor day', short: 'Per day', icon: 'pulse', title: 'Per doctor day' },
  { path: '/hygiene', label: 'Hygiene', short: 'Hygiene', icon: 'spark', title: 'Hygiene' },
  { path: '/patients', label: 'Patients', short: 'Patients', icon: 'user', title: 'Patients' },
  { path: '/collections', label: 'Collections', short: 'Collect', icon: 'dollar', title: 'Collections' },
  { path: '/ar', label: 'A/R', short: 'A/R', icon: 'clock', title: 'A/R and claims' },
];

const REPORT_NAMES = {
  production_by_provider: 'Production by provider', production_by_day: 'Production by day', production_by_code: 'Production by code',
  procedure_counts: 'Procedure counts', adjustments_by_provider: 'Adjustments', writeoffs_by_provider: 'Write-offs',
  patient_payments_by_provider: 'Patient payments', insurance_payments_by_provider: 'Insurance payments',
  scheduled_production: 'Scheduled production', collections_by_month: 'Collections by month', new_patients: 'New patients', ar_aging_totals: 'A/R aging totals',
  ar_aging: 'A/R by family', outstanding_claims: 'Outstanding claims', unsent_claims: 'Unsent claims',
};
const WHY = {
  not_ready: 'the gateway doesn\'t answer this report yet',
  not_allowed: 'not allowed for this module\'s gateway key',
  bad_key: 'the gateway didn\'t accept this module\'s key',
  config: 'the gateway settings (GATEWAY_URL, GATEWAY_KEY) need checking',
  busy: 'the gateway is busy (too many requests this minute); reload in a minute',
  down: 'not responding',
};
const SHORT_WHY = { qbo_keys: 'QuickBooks keys not in yet', qbo_connect: 'QuickBooks not connected', qbo_reconnect: 'Reconnect QuickBooks', qbo_keys_wrong: 'QuickBooks keys refused', qbo_down: 'QuickBooks not responding', none: 'None in these dates', no_net: '— (no net production yet)', not_ready: 'Not available yet', not_allowed: 'Not allowed', bad_key: 'Gateway key refused', config: 'Check settings', busy: 'Busy, reload in a minute', down: 'Not responding' };

// ------------------------------------------------------------------ shell

const isOwner = (who) => Array.isArray(who.roles) && who.roles.includes('owner');
/** The owner's "typical" targets (lib/targets.js), or the defaults. */
const tg = (who) => who.targets || require('./targets').DEFAULT_TARGETS;
const typical = (text) => ` <span class="tdc-muted">· typical ${text}</span>`;
const goalMark = (text) => ` <span class="tdc-muted">· goal ${text}</span>`;
/** "25–30%": a target range with one percent sign. */
const pctRange = (a, b) => `${+(a * 100).toFixed(1)}–${+(b * 100).toFixed(1)}%`;

function layout({ who, title, current, range, body, scripts = true }) {
  const b = esc(who.base);
  const q = esc(P.rangeQuery(range));
  const tabs = PAGES.map((p) => `<a class="tdc-stat" data-status="accent" href="${b}${p.path === '/' ? '/' : p.path}${q}"${p.path === current ? ' aria-current="page"' : ''}><span data-icon="${p.icon}"></span><span class="tdc-stat-label" data-short="${esc(p.short)}">${esc(p.label)}</span></a>`).join('\n');
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · Practice Numbers</title>
<link rel="stylesheet" href="/shared/tdc.css">
<link rel="stylesheet" href="${b}/static/numbers.css">
<script src="/shared/shell.js" defer></script>
${scripts ? `<script src="${b}/static/numbers.js" defer></script>` : ''}
</head>
<body data-module="numbers" data-base="${b}">
<main class="tdc-main">
${isOwner(who) ? `<nav class="tdc-actions" aria-label="Practice Numbers actions"><a class="tdc-btn" href="${b}/settings"${current === '/settings' ? ' aria-current="page"' : ''}><span data-icon="settings"></span>Targets and staff costs</a></nav>` : ''}
<nav class="tdc-stats" aria-label="Practice Numbers pages">
${tabs}
</nav>
${body}
</main>
</body></html>`;
}

function pagehead(icon, title, count, help) {
  return `<header class="tdc-pagehead"><h2><span data-icon="${icon}"></span>${esc(title)}</h2><span class="tdc-count">${esc(count)}</span>${help ? `<p class="tdc-help">${esc(help)}</p>` : ''}</header>`;
}

/** The date-range picker (every page). Works without scripts: it's a GET form. */
function picker(range, note = '') {
  const btn = (k, l) => `<button type="submit" name="range" value="${k}" aria-pressed="${range.key === k}">${esc(l)}</button>`;
  const cmp = [`<strong class="pn-num">${esc(range.prev.label)}</strong> (${esc(range.prevName)})`];
  if (range.lastYear) cmp.push(`<strong class="pn-num">${esc(range.lastYear.label)}</strong> (last year)`);
  return `<form class="pn-range" method="get" action="" data-range="${esc(range.key)}">
<div class="tdc-seg" role="group" aria-label="Date range">
${btn('mtd', 'This month')}${btn('lm', 'Last month')}${btn('qtd', 'Quarter')}${btn('ytd', 'Year to date')}<button type="button" class="pn-custom-btn" aria-pressed="${range.key === 'custom'}" aria-controls="pn-custom">Custom</button>
</div>
<div class="pn-custom" id="pn-custom">
<label>From <input type="date" name="from" value="${esc(range.cur.from)}" required></label>
<label>To <input type="date" name="to" value="${esc(range.cur.to)}" required></label>
<button type="submit" name="range" value="custom" class="tdc-btn tdc-btn-primary">Show</button>
</div>
<p class="pn-cmp">Compared with ${cmp.join(' and ')}.${note ? ` ${esc(note)}` : ''}</p>
</form>`;
}

/** One callout listing reports that didn't answer (nothing shown if all did). */
function missingCallout(whyMap) {
  const entries = Object.entries(whyMap || {});
  if (!entries.length) return '';
  const notReady = entries.every(([, w]) => w === 'not_ready');
  const items = entries.map(([name, why]) => `<li>${esc(REPORT_NAMES[name] || name)}: ${esc(WHY[why] || WHY.down)}</li>`).join('');
  return `<div class="tdc-callout" data-status="${notReady ? 'info' : 'warn'}" role="status"><span data-icon="${notReady ? 'pending' : 'alert'}"></span><div><strong>Some numbers aren't here yet</strong><ul class="pn-missing">${items}</ul>${notReady ? '<span class="pn-note">They fill in by themselves as the gateway adds them (opendental-claude issue #14).</span>' : ''}</div></div>`;
}

function mergeWhy(...objs) { return Object.assign({}, ...objs.filter(Boolean)); }

// ------------------------------------------------------------------ number cards

/**
 * A number card. spec: { label, value (number|null), fmt, why, goodWhenUp, prev, ly, sub, icon }
 * When value is null, the card says why instead of showing a number.
 */
/** Rates change in points (25% → 30% is +5 pts), not in percent of a percent. */
const points = (x) => `${(x * 100).toFixed(1)} pts`;
function pts(d, spec) { return spec.points && d.diff !== null && d.dir !== 'flat' ? { ...d, pct: null } : d; }
function kpi(spec, range) {
  const f = spec.fmt || money;
  if (spec.value === null || spec.value === undefined) {
    return `<article class="pn-kpi" data-empty="true"><h3 class="pn-kpi-label">${esc(spec.label)}</h3><p class="pn-kpi-value pn-na">${esc(SHORT_WHY[spec.why] || 'Not available yet')}</p>${spec.sub ? `<p class="pn-kpi-sub">${spec.sub}</p>` : ''}</article>`;
  }
  const lines = [];
  if (range && range.clinic && range.clinic.days === 0 && (spec.prev !== undefined || spec.ly !== undefined)) {
    lines.push('<p class="pn-kpi-line"><span class="pn-vs">No clinic days yet this month, so nothing to compare with.</span></p>');
  } else if (spec.prev !== undefined && range) lines.push(`<p class="pn-kpi-line">${deltaHtml(pts(delta(spec.value, spec.prev, spec.goodWhenUp !== false), spec), range.prev.short, spec.prev === null ? '' : f(spec.prev), spec.diffFmt || f)}</p>`);
  if (spec.ly !== undefined && range && range.lastYear && !(range.clinic && range.clinic.days === 0)) lines.push(`<p class="pn-kpi-line">${deltaHtml(pts(delta(spec.value, spec.ly, spec.goodWhenUp !== false), spec), 'last year', spec.ly === null ? '' : f(spec.ly), spec.diffFmt || f)}</p>`);
  return `<article class="pn-kpi"${spec.big ? ' data-big="true"' : ''}><h3 class="pn-kpi-label">${spec.icon ? `<span data-icon="${spec.icon}"></span>` : ''}${esc(spec.label)}</h3><p class="pn-kpi-value">${esc(f(spec.value))}</p>${spec.meter !== undefined ? `<span class="tdc-meter" data-status="${spec.meterStatus || 'accent'}" style="--value: ${Math.max(0, Math.min(100, Math.round(spec.meter * 100)))}%"></span>` : ''}${lines.join('')}${spec.sub ? `<p class="pn-kpi-sub">${spec.sub}</p>` : ''}</article>`;
}

/** Pull one field from the three periods into a card spec. */
function trio(cmp, field, extra = {}) {
  return { value: cmp.cur[field], prev: cmp.prev[field], ly: cmp.ly ? cmp.ly[field] : undefined, ...extra };
}
/** Why a combined field is missing: the first failing report behind it. */
function whyFor(t, names) { for (const n of names) if (t.why[n]) return t.why[n]; return 'down'; }

function rateStatus(r, target = 0.98) { return r === null ? 'new' : r >= target ? 'ok' : r >= target - 0.08 ? 'warn' : 'alert'; }

// ------------------------------------------------------------------ tables

function table(head, rows, { foot, numCols = [] } = {}) {
  const th = head.map((h, i) => `<th scope="col"${numCols.includes(i) ? ' class="pn-r"' : ''}>${esc(h)}</th>`).join('');
  const tr = rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td${numCols.includes(i) ? ' class="pn-r pn-num"' : ''}>${c}</td>`)).join('')}</tr>`).join('');
  const tf = foot ? `<tfoot><tr>${foot.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td${numCols.includes(i) ? ' class="pn-r pn-num"' : ''}>${c}</td>`)).join('')}</tr></tfoot>` : '';
  return `<table class="tdc-table pn-table"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody>${tf}</table>`;
}
const chg = (cur, prev, goodWhenUp = true, f = money) => {
  const d = delta(cur, prev, goodWhenUp);
  if (d.dir === 'none') return '—';
  if (d.dir === 'flat') return '<span class="pn-delta" data-tone="flat">▬ 0%</span>';
  return `<span class="pn-delta" data-tone="${d.tone}"><span aria-hidden="true">${d.dir === 'up' ? '▲' : '▼'}</span><span class="tdc-visually-hidden">${d.dir === 'up' ? 'Up' : 'Down'}</span> ${d.pct === null ? signed(d.diff, f) : pct(Math.abs(d.pct))}</span>`;
};

function emptyCard(title, text) { return `<div class="tdc-empty"><p>${esc(title)}</p>${esc(text)}</div>`; }
/** Same, when the text holds a link we built ourselves (never Open Dental text). */
function emptyCardHtml(title, html) { return `<div class="tdc-empty"><p>${esc(title)}</p>${html}</div>`; }
function naFigure(title, why) {
  return `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">${esc(title)}</span></div>${emptyCard(SHORT_WHY[why] || 'Not available yet', why === 'not_ready' ? 'The gateway doesn\'t answer this report yet. It appears here by itself once it does.' : 'The gateway didn\'t answer. The rest of the page still works; try again in a minute.')}</section>`;
}

// ------------------------------------------------------------------ At a glance

function glancePage({ who, range, cmp, sched, trend, lastMonthGross, today, wd, goal = null, hours = null, sc = null, vitals = null, moves = null, oh = null }) {
  const c = cmp.cur;
  const deductSub = c.adjustments !== null && c.writeoffs !== null ? `Write-offs <span class="pn-num">${money(c.writeoffs)}</span> · adjustments <span class="pn-num">${money(c.adjustments)}</span>` : '';
  const cards = [
    kpi(trio(cmp, 'gross', { label: 'Gross production', icon: 'tooth', big: true, why: whyFor(c, ['production_by_provider']), sub: c.procCount !== null ? `<span class="pn-num">${count(c.procCount)}</span> procedures completed` : '' }), range),
    kpi(trio(cmp, 'collections', { label: 'Collections', icon: 'dollar', big: true, why: whyFor(c, ['patient_payments_by_provider', 'insurance_payments_by_provider']), sub: c.collections !== null ? `Patients <span class="pn-num">${money(c.patient)}</span> · insurance <span class="pn-num">${money(c.insurance)}</span>` : '' }), range),
    kpi(trio(cmp, 'net', { label: 'Net production', why: whyFor(c, ['production_by_provider', 'adjustments_by_provider', 'writeoffs_by_provider']), sub: 'Gross, less adjustments and write-offs' }), range),
    kpi(trio(cmp, 'deductions', { label: 'Adjustments and write-offs', goodWhenUp: false, why: whyFor(c, ['adjustments_by_provider', 'writeoffs_by_provider']), sub: deductSub }), range),
    kpi(trio(cmp, 'newPatients', { label: 'New patients', icon: 'plus', fmt: count, why: whyFor(c, ['new_patients']) }), range),
    perDayCard(wd, range, who),
    ...(hours ? [perHourCard('Production per staff hour', { cur: c.gross, prev: cmp.prev && cmp.prev.gross, ly: cmp.ly && cmp.ly.gross }, hours, range)] : []),
    kpi(trio(cmp, 'rate', { label: 'Collection rate', fmt: (x) => pct(x), why: c.net !== null && c.collections !== null ? 'no_net' : whyFor(c, ['patient_payments_by_provider', 'insurance_payments_by_provider', 'adjustments_by_provider', 'writeoffs_by_provider']), meter: c.rate === null ? undefined : Math.min(c.rate, 1), meterStatus: rateStatus(c.rate, tg(who).collectionRate), sub: `Collections ÷ net production${goalMark(`${pct(tg(who).collectionRate)}`)}` }), range),
  ];

  // Rest of this month: scheduled production, and where the month is heading.
  let rest;
  const monthName = P.monthLabel(today);
  if (!sched.ok) {
    rest = kpi({ label: 'Scheduled, rest of the month', value: null, why: sched.why }, null);
  } else {
    const restLabel = sched.from ? P.shortLabel(sched.from, sched.to) : 'month ends today';
    rest = kpi({ label: 'Scheduled, rest of the month', icon: 'calendar', value: sched.amount, sub: `<span class="pn-num">${esc(restLabel)}</span> · <span class="pn-num">${count(sched.appointments)}</span> appointments` }, null);
  }
  const mtdGross = range.key === 'mtd' ? cmp.cur.gross : null;
  let projected = '';
  if (range.key === 'mtd' && sched.ok && mtdGross !== null) {
    const proj = mtdGross + sched.amount;
    projected = kpi({ label: `${monthName}: done plus scheduled`, icon: 'pulse', value: proj, prev: lastMonthGross, sub: 'Production so far plus what\'s on the books. Compared with all of last month.' }, { prev: { short: 'all last month' }, lastYear: null });
    // At this month's pace: the days left on the schedule × this month's average per day.
    const cur = wd.ok ? wd.cur : null;
    if (range.clinic && range.clinic.early && (sched.doctorDays || sched.hygieneDays)) {
      projected += `<article class="pn-kpi" data-empty="true"><h3 class="pn-kpi-label"><span data-icon="chart"></span>${esc(monthName)} at this month's pace</h3><p class="pn-kpi-value pn-na">Too early to tell</p><p class="pn-kpi-sub">Shown after the first <span class="pn-num">${P.EARLY_CLINIC_DAYS}</span> clinic days of the month (<span class="pn-num">${count(range.clinic.days)}</span> so far).</p></article>`;
    } else if (cur && cur.perDoctorDay !== null && (sched.doctorDays || sched.hygieneDays)) {
      const pace = mtdGross + sched.doctorDays * cur.perDoctorDay + sched.hygieneDays * (cur.perHygieneDay || 0);
      projected += kpi({ label: `${monthName} at this month\'s pace`, icon: 'chart', value: pace, prev: lastMonthGross, sub: `So far, plus <span class="pn-num">${count(sched.doctorDays)}</span> doctor days × <span class="pn-num">${money(cur.perDoctorDay)}</span>${sched.hygieneDays ? ` and <span class="pn-num">${count(sched.hygieneDays)}</span> hygiene-only days × <span class="pn-num">${money(cur.perHygieneDay || 0)}</span>` : ''} still on the schedule.` }, { prev: { short: 'all last month' }, lastYear: null });
    }
  }

  const tChart = trendFigure(trend, 'trend');

  const why = mergeWhy(cmp.cur.why, sched.ok ? null : { scheduled_production: sched.why }, trend[0] && trend[0].why ? { production_by_day: trend[0].why } : null, trend[0] && trend[0].collWhy ? { collections_by_month: trend[0].collWhy } : null);
  const body = `${pagehead('chart', 'At a glance', '', 'The practice\'s vital signs first, then the numbers for the dates you pick, compared with the period before and with last year.')}
${healthSection(vitals, moves, who)}
<h2 class="tdc-section-title">${esc(range.cur.label)}</h2>
${picker(range)}
${missingCallout(why)}
<section class="pn-kpis" aria-label="Key numbers">${cards.join('')}</section>
${goal ? goalCard(goal, monthName) : ''}
${staffCostSection(sc, cmp, range, who)}
${overheadSection(oh, who)}
<h2 class="tdc-section-title">${esc(monthName)}, the rest of the month</h2>
<section class="pn-kpis pn-kpis-2" aria-label="Rest of the month">${rest}${projected}</section>
${tChart}`;
  return layout({ who, title: 'At a glance', current: '/', range, body });
}

/** 13 months of gross production and collections (At a glance and Collections). */
function trendFigure(trend, id) {
  const hasColl = trend.some((m) => m.collections !== null);
  if (!trend.some((m) => m.production !== null) && !hasColl) return naFigure('13-month trend', trend[0] ? trend[0].why || trend[0].collWhy : 'down');
  const series = [{ name: 'Gross production', cls: 'pn-s1' }, ...(hasColl ? [{ name: 'Collections', cls: 'pn-s2' }] : [])];
  const vals = (m) => (hasColl ? [m.production, m.collections] : [m.production]);
  return figure({
    id, title: hasColl ? '13-month trend: production and collections' : '13-month trend: gross production', series,
    wide: columnChart({ title: 'Gross production and collections by month', items: trend.map((m, i) => ({ label: i === 0 || m.short === 'Jan' ? `${m.short} ${m.from.slice(2, 4)}` : m.short, values: vals(m), highlight: i === trend.length - 1 })), series }),
    narrow: barChart({ width: 360, labelWidth: 64, valueWidth: 64, title: 'Gross production and collections by month', items: trend.slice().reverse().map((m) => ({ label: `${m.short} ${m.from.slice(2, 4)}`, values: vals(m) })), series }),
    table: table(['Month', 'Gross production', 'Change', 'Collections', 'Patient', 'Insurance', 'Collected ÷ gross'], trend.map((m, i) => [esc(m.label) + (m.to < P.monthEnd(m.from) ? ' <span class="tdc-muted">(so far)</span>' : ''), money(m.production), i === 0 ? '—' : chg(m.production, trend[i - 1].production), money(m.collections), money(m.patient), money(m.insurance), m.production && m.collections !== null ? pct(m.collections / m.production) : '—']), { numCols: [1, 2, 3, 4, 5, 6] }),
    note: 'The last month (outlined) is this month so far. Collections are patient plus insurance payments, by payment date.',
  });
}

// ------------------------------------------------------------------ Practice health (Ryan, 2026-12-11)

/** A small 12-month line. Decorative: the row's text says the same. */
function sparkline(values) {
  const pts = (values || []).map((v, i) => [i, v]).filter(([, v]) => v !== null && v !== undefined && !Number.isNaN(v));
  if (pts.length < 3) return '<span class="pn-spark pn-spark-none" aria-hidden="true"></span>';
  const W2 = 120; const H2 = 28; const n = values.length - 1 || 1;
  const vs = pts.map(([, v]) => v); const lo = Math.min(...vs); const hi = Math.max(...vs); const rng = hi - lo || 1;
  const xy = pts.map(([i, v]) => [(i / n) * (W2 - 6) + 3, H2 - 3 - ((v - lo) / rng) * (H2 - 6)]);
  const d = xy.map(([x, y], k) => `${k ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const [lx, ly] = xy[xy.length - 1];
  return `<svg class="pn-spark" viewBox="0 0 ${W2} ${H2}" width="${W2}" height="${H2}" aria-hidden="true" focusable="false"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.6" fill="currentColor"/></svg>`;
}

/** Where the value sits against the healthy range (shaded). */
function rangeBar(v) {
  if (v.value === null || v.value === undefined) return '<span class="pn-rbar" aria-hidden="true"></span>';
  // Scale so the healthy zone is easy to see: rates with only a floor zoom in around it.
  let min = 0; let max;
  if (v.fmt === 'pct' && (v.hi === null || v.hi === undefined)) { max = 1; min = Math.max(0, Math.floor((Math.min(v.value, v.lo) - 0.15) * 20) / 20); }
  else if (v.fmt === 'pct') max = Math.max(v.hi * 1.6, v.value * 1.15);
  else if (v.fmt === 'growth') { min = -0.2; max = 0.2; }
  else max = Math.max((v.lo || v.hi || 1) * 2, v.value * 1.15);
  const pos = (x) => `${Math.max(0, Math.min(100, ((x - min) / (max - min)) * 100)).toFixed(1)}%`;
  const zl = v.lo === null || v.lo === undefined ? 0 : parseFloat(pos(v.lo));
  const zh = v.hi === null || v.hi === undefined ? 100 : parseFloat(pos(v.hi));
  return `<span class="pn-rbar" aria-hidden="true"><span class="pn-rbar-zone" style="left:${zl}%;width:${Math.max(0, zh - zl)}%"></span><span class="pn-rbar-dot" data-status="${v.status}" style="left:${pos(Math.max(min, Math.min(max, v.value)))}"></span></span>`;
}

function healthSection(vitals, moves, who) {
  if (!vitals) return '';
  const H = require('./health');
  const b = esc(who.base || '');
  const rows = vitals.map((v) => {
    const val = v.value === null || v.value === undefined ? (v.why ? (SHORT_WHY[v.why] || 'Not responding') : '—') : H.fmtV(v.value, v.fmt);
    const cmpBits = [];
    if (v.prev !== null && v.prev !== undefined && v.value !== null && v.value !== undefined) cmpBits.push(`${v.prevName || '90 days before'} ${H.fmtV(v.prev, v.fmt)}`);
    if (v.ly !== null && v.ly !== undefined && v.value !== null && v.value !== undefined) cmpBits.push(`a year ago ${H.fmtV(v.ly, v.fmt)}`);
    if (v.detail) cmpBits.push(`${count(v.detail.then)} → ${count(v.detail.now)} patients`);
    const label = `${v.label}: ${val}. ${v.word}. Healthy: ${v.range}.`;
    return `<li class="pn-vital" data-status="${v.status}">
  <a class="pn-vital-name" href="${b}${esc(v.href)}" aria-label="${esc(label)}">${esc(v.label)}${v.owner ? ' <span class="tdc-muted">· owner</span>' : ''}</a>
  <span class="pn-vital-value pn-num">${esc(val)}</span>
  ${rangeBar(v)}
  <span class="tdc-badge" data-status="${v.status}">${esc(v.word)}</span>
  ${sparkline(v.spark)}
  <span class="pn-vital-sub">${v.source === 'goal' ? 'Your goal' : 'Healthy'}: ${esc(v.range)}${cmpBits.length ? ` · ${esc(cmpBits.join(' · '))}` : ''}</span>
</li>`;
  }).join('');
  const changed = moves && moves.length
    ? `<div class="pn-changes"><strong>What changed</strong><ul>${moves.map((m) => `<li><span class="pn-dot-${m.good ? 'good' : 'bad'}" aria-hidden="true"></span>${esc(m.text)} <span class="tdc-muted">(${m.good ? 'better' : 'worse'})</span>.</li>`).join('')}</ul></div>`
    : '';
  return `<h2 class="tdc-section-title">Practice health <span class="tdc-muted">· last 90 days</span></h2>
${changed}
<ul class="pn-vitals" aria-label="Practice health, last 90 days">${rows}</ul>
<p class="pn-note">The vital signs dental practice advisers watch most, against a healthy range (shaded). Lines show the last 12 months where Open Dental gives them by month. Tap a sign for its page.</p>`;
}

// ------------------------------------------------------------------ Monthly goal

/**
 * This month's goal (Ryan, 2026-12-02): a bar of produced so far, then scheduled from
 * tomorrow, against the goal; "projected x% of goal"; doctor and hygiene rows.
 * The goal is Open Dental's hourly provider goals × scheduled hours, as on the Daysheet.
 */
function goalCard(goal, monthName) {
  const head = `<h2 class="tdc-section-title"><span data-icon="chart"></span>${esc(monthName)} goal</h2>`;
  if (!goal.ok) return `${head}<section class="pn-kpis">${kpi({ label: `${monthName} goal`, value: null, why: goal.why }, null)}</section>`;
  const t = goal.total;
  if (!(t.goal > 0)) {
    return `${head}${emptyCard('No goal set in Open Dental', 'The goal comes from each provider\'s hourly production goal (Open Dental: Lists → Providers → the provider → Hourly production goal) times their scheduled hours, the same as the Daysheet.')}`;
  }
  const max = Math.max(t.goal, t.projected) || 1;
  const w = (x) => `${Math.max(0, Math.min(100, (x / max) * 100)).toFixed(1)}%`;
  // Never red (plan item 5): an unbooked month is worth a look, not an emergency.
  const status = t.pct >= 1 ? 'ok' : 'warn';
  const word = t.pct >= 1 ? 'On track' : t.pct >= 0.9 ? 'Close' : 'Short';
  const label = `${monthName}: produced ${money(t.produced)} and scheduled ${money(t.scheduled)} against a goal of ${money(t.goal)}; projected ${pct(t.pct, 0)} of goal.`;
  const row = (name, x) => (x.goal > 0 || x.projected > 0
    ? `<tr><th scope="row">${esc(name)}</th><td class="pn-n">${money(x.produced)}</td><td class="pn-n">${money(x.scheduled)}</td><td class="pn-n">${money(x.projected)}</td><td class="pn-n">${x.goal > 0 ? money(x.goal) : '—'}</td><td class="pn-n">${x.pct === null ? '—' : pct(x.pct, 0)}</td></tr>` : '');
  const short = t.goal - t.projected;
  return `${head}
<section class="pn-goal" aria-label="${esc(monthName)} goal">
  <div class="pn-goal-top">
    <p class="pn-kpi-value"><span class="pn-num">${pct(t.pct, 0)}</span> <span class="pn-goal-of">of goal, projected</span></p>
    <span class="tdc-badge" data-status="${status}">${word}</span>
  </div>
  <div class="pn-goalbar" role="img" aria-label="${esc(label)}">
    <span class="pn-goal-done" style="width:${w(t.produced)}"></span><span class="pn-goal-sched" style="width:${w(t.scheduled)}"></span>
    <span class="pn-goal-mark" style="left:${w(t.goal)}"></span>
  </div>
  <p class="pn-goal-legend"><span><i class="pn-key pn-goal-done"></i>Produced <span class="pn-num">${money(t.produced)}</span></span><span><i class="pn-key pn-goal-sched"></i>Scheduled <span class="pn-num">${money(t.scheduled)}</span></span><span><i class="pn-key pn-goal-markkey"></i>Goal <span class="pn-num">${money(t.goal)}</span></span></p>
  <p class="pn-kpi-sub">${short > 0
    ? `<span class="pn-num">${money(short)}</span> more to schedule to reach the goal.${t.neededPerDay !== null ? ` To get there, the <span class="pn-num">${count(goal.doctorDaysLeft)}</span> doctor day${goal.doctorDaysLeft === 1 ? '' : 's'} left need to average <span class="pn-num">${money(t.neededPerDay)}</span> each, including what's already on them.` : ''}`
    : `<span class="pn-num">${money(-short)}</span> over the goal with what's produced and scheduled.`} ${goal.producedOk ? '' : 'Production so far isn\'t available, so this counts scheduled work only.'}</p>
  <div class="tdc-table-wrap" tabindex="0" role="region" aria-label="${esc(monthName)} goal by doctor and hygiene"><table class="tdc-table pn-table"><thead><tr><th scope="col"></th><th scope="col" class="pn-n">Produced</th><th scope="col" class="pn-n">Scheduled</th><th scope="col" class="pn-n">Projected</th><th scope="col" class="pn-n">Goal</th><th scope="col" class="pn-n">Of goal</th></tr></thead>
  <tbody>${row('Doctors', goal.doctor)}${row('Hygiene', goal.hygiene)}</tbody></table></div>
  <p class="pn-note">The goal is each provider's hourly goal in Open Dental times their scheduled hours, as on the Daysheet. Scheduled counts from tomorrow.</p>
</section>`;
}

/** Production (or collections) per hour clocked in Open Dental's time clock. */
function perHourCard(label, values, hours, range, why) {
  const per = (v, h) => (v === null || v === undefined || !h || !h.ok || !(h.hours > 0) ? null : v / h.hours);
  if (!hours.cur || !hours.cur.ok) return kpi({ label, value: null, why: (hours.cur && hours.cur.why) || 'down' }, null);
  if (!(hours.cur.hours > 0)) return kpi({ label, value: null, why: 'none', sub: 'No time-clock hours in these dates' }, null);
  return kpi({ label, icon: 'clock', value: per(values.cur, hours.cur), prev: per(values.prev, hours.prev), ly: hours.ly ? per(values.ly, hours.ly) : undefined, why,
    sub: `<span class="pn-num">${Math.round(hours.cur.hours).toLocaleString('en-US')}</span> staff hours clocked in Open Dental` }, range);
}

// ------------------------------------------------------------------ Per doctor day

/** The "Per doctor day" card (At a glance and the Per doctor day page). */
function perDayCard(wd, range, who, big = false) {
  if (!wd.ok) return kpi({ label: 'Production per doctor day', value: null, why: wd.why }, null);
  const c = wd.cur;
  const sub = `<span class="pn-num">${count(c.doctorDays)}</span> doctor day${c.doctorDays === 1 ? '' : 's'}${c.hygieneDays ? ` · <span class="pn-num">${count(c.hygieneDays)}</span> hygiene-only` : ''}`;
  return kpi({ label: 'Production per doctor day', icon: 'pulse', big, value: c.perDoctorDay, prev: wd.prev.perDoctorDay, ly: wd.ly ? wd.ly.perDoctorDay : undefined, why: c.doctorDays ? undefined : 'none', sub }, range);
}

function perDayPage({ who, range, wd, days, today }) {
  const why = wd.ok ? null : { production_by_day: wd.why };
  if (!wd.ok) {
    const body = `${pagehead('pulse', 'Per doctor day', range.cur.label, '')}${picker(range)}${missingCallout(why)}${naFigure('Production per doctor day', wd.why)}`;
    return layout({ who, title: 'Per doctor day', current: '/per-day', range, body });
  }
  const c = wd.cur;
  const cards = [
    perDayCard(wd, range, who, true),
    kpi({ label: 'Doctor days', icon: 'calendar', fmt: count, value: c.doctorDays, prev: wd.prev.doctorDays, ly: wd.ly ? wd.ly.doctorDays : undefined, sub: `<span class="pn-num">${money(c.doctorProduction)}</span> produced on them` }, range),
    kpi({ label: 'Production per hygiene-only day', value: c.perHygieneDay, prev: wd.prev.perHygieneDay, ly: wd.ly ? wd.ly.perHygieneDay : undefined, why: 'none', sub: c.hygieneDays ? `<span class="pn-num">${count(c.hygieneDays)}</span> hygiene-only day${c.hygieneDays === 1 ? '' : 's'}` : 'No hygiene-only days in these dates' }, range),
  ];
  const yoy = [{ name: 'This year', cls: 'pn-s1' }, { name: 'A year earlier', cls: 'pn-s2' }];

  // By month: the last 12 months, each against the same month a year earlier.
  const months = W.monthsYoY(today).map((m) => ({ ...m, now: W.summarize(days, m.from, m.to), then: W.summarize(days, m.lyFrom, m.lyTo) }));
  const monthFig = figure({
    id: 'pd-month', title: 'By month, against a year earlier', series: yoy,
    wide: columnChart({ title: 'Production per doctor day by month', items: months.map((m, i) => ({ label: i === 0 || m.short === 'Jan' ? `${m.short} ${m.from.slice(2, 4)}` : m.short, values: [m.now.perDoctorDay, m.then.perDoctorDay], highlight: i === months.length - 1 })), series: yoy }),
    narrow: barChart({ width: 360, labelWidth: 64, valueWidth: 64, title: 'Production per doctor day by month', items: months.slice().reverse().map((m) => ({ label: `${m.short} ${m.from.slice(2, 4)}`, values: [m.now.perDoctorDay, m.then.perDoctorDay] })), series: yoy }),
    table: table(['Month', 'Doctor days', 'Per doctor day', 'A year earlier', 'Change', 'Hygiene-only days', 'Per hygiene-only day'],
      months.map((m) => [esc(m.label) + (m.to < P.monthEnd(m.from) ? ' <span class="tdc-muted">(so far)</span>' : ''), count(m.now.doctorDays), money(m.now.perDoctorDay), m.then.doctorDays ? `${money(m.then.perDoctorDay)} <span class="tdc-muted">(${count(m.then.doctorDays)} days)</span>` : '—', chg(m.now.perDoctorDay, m.then.perDoctorDay), count(m.now.hygieneDays), money(m.now.perHygieneDay)]),
      { numCols: [1, 2, 3, 4, 5, 6] }),
    note: 'This month so far is compared with the same dates a year earlier. The last bar (outlined) is this month.',
  });

  // By week, for the dates picked, against the same week a year earlier (52 weeks back).
  const wks = W.weeks(range.cur.from, range.cur.to).map((w) => ({ ...w, now: W.summarize(days, w.from, w.to), then: W.summarize(days, w.lyFrom, w.lyTo) }))
    .filter((w) => w.now.doctorDays || (w.then.doctorDays && w.to < today)); // skip empty weeks and weeks still to come
  const weekFig = figure({
    id: 'pd-week', title: 'By week, against the same week a year earlier', series: yoy,
    wide: columnChart({ title: 'Production per doctor day by week', items: wks.map((w) => ({ label: `Wk ${w.week}`, values: [w.now.perDoctorDay, w.then.perDoctorDay] })), series: yoy }),
    narrow: barChart({ width: 360, labelWidth: 96, valueWidth: 64, title: 'Production per doctor day by week', items: wks.slice().reverse().map((w) => ({ label: `Week ${w.week}`, sub: dayShort(w.from), values: [w.now.perDoctorDay, w.then.perDoctorDay] })), series: yoy }),
    table: table(['Week', 'Doctor days', 'Per doctor day', 'Same week a year earlier', 'Change'],
      wks.map((w) => [`Week ${w.week} <span class="tdc-muted">${esc(dayShort(w.from))}</span>`, count(w.now.doctorDays), money(w.now.perDoctorDay), w.then.doctorDays ? `${money(w.then.perDoctorDay)} <span class="tdc-muted">(${count(w.then.doctorDays)} days, from ${esc(dayShort(w.lyFrom))})</span>` : '—', chg(w.now.perDoctorDay, w.then.perDoctorDay)]),
      { numCols: [1, 2, 3, 4] }),
    note: 'A year earlier means 52 weeks back, so weekdays and week numbers line up (Thanksgiving week against Thanksgiving week).',
  });

  // By weekday, for the dates picked, against the same dates 52 weeks back.
  const wdNow = W.byWeekday(days, range.cur.from, range.cur.to);
  const wdThen = W.byWeekday(days, P.addDays(range.cur.from, -364), P.addDays(range.cur.to, -364));
  const rows = wdNow.map((d, i) => ({ ...d, then: wdThen[i] })).filter((d) => d.doctorDays || d.then.doctorDays);
  const dayFig = rows.length ? figure({
    id: 'pd-weekday', title: 'By weekday', series: yoy,
    wide: barChart({ title: 'Production per doctor day by weekday', items: rows.map((d) => ({ label: d.name, sub: `${d.doctorDays} doctor day${d.doctorDays === 1 ? '' : 's'}`, values: [d.perDoctorDay, d.then.perDoctorDay] })), series: yoy }),
    narrow: barChart({ width: 360, labelWidth: 104, valueWidth: 64, title: 'Production per doctor day by weekday', items: rows.map((d) => ({ label: d.name, sub: `${d.doctorDays} days`, values: [d.perDoctorDay, d.then.perDoctorDay] })), series: yoy }),
    table: table(['Weekday', 'Doctor days', 'Per doctor day', 'A year earlier', 'Change'], rows.map((d) => [esc(d.name), count(d.doctorDays), money(d.perDoctorDay), d.then.doctorDays ? money(d.then.perDoctorDay) : '—', chg(d.perDoctorDay, d.then.perDoctorDay)]), { numCols: [1, 2, 3, 4] }),
  }) : '';

  const body = `${pagehead('pulse', 'Per doctor day', range.cur.label, 'Production on the days a doctor worked, divided by those days. Hygiene-only days are counted separately. Compared with the period before and with a year earlier.')}
${picker(range)}
<section class="pn-kpis" aria-label="Key numbers">${cards.join('')}</section>
${monthFig}
${weekFig}
${dayFig}
<p class="pn-note">A <strong>doctor day</strong> is a day any provider not marked as a hygienist in Open Dental (Lists → Providers → "Is Secondary Provider (Hygienist)") completed production. Days with only hygienists' production are <strong>hygiene-only days</strong>.</p>`;
  return layout({ who, title: 'Per doctor day', current: '/per-day', range, body });
}

// ------------------------------------------------------------------ Production

function productionPage({ who, range, cmp, provs, prevProvs, days, codes, counts, acc = null }) {
  const c = cmp.cur;
  const avg = c.gross !== null && c.procCount ? c.gross / c.procCount : null;
  const pAvg = cmp.prev.gross !== null && cmp.prev.procCount ? cmp.prev.gross / cmp.prev.procCount : null;
  const lAvg = cmp.ly && cmp.ly.gross !== null && cmp.ly.procCount ? cmp.ly.gross / cmp.ly.procCount : (cmp.ly ? null : undefined);
  const cards = [
    kpi(trio(cmp, 'gross', { label: 'Gross production', icon: 'tooth', big: true, why: whyFor(c, ['production_by_provider']) }), range),
    kpi(trio(cmp, 'net', { label: 'Net production', big: true, why: whyFor(c, ['production_by_provider', 'adjustments_by_provider', 'writeoffs_by_provider']) }), range),
    kpi(trio(cmp, 'procCount', { label: 'Procedures completed', fmt: count, why: whyFor(c, ['production_by_provider']) }), range),
    kpi({ label: 'Average per procedure', value: avg, prev: pAvg, ly: lAvg, why: whyFor(c, ['production_by_provider']) }, range),
    kpi(trio(cmp, 'writeoffs', { label: 'Write-offs', goodWhenUp: false, why: whyFor(c, ['writeoffs_by_provider']) }), range),
    kpi(trio(cmp, 'adjustments', { label: 'Adjustments', why: whyFor(c, ['adjustments_by_provider']), sub: 'Discounts are negative' }), range),
  ];

  // By provider
  let provFig;
  if (!c.raw.prod.ok) provFig = naFigure('By provider', c.why.production_by_provider);
  else if (!provs.length) provFig = `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">By provider</span></div>${emptyCard('No completed procedures', 'Nothing was completed in these dates.')}</section>`;
  else {
    const prevMap = new Map(prevProvs.map((p) => [p.provNum, p]));
    const colours = provColours(provs, who.prov);
    const items = provs.map((p) => ({ label: p.abbr, sub: p.name, values: [p.gross], dot: colours.get(p.provNum) }));
    provFig = figure({
      id: 'by-provider', title: 'By provider',
      wide: barChart({ title: 'Gross production by provider', items, series: [{ name: 'Gross production', cls: 'pn-s1' }] }),
      narrow: barChart({ width: 360, labelWidth: 120, valueWidth: 70, title: 'Gross production by provider', items, series: [{ name: 'Gross production', cls: 'pn-s1' }] }),
      table: table(['Provider', 'Gross', 'Adjustments', 'Write-offs', 'Net', 'Procedures', `Gross, ${range.prev.short}`, 'Change'],
        provs.map((p) => [provCell(p, colours), money(p.gross), money(p.adjustments), money(p.writeoffs), money(p.net), count(p.procs), prevMap.has(p.provNum) ? money(prevMap.get(p.provNum).gross) : money(0), chg(p.gross, prevMap.has(p.provNum) ? prevMap.get(p.provNum).gross : 0)]),
        { numCols: [1, 2, 3, 4, 5, 6, 7], foot: ['Total', money(c.gross), money(c.adjustments), money(c.writeoffs), money(c.net), count(c.procCount), money(cmp.prev.gross), chg(c.gross, cmp.prev.gross)] }),
      note: c.raw.adj.ok && c.raw.wo.ok ? '' : 'Net is shown once adjustments and write-offs are available.',
    });
  }

  // By day / week / month
  let dayFig;
  if (!days.ok) dayFig = naFigure('By day', days.why);
  else {
    const unit = days.buckets[0] ? days.buckets[0].unit : 'day';
    const title = { day: 'By day', week: 'By week', month: 'By month' }[unit];
    const lab = (b) => (unit === 'day' ? dayShort(b.from) : unit === 'week' ? `Week of ${dayShort(b.from)}` : b.label);
    const shown = days.buckets.filter((b) => unit !== 'day' || b.amount > 0 || ![0, 6].includes(new Date(`${b.from}T12:00:00Z`).getUTCDay()));
    const max = Math.max(...shown.map((b) => b.amount));
    dayFig = figure({
      id: 'by-day', title,
      wide: columnChart({ title: `Gross production ${title.toLowerCase()}`, items: shown.map((b) => ({ label: unit === 'day' ? b.label.replace(/^[A-Z][a-z]{2} /, '') : b.label, values: [b.amount], highlight: b.amount === max && max > 0 })), series: [{ name: 'Gross production', cls: 'pn-s1' }] }),
      narrow: barChart({ width: 360, labelWidth: 96, valueWidth: 64, title: `Gross production ${title.toLowerCase()}`, items: shown.filter((b) => b.amount > 0).map((b) => ({ label: unit === 'day' ? dayShort(b.from) : b.label, values: [b.amount] })), series: [{ name: 'Gross production', cls: 'pn-s1' }] }),
      table: table([unit === 'day' ? 'Day' : unit === 'week' ? 'Week' : 'Month', 'Gross production', 'Procedures'], shown.map((b) => [esc(lab(b)), money(b.amount), count(b.procs)]), { numCols: [1, 2], foot: ['Total', money(shown.reduce((s, b) => s + b.amount, 0)), count(shown.reduce((s, b) => s + b.procs, 0))] }),
      note: unit === 'day' ? 'Weekends with nothing completed are left out. The busiest day is outlined.' : `Long ranges are grouped by ${unit}.`,
    });
  }

  // By procedure code
  let codeFig;
  if (!codes.ok) codeFig = naFigure('By procedure code', codes.why);
  else if (!codes.rows.length) codeFig = `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">By procedure code</span></div>${emptyCard('No completed procedures', 'Nothing was completed in these dates.')}</section>`;
  else {
    const total = c.gross || codes.rows.reduce((s, r) => s + r.amount, 0);
    const top = codes.rows.slice(0, 12);
    codeFig = figure({
      id: 'by-code', title: 'By procedure code (top 25)',
      wide: barChart({ title: 'Production by procedure code', labelWidth: 260, items: top.map((r) => ({ label: r.code, sub: trunc(r.descript, 30), values: [r.amount] })), series: [{ name: 'Production', cls: 'pn-s1' }] }),
      narrow: barChart({ width: 360, labelWidth: 132, valueWidth: 64, title: 'Production by procedure code', items: top.map((r) => ({ label: r.code, sub: trunc(r.descript, 18), values: [r.amount] })), series: [{ name: 'Production', cls: 'pn-s1' }] }),
      table: table(['Code', 'Description', 'Count', 'Production', 'Share'], codes.rows.map((r) => [`<span class="pn-num">${esc(r.code)}</span>`, esc(r.descript), count(r.qty), money(r.amount), total ? pct(r.amount / total) : '—']), { numCols: [2, 3, 4] }),
      note: 'The chart shows the top 12; the table shows the top 25.',
    });
  }

  // Procedure counts for the codes Ryan watches (setting COUNT_CODES).
  let countsSec = '';
  if (counts && (counts.rows || []).length) {
    countsSec = `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">Procedures I watch</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Procedures I watch table">${table(['Code', 'Description', 'Count', range.prev.short, 'Change'], counts.rows.map((r) => [`<span class="pn-num">${esc(r.code)}</span>`, esc(r.descript || ''), count(r.qty), r.prev === null ? '—' : count(r.prev), r.prev === null ? '—' : chg(r.qty, r.prev, true, count)]), { numCols: [2, 3, 4] })}</div><p class="pn-note">Codes come from the COUNT_CODES setting.</p></section>`;
  } else if (counts && !counts.ok) countsSec = naFigure('Procedures I watch', counts.why);

  const body = `${pagehead('tooth', 'Production', range.cur.label, 'Completed procedures by provider, by day and by procedure code. Net production is gross less adjustments and write-offs.')}
${picker(range)}
${missingCallout(mergeWhy(c.why, days.ok ? null : { production_by_day: days.why }, codes.ok ? null : { production_by_code: codes.why }, counts && !counts.ok ? { procedure_counts: counts.why } : null))}
<section class="pn-kpis" aria-label="Key numbers">${cards.join('')}</section>
${provFig}
${dayFig}
${acc ? acceptanceSection(acc, range, who) : ''}
${codeFig}
${countsSec}`;
  return layout({ who, title: 'Production', current: '/production', range, body });
}
// Provider colours (CONTRACT §3 prov, DESIGN.md §2): from Dashboard → Settings → Providers;
// a provider without one gets the next unused colour, in order.
const PROV_COLOURS = ['blue', 'teal', 'purple', 'magenta', 'brown', 'slate'];
function provColours(provs, prov) {
  const set = prov || {};
  const used = new Set(Object.values(set));
  const free = PROV_COLOURS.filter((c) => !used.has(c));
  const out = new Map(); let k = 0;
  for (const p of provs) {
    if (set[p.provNum]) out.set(p.provNum, set[p.provNum]);
    else out.set(p.provNum, (free.length ? free : PROV_COLOURS)[k++ % (free.length || PROV_COLOURS.length)]);
  }
  return out;
}
function provCell(p, colours) {
  const c = colours.get(p.provNum);
  return `${c ? `<span class="tdc-prov-swatch" style="background:var(--tdc-prov-${c})" aria-hidden="true"></span> ` : ''}${esc(p.abbr)} <span class="tdc-muted">${esc(p.name)}</span>`;
}
function trunc(s, n) { s = String(s || ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s; }

// ------------------------------------------------------------------ Hygiene
// Ryan, 2026-12-02: hygiene production broken down so it can be compared per
// hygienist, per visit and per day, with the add-ons a hygiene visit usually has.

const CODE_NAMES = {
  D1110: 'Adult prophy', D1120: 'Child prophy', D4346: 'Scaling with inflammation', D4910: 'Perio maintenance',
  D4341: 'SRP, 4+ teeth per quadrant', D4342: 'SRP, 1–3 teeth per quadrant', D1206: 'Fluoride varnish', D1208: 'Fluoride',
  D0120: 'Periodic exam', D0150: 'Comprehensive exam', D0180: 'Comprehensive perio exam',
  D0272: 'Bitewings, 2', D0273: 'Bitewings, 3', D0274: 'Bitewings, 4', D1351: 'Sealant',
};

function hygienePage({ who, range, hy, rc = null, sc = null }) {
  if (!hy.ok) {
    const body = `${pagehead('spark', 'Hygiene', range.cur.label, '')}${picker(range)}${missingCallout({ production_by_provider: hy.why })}${naFigure('Hygiene production', hy.why)}`;
    return layout({ who, title: 'Hygiene', current: '/hygiene', range, body });
  }
  const c = hy.cur;
  const cmp = { cur: c, prev: hy.prev || {}, ly: hy.ly };
  const cw = c.countsOk ? null : c.countsWhy;
  const visitsSub = c.visits === null ? '' : `<span class="pn-num">${count(c.visits)}</span> hygiene visit${c.visits === 1 ? '' : 's'} (prophy, D4346 or perio maintenance)`;
  const ratio = (x) => (x === null || x === undefined ? null : x);
  const cards = [
    kpi(trio(cmp, 'gross', { label: 'Hygiene production', icon: 'spark', big: true, why: 'down', meter: c.share === null ? undefined : Math.min(c.share, 1), meterStatus: c.share === null ? 'new' : c.share >= tg(who).hygShareLow && c.share <= tg(who).hygShareHigh ? 'ok' : 'warn', sub: c.share === null ? '' : `<span class="pn-num">${pct(c.share)}</span> of the office's <span class="pn-num">${money(c.office)}</span>${typical(pctRange(tg(who).hygShareLow, tg(who).hygShareHigh))}` }), range),
    kpi(trio(cmp, 'perVisit', { label: 'Production per hygiene visit', why: cw || 'none', sub: visitsSub }), range),
    kpi(trio(cmp, 'perHygienistDay', { label: 'Production per hygienist day', why: 'none', sub: c.hygienistDays ? `<span class="pn-num">${count(c.hygienistDays)}</span> hygienist day${c.hygienistDays === 1 ? '' : 's'} worked` : 'No hygienist production in these dates' }), range),
    kpi(trio(cmp, 'perio', { label: 'Perio visits', fmt: pct, diffFmt: points, points: true, value: ratio(c.perio), why: cw || 'none', sub: c.perioVisits === null ? '' : `<span class="pn-num">${count(c.perioVisits)}</span> perio maintenance or D4346 · <span class="pn-num">${count(c.srpQuads)}</span> SRP quadrants` }), range),
    kpi(trio(cmp, 'fluoride', { label: 'Fluoride per visit', fmt: pct, diffFmt: points, points: true, why: cw || 'none', sub: 'Fluoride ÷ hygiene visits' }), range),
    kpi(trio(cmp, 'exams', { label: 'Exams per visit', fmt: pct, diffFmt: points, points: true, why: cw || 'none', sub: 'Periodic, comprehensive or perio exams ÷ hygiene visits' }), range),
  ];

  // Recall and reappointment (opendental-claude recall_totals, reappointment_rate)
  let recallCards = '';
  if (rc) {
    const r = rc.reap;
    const reap = !rc.reapOk ? kpi({ label: 'Reappointed', value: null, why: rc.reapWhy }, null)
      : kpi({ label: 'Reappointed', icon: 'calendar', big: false, fmt: pct, diffFmt: points, points: true, value: r.cur ? r.cur.rate : null, prev: r.prev ? r.prev.rate : null, ly: r.ly ? r.ly.rate : undefined, why: 'none',
        sub: r.cur ? `<span class="pn-num">${count(r.cur.reappointed)}</span> of <span class="pn-num">${count(r.cur.visits)}</span> hygiene patients left with their next hygiene visit booked` : '' }, range);
    const due = !rc.totalsOk ? kpi({ label: 'Due, no appointment', value: null, why: rc.totalsWhy }, null)
      : kpi({ label: 'Due, no appointment', icon: 'alert', fmt: count, value: rc.dueNotBooked,
        sub: `<span class="pn-num">${count(rc.due)}</span> due or overdue · <span class="pn-num">${count(rc.over6)}</span> more than 6 months overdue · as of today` }, null);
    const booked = !rc.totalsOk ? '' : kpi({ label: 'Recall patients booked ahead', icon: 'check', fmt: pct, value: rc.bookedShare, meter: rc.bookedShare === null ? undefined : rc.bookedShare,
      meterStatus: rc.bookedShare === null ? 'new' : rc.bookedShare >= 0.8 ? 'ok' : rc.bookedShare >= 0.6 ? 'warn' : 'alert',
      sub: `<span class="pn-num">${count(rc.booked)}</span> of <span class="pn-num">${count(rc.withRecall)}</span> recall patients have a future appointment · as of today` }, null);
    recallCards = `${hygCostCard(hy, sc, who, range)}<h2 class="tdc-section-title">Recall and reappointment</h2><section class="pn-kpis" aria-label="Recall and reappointment">${reap}${due}${booked}</section>`;
  }

  // By hygienist
  let peopleFig;
  if (!hy.hygienists) peopleFig = `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">By hygienist</span></div>${emptyCard('No hygienists in Open Dental', 'A provider counts as a hygienist when "Is Secondary (hygienist)" is ticked in Open Dental\'s provider setup.')}</section>`;
  else {
    const colours = provColours(hy.people, who.prov);
    const items = hy.people.map((p) => ({ label: p.abbr, sub: p.name, values: [p.perDay], dot: colours.get(p.provNum) }));
    const ser = [{ name: 'Production per day worked', cls: 'pn-s1' }];
    peopleFig = figure({
      id: 'by-hygienist', title: 'By hygienist',
      wide: barChart({ title: 'Production per day worked, by hygienist', items, series: ser }),
      narrow: barChart({ width: 360, labelWidth: 120, valueWidth: 70, title: 'Production per day worked, by hygienist', items, series: ser }),
      table: table(['Hygienist', 'Production', 'Days worked', 'Per day'],
        hy.people.map((p) => [provCell(p, colours), p.gross === null ? '—' : money(p.gross), p.days === null ? '—' : count(p.days), p.perDay === null ? '—' : money(p.perDay)]),
        { numCols: [1, 2, 3], foot: ['All hygienists', money(c.gross), count(c.hygienistDays), c.perHygienistDay === null ? '—' : money(c.perHygienistDay)] }),
      note: 'A day worked is a day the hygienist completed production. Exams are usually credited to the doctor, so they are not in hygiene production.',
    });
  }

  // Procedures
  let codesFig;
  if (!c.countsOk) codesFig = naFigure('Hygiene procedures', c.countsWhy);
  else {
    const prevQ = new Map(((hy.prev && hy.prev.byCode) || []).map((r) => [r.code, r.qty]));
    const rows = c.byCode.filter((r) => r.qty || prevQ.get(r.code));
    codesFig = rows.length
      ? `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">Hygiene procedures</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Hygiene procedures table">${table(['Code', 'Procedure', 'Count', range.prev.short, 'Change'], rows.map((r) => [`<span class="pn-num">${esc(r.code)}</span>`, esc(CODE_NAMES[r.code] || ''), count(r.qty), prevQ.has(r.code) && prevQ.get(r.code) !== null ? count(prevQ.get(r.code)) : '—', prevQ.has(r.code) && prevQ.get(r.code) !== null ? chg(r.qty, prevQ.get(r.code), true, count) : '—']), { numCols: [2, 3, 4] })}</div><p class="pn-note">Counts are for the whole office, whoever did them.</p></section>`
      : `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">Hygiene procedures</span></div>${emptyCard('None in these dates', 'No hygiene procedures were completed in these dates.')}</section>`;
  }

  const body = `${pagehead('spark', 'Hygiene', range.cur.label, 'What the hygienists produce, per visit and per day, and how often visits include perio care, fluoride and an exam.')}
${picker(range)}
<section class="pn-kpis" aria-label="Key numbers">${cards.join('')}</section>
${recallCards}
${peopleFig}
${codesFig}`;
  return layout({ who, title: 'Hygiene', current: '/hygiene', range, body });
}

// ------------------------------------------------------------------ Collections

function collectionsPage({ who, range, cmp, provs, trend = [], hours = null }) {
  const c = cmp.cur;
  const cards = [
    kpi(trio(cmp, 'collections', { label: 'Collections', icon: 'dollar', big: true, why: whyFor(c, ['patient_payments_by_provider', 'insurance_payments_by_provider']) }), range),
    kpi(trio(cmp, 'rate', { label: 'Collection rate', big: true, fmt: (x) => pct(x), why: c.net !== null && c.collections !== null ? 'no_net' : whyFor(c, ['patient_payments_by_provider', 'insurance_payments_by_provider', 'adjustments_by_provider', 'writeoffs_by_provider']), meter: c.rate === null ? undefined : Math.min(c.rate, 1), meterStatus: rateStatus(c.rate, tg(who).collectionRate), sub: `${c.rate !== null ? `<span class="pn-num">${money(c.collections)}</span> ÷ <span class="pn-num">${money(c.net)}</span> net production` : 'Collections ÷ net production'}${goalMark(`${pct(tg(who).collectionRate)}`)}` }), range),
    kpi(trio(cmp, 'patient', { label: 'Patient payments', why: whyFor(c, ['patient_payments_by_provider']) }), range),
    kpi(trio(cmp, 'insurance', { label: 'Insurance payments', why: whyFor(c, ['insurance_payments_by_provider']) }), range),
    ...(hours ? [perHourCard('Collections per staff hour', { cur: c.collections, prev: cmp.prev && cmp.prev.collections, ly: cmp.ly && cmp.ly.collections }, hours, range)] : []),
  ];
  const series = [{ name: 'Patient payments', cls: 'pn-s3' }, { name: 'Insurance payments', cls: 'pn-s2' }];
  let provFig;
  if (!c.raw.pat.ok && !c.raw.ins.ok) provFig = naFigure('By provider', whyFor(c, ['patient_payments_by_provider', 'insurance_payments_by_provider']));
  else {
    const list = provs.filter((p) => p.patient || p.insurance || p.net);
    const colours = provColours(list, who.prov);
    const items = list.map((p) => ({ label: p.abbr, sub: p.name, values: [c.raw.pat.ok ? p.patient : null, c.raw.ins.ok ? p.insurance : null], dot: colours.get(p.provNum) }));
    provFig = list.length ? figure({
      id: 'coll-provider', title: 'By provider', series,
      wide: barChart({ title: 'Payments by provider', items, series }),
      narrow: barChart({ width: 360, labelWidth: 110, valueWidth: 70, title: 'Payments by provider', items, series }),
      table: table(['Provider', 'Patient', 'Insurance', 'Collections', 'Net production', 'Rate'], list.map((p) => [provCell(p, colours), money(p.patient), money(p.insurance), money(p.collections), money(p.net), p.net > 0 ? pct(p.collections / p.net) : '—']), { numCols: [1, 2, 3, 4, 5], foot: ['Total', money(c.patient), money(c.insurance), money(c.collections), money(c.net), pct(c.rate)] }),
      note: 'Payments are counted by payment date, under the provider they were applied to.',
    }) : `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">By provider</span></div>${emptyCard('No payments', 'No payments were entered in these dates.')}</section>`;
  }
  let splitFig = '';
  if (c.patient !== null && c.insurance !== null && c.collections) {
    const rows = [['Patient payments', c.patient, cmp.prev.patient, 'pn-s3'], ['Insurance payments', c.insurance, cmp.prev.insurance, 'pn-s2']];
    const items = rows.map(([l, v, , cls]) => ({ label: l, sub: pct(v / c.collections) + ' of collections', values: [v], cls }));
    splitFig = figure({
      id: 'coll-split', title: 'Where the money came from',
      wide: barChart({ title: 'Patient and insurance payments', labelWidth: 220, items, series: [{ name: 'Payments', cls: 'pn-s3' }] }),
      narrow: barChart({ width: 360, labelWidth: 150, valueWidth: 70, title: 'Patient and insurance payments', items, series: [{ name: 'Payments', cls: 'pn-s3' }] }),
      table: table(['Source', 'Amount', 'Share', range.prev.short, 'Change'], rows.map(([l, v, pv]) => [esc(l), money(v), pct(v / c.collections), money(pv), chg(v, pv)]), { numCols: [1, 2, 3, 4], foot: ['Collections', money(c.collections), '100%', money(cmp.prev.collections), chg(c.collections, cmp.prev.collections)] }),
    });
  }

  const body = `${pagehead('dollar', 'Collections', range.cur.label, 'Patient and insurance payments, by payment date. The collection rate is collections divided by net production for the same dates.')}
${picker(range)}
${missingCallout(c.why)}
<section class="pn-kpis" aria-label="Key numbers">${cards.join('')}</section>
${splitFig}
${provFig}
${trend.length ? trendFigure(trend, 'coll-trend') : ''}`;
  return layout({ who, title: 'Collections', current: '/collections', range, body });
}

// ------------------------------------------------------------------ A/R

function arPage({ who, range, ar, cmp, lists }) {
  const t = ar.totals;
  const cards = [];
  if (t) {
    const over90 = t.total > 0 ? t.b3 / t.total : 0;
    cards.push(kpi({ label: 'Total A/R', icon: 'dollar', big: true, value: t.total, sub: `Insurance estimate <span class="pn-num">${money(t.insEst)}</span> · patient portion <span class="pn-num">${money(t.total - t.insEst)}</span>` }, null));
    // Goal in dollars (Targets and staff costs; 2027 plan: under $20,000) and the typical share. Over goal is yellow, never red.
    const T = tg(who);
    const max = T.arOver90Max;
    cards.push(kpi({ label: 'Over 90 days', icon: 'alert', big: true, value: t.b3, meter: max > 0 ? Math.min(t.b3 / max, 1) : over90, meterStatus: (max > 0 ? t.b3 <= max : over90 <= T.arOver90Share) ? 'ok' : 'warn',
      sub: `<span class="pn-num">${pct(over90)}</span> of all A/R${max > 0 ? `${goalMark(`at most ${money(max)}`)}${t.b3 > max ? ` · <span class="pn-num">${money(t.b3 - max)}</span> over` : ''}` : ''}${typical(`under ${pct(T.arOver90Share, 0)}`)}` }, null));
  } else cards.push(kpi({ label: 'Total A/R', value: null, why: ar.why.ar_aging_totals }, null));
  if (ar.claims) cards.push(kpi({ label: 'Outstanding claims', icon: 'shield', value: ar.claims.fee, sub: `<span class="pn-num">${count(ar.claims.count)}</span> claims sent, not paid · expected <span class="pn-num">${money(ar.claims.est)}</span>` }, null));
  else cards.push(kpi({ label: 'Outstanding claims', value: null, why: ar.why.outstanding_claims }, null));
  if (ar.unsent) cards.push(kpi({ label: 'Unsent claims', icon: 'pending', value: ar.unsent.fee, sub: `<span class="pn-num">${count(ar.unsent.count)}</span> claims: <span class="pn-num">${ar.unsent.byStatus.U}</span> unsent, <span class="pn-num">${ar.unsent.byStatus.W}</span> waiting, <span class="pn-num">${ar.unsent.byStatus.H}</span> on hold` }, null));
  else cards.push(kpi({ label: 'Unsent claims', value: null, why: ar.why.unsent_claims }, null));

  const bucketNames = ['0–30 days', '31–60 days', '61–90 days', 'Over 90 days'];
  const aCls = ['pn-a0', 'pn-a1', 'pn-a2', 'pn-a3'];
  let agingFig;
  if (!t) agingFig = naFigure('Aging', ar.why.ar_aging_totals);
  else {
    const vals = [t.b0, t.b1, t.b2, t.b3];
    const tot = vals.reduce((a, b) => a + b, 0);
    agingFig = figure({
      id: 'aging', title: 'Aging',
      wide: agingColumns(vals, bucketNames, aCls),
      narrow: barChart({ width: 360, labelWidth: 100, valueWidth: 70, title: 'A/R aging', items: vals.map((v, i) => ({ label: bucketNames[i], values: [v], cls: aCls[i] })), series: [{ name: 'Balance', cls: 'pn-s1' }] }),
      table: table(['Age', 'Balance', 'Share'], vals.map((v, i) => [esc(bucketNames[i]), money2(v), tot ? pct(v / tot) : '—']).concat([['Credit balances', money2(t.credits), ''], ['Insurance estimate', money2(t.insEst), '']]), { numCols: [1, 2], foot: ['Total A/R', money2(t.total), ''] }),
      note: 'Family balances from Open Dental\'s stored aging (as of its last aging run). Credit balances are already included in the total.',
    });
  }
  let claimsFig;
  if (!ar.claims) claimsFig = naFigure('Outstanding claims by age', ar.why.outstanding_claims);
  else {
    const b = ar.claims.buckets;
    claimsFig = figure({
      id: 'claims-age', title: 'Outstanding claims by days since sent',
      wide: agingColumns(b.map((x) => x.fee), bucketNames, aCls, b.map((x) => `${x.count} claim${x.count === 1 ? "" : "s"}`)),
      narrow: barChart({ width: 360, labelWidth: 100, valueWidth: 70, title: 'Outstanding claims by age', items: b.map((x, i) => ({ label: bucketNames[i], sub: `${x.count} claim${x.count === 1 ? "" : "s"}`, values: [x.fee] })), series: [{ name: 'Claim fees', cls: 'pn-s1' }] }),
      table: table(['Days since sent', 'Claims', 'Billed', 'Insurance expected'], b.map((x, i) => [esc(bucketNames[i]), count(x.count), money(x.fee), money(x.est)]), { numCols: [1, 2, 3], foot: ['Total', count(ar.claims.count), money(ar.claims.fee), money(ar.claims.est)] }),
    });
  }

  // The range applies to money collected (aging and claims are "right now").
  const c = cmp.cur;
  const rangeCards = [
    kpi(trio(cmp, 'collections', { label: 'Collected in these dates', why: whyFor(c, ['patient_payments_by_provider', 'insurance_payments_by_provider']) }), range),
    kpi(trio(cmp, 'insurance', { label: 'Insurance paid in these dates', why: whyFor(c, ['insurance_payments_by_provider']) }), range),
  ];

  // Lists with names: buttons at the top of the page (Ryan, 2026-11-29); a list opens only on a tap.
  const listBtns = lists ? `<section class="pn-names" aria-label="Lists with patient names">
<div class="tdc-btn-row pn-listbtns">
<button type="button" class="tdc-btn" data-list="families" aria-controls="pn-list" ${t ? '' : 'disabled'}><span data-icon="list"></span>Families with a balance</button>
<button type="button" class="tdc-btn" data-list="outstanding" aria-controls="pn-list" ${ar.claims ? '' : 'disabled'}><span data-icon="shield"></span>Outstanding claims</button>
<button type="button" class="tdc-btn" data-list="unsent" aria-controls="pn-list" ${ar.unsent ? '' : 'disabled'}><span data-icon="pending"></span>Unsent claims</button>
</div>
<p class="pn-note">These lists name patients, so they open only when you tap, and aren't saved anywhere.</p>
<div id="pn-list" class="pn-list" aria-live="polite"></div>
</section>` : '';

  const body = `${pagehead('clock', 'A/R and claims', 'as of now', 'Money owed to the practice right now, by age, and insurance claims that are out or not sent yet. The dates you pick apply to the collections cards.')}
${listBtns}
${picker(range, 'Aging and claims are always as of right now.')}
${missingCallout(mergeWhy(ar.why, c.why))}
<section class="pn-kpis" aria-label="Key numbers">${cards.join('')}</section>
${agingFig}
${claimsFig}
<h2 class="tdc-section-title">Collections, ${esc(range.cur.short)}</h2>
<section class="pn-kpis pn-kpis-2" aria-label="Collections in these dates">${rangeCards.join('')}</section>`;
  return layout({ who, title: 'A/R', current: '/ar', range, body });
}

/** Four aging columns, each in its own status colour, values on top. */
function agingColumns(vals, names, cls, subs) {
  const W = 900; const H = 260; const T = 30; const B = subs ? 48 : 34; const L = 20; const R = 20;
  const ph = H - T - B; const slot = (W - L - R) / vals.length; const bw = Math.min(slot * 0.6, 120);
  const max = Math.max(1e-9, ...vals.map((v) => Math.abs(v)));
  const out = [`<svg class="pn-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Aging" preserveAspectRatio="xMidYMid meet">`];
  vals.forEach((v, i) => {
    const h = (Math.max(0, v) / max) * ph; const x = L + i * slot + (slot - bw) / 2; const y = T + ph - h;
    if (h > 0) out.push(`<rect class="pn-bar ${cls[i]}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 1).toFixed(1)}" rx="3"><title>${esc(`${names[i]}: ${money(v)}`)}</title></rect>`);
    out.push(`<text class="pn-val" x="${(x + bw / 2).toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle">${esc(money(v))}</text>`);
    out.push(`<text class="pn-xlab pn-xlab-strong" x="${(x + bw / 2).toFixed(1)}" y="${H - (subs ? 28 : 12)}" text-anchor="middle">${esc(names[i])}</text>`);
    if (subs) out.push(`<text class="pn-xlab" x="${(x + bw / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(subs[i])}</text>`);
  });
  out.push(`<line class="pn-base" x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}"/></svg>`);
  return out.join('');
}

// ------------------------------------------------------------------ errors

function pausedPage({ who, message, refresh = 0 }) {
  const body = `${pagehead('alert', 'Numbers are paused', '')}
<div class="tdc-callout" data-status="alert" role="alert"><span data-icon="alert"></span><div><strong>Practice Numbers isn't showing anything right now</strong>${esc(message)}</div></div>`;
  let html = layout({ who, title: 'Paused', current: '', range: null, body, scripts: false }).replace(/<nav class="tdc-stats"[\s\S]*?<\/nav>/, '');
  // Gateway not answering (often still starting, issue #36): reload by itself.
  if (refresh > 0) html = html.replace('<head>', `<head>\n<meta http-equiv="refresh" content="${Number(refresh)}">`);
  return html;
}
function switchedOffPage({ who }) {
  const body = `${pagehead('pause', 'Practice Numbers is switched off', '')}<div class="tdc-empty"><p>This module is switched off in the Dashboard</p>The owner can switch it on in Dashboard → Settings → Modules. It starts working within a minute.</div>`;
  return layout({ who, title: 'Switched off', current: '', range: null, body, scripts: false }).replace(/<nav class="tdc-stats"[\s\S]*?<\/nav>/, '');
}
function notAllowedPage({ who }) {
  const body = `${pagehead('alert', 'Not allowed', '')}<div class="tdc-empty"><p>Practice Numbers is for owners and admins</p>Ask the owner if you need these numbers.</div>`;
  return layout({ who, title: 'Not allowed', current: '', range: null, body, scripts: false }).replace(/<nav class="tdc-stats"[\s\S]*?<\/nav>/, '');
}
function notFoundPage({ who }) {
  return layout({ who, title: 'Not found', current: '', range: null, body: '<div class="tdc-empty"><p>Page not found</p>Pick a page from the tiles above.</div>', scripts: false });
}

/**
 * Shown at once when the numbers take longer than a moment (issue #24: the first
 * load of the day on the live gateway). numbers.js waits for them, then reloads.
 */
function loadingPage({ who, range, current }) {
  const page = PAGES.find((x) => x.path === current) || PAGES[0];
  const names = { '/': ['Gross production', 'Collections', 'Net production', 'Adjustments and write-offs', 'New patients', 'Production per doctor day', 'Collection rate'],
    '/per-day': ['Production per doctor day', 'Doctor days', 'Hygiene-only days'], '/production': ['Gross production', 'Net production', 'Procedures completed'],
    '/patients': ['New patients', 'Completed visits', 'Patients seen', 'Production per visit'],
    '/hygiene': ['Hygiene production', 'Production per hygiene visit', 'Production per hygienist day', 'Perio visits', 'Fluoride per visit', 'Exams per visit'],
    '/collections': ['Collections', 'Patient payments', 'Insurance payments', 'Collection rate'], '/ar': ['Total A/R', 'Over 90 days', 'Outstanding claims'] }[page.path] || [];
  const cards = names.map((n) => `<article class="pn-kpi" data-empty="true" aria-busy="true"><h3 class="pn-kpi-label">${esc(n)}</h3><p class="pn-kpi-value pn-na">Loading…</p></article>`).join('');
  const body = `${picker(range)}
<div class="tdc-callout" data-status="info" role="status" data-pn-wait><span data-icon="pending"></span><div><strong>Getting the numbers from Open Dental…</strong>The page fills in by itself in a moment.</div></div>
<section class="pn-kpis" aria-label="Key numbers" aria-busy="true">${cards}</section>`;
  return layout({ who, title: page.label, current: page.path, range, body });
}


// ------------------------------------------------------------------ Case acceptance (Production)
function acceptanceSection(acc, range, who) {
  const head = '<h2 class="tdc-section-title">Case acceptance</h2>';
  const c = acc.cur;
  if (!c || !c.ok) return `${head}<section class="pn-kpis">${kpi({ label: 'Accepted', value: null, why: (c && c.why) || 'down' }, null)}</section>`;
  if (!(c.plannedAmt > 0)) return `${head}${emptyCard('No treatment planned in these dates', 'Case acceptance counts treatment by the date it was planned.')}`;
  const pv = (x, k) => (x && x.ok ? x[k] : null);
  const cards = [
    kpi({ label: 'Accepted', icon: 'check', big: true, fmt: pct, diffFmt: points, points: true, value: c.rate, prev: pv(acc.prev, 'rate'), ly: acc.ly ? pv(acc.ly, 'rate') : undefined, why: 'none',
      sub: `<span class="pn-num">${money(c.acceptedAmt)}</span> of <span class="pn-num">${money(c.plannedAmt)}</span> planned is done or scheduled${c.sameAmt > 0 && c.rateNoSameDay !== null ? ` · <span class="pn-num">${pct(c.rateNoSameDay)}</span> leaving out work done the day it was planned (<span class="pn-num">${money(c.sameAmt)}</span>)` : ''}` }, range),
    kpi({ label: 'Treatment planned', icon: 'list', value: c.plannedAmt, prev: pv(acc.prev, 'plannedAmt'), ly: acc.ly ? pv(acc.ly, 'plannedAmt') : undefined, sub: `<span class="pn-num">${count(c.planned)}</span> procedure${c.planned === 1 ? '' : 's'} planned in these dates` }, range),
    kpi({ label: 'Planned, not scheduled', icon: 'pending', value: c.unschedAmt, prev: pv(acc.prev, 'unschedAmt'), goodWhenUp: false, ly: acc.ly ? pv(acc.ly, 'unschedAmt') : undefined,
      sub: `<span class="pn-num">${count(c.toSchedule)}</span> ready to schedule · <span class="pn-num">${count(c.toDiscuss)}</span> still to discuss · the Treatment Finder lists them` }, range),
  ];
  const colours = provColours(c.provs, who.prov);
  const tbl = c.provs.length > 1 ? `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">Case acceptance by provider</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Case acceptance by provider table">${table(['Provider', 'Planned', 'Done or scheduled', 'Not scheduled', 'Accepted'],
    c.provs.map((x) => [provCell(x, colours), money(x.plannedAmt), money(x.acceptedAmt), money(x.unschedAmt), x.rate === null ? '—' : pct(x.rate)]), { numCols: [1, 2, 3, 4] })}</div></section>` : '';
  return `${head}<section class="pn-kpis" aria-label="Case acceptance">${cards.join('')}</section>${tbl}
<p class="pn-note">Treatment planned in these dates (by the date it was planned) and what has happened to it since: done, on a scheduled appointment, or not scheduled. Work charted straight to complete counts as accepted.</p>`;
}

// ------------------------------------------------------------------ Staff cost (owner only)
/** Hygiene production ÷ hygienist cost (owner only; typical about 3×). */
function hygCostCard(hy, sc, who, range) {
  if (!isOwner(who) || !sc || !sc.cur || !sc.cur.ok || !hy.ok) return '';
  const c = sc.cur;
  const T = tg(who);
  const x = c.hygCost > 0 ? hy.cur.gross / c.hygCost : null;
  const b = esc(who.base || '');
  if (x === null) return `<h2 class="tdc-section-title">Hygienist cost <span class="tdc-muted">· owner only</span></h2>${emptyCardHtml('No hygienist hours with a cost yet', `Put the hygienists in the Hygienist job title and give it an hourly cost in <a class="tdc-link" href="${b}/settings">Targets and staff costs</a>.`)}`;
  const p2 = sc.prev && sc.prev.ok && sc.prev.hygCost > 0 && hy.prev ? hy.prev.gross / sc.prev.hygCost : null;
  return `<h2 class="tdc-section-title">Hygienist cost <span class="tdc-muted">· owner only</span></h2><section class="pn-kpis">${kpi({ label: 'Hygiene production ÷ hygienist cost', icon: 'spark', fmt: (v) => `${v.toFixed(1)}×`, diffFmt: (v) => `${v.toFixed(1)}×`, points: true, value: x, prev: p2,
    meterStatus: x >= T.hygWageMult ? 'ok' : 'warn',
    sub: `<span class="pn-num">${money(hy.cur.gross)}</span> produced ÷ <span class="pn-num">${money(c.hygCost)}</span> for <span class="pn-num">${Math.round(c.hygHours)}</span> hygienist hours${typical(`${T.hygWageMult}×`)}` }, range)}</section>`;
}

const TITLE_NAMES = { front: 'Front desk', assistant: 'Assistant', hygienist: 'Hygienist', other: 'Other' };
function staffCostSection(sc, cmp, range, who) {
  if (!isOwner(who) || !sc) return '';
  const T = tg(who);
  const head = `<h2 class="tdc-section-title">Staff cost <span class="tdc-muted">· owner only</span></h2>`;
  const b = esc(who.base || '');
  const c = sc.cur;
  if (!c || !c.ok) return `${head}<section class="pn-kpis">${kpi({ label: 'Staff cost', value: null, why: (c && c.why) || 'down' }, null)}</section>`;
  const set = `<a class="tdc-link" href="${b}/settings">Targets and staff costs</a>`;
  if (!Object.keys(c.titles).length) return `${head}${emptyCardHtml('Put staff in job titles first', `Give each person a job title and each title an hourly cost in ${set}. Hours come from Open Dental's time clock.`)}`;
  const coll = (x) => (x && x.ok ? x : null);
  const share = (x, k) => (x && x.ok && cmp[k] && cmp[k].collections > 0 ? x.cost / cmp[k].collections : null);
  const curShare = share(c, 'cur');
  const missing = [c.unassigned > 0 ? `<span class="pn-num">${Math.round(c.unassigned)}</span> hours from staff without a job title` : '', c.unpriced > 0 ? `<span class="pn-num">${Math.round(c.unpriced)}</span> hours in a title with no hourly cost` : ''].filter(Boolean);
  const cards = [
    kpi({ label: 'Staff cost', icon: 'dollar', value: c.cost, prev: coll(sc.prev) && sc.prev.cost, ly: sc.ly ? coll(sc.ly) && sc.ly.cost : undefined, goodWhenUp: false,
      sub: `Hours clocked × your hourly cost per job title${missing.length ? ` · not counted: ${missing.join(', ')} (${set})` : ''}` }, range),
    kpi({ label: 'Staff cost ÷ collections', fmt: pct, diffFmt: points, points: true, goodWhenUp: false, value: curShare, prev: share(sc.prev, 'prev'), ly: sc.ly ? share(sc.ly, 'ly') : undefined, why: 'none',
      meter: curShare === null ? undefined : Math.min(curShare, 1), meterStatus: curShare === null ? 'new' : curShare <= T.staffCostHigh ? 'ok' : 'warn',
      sub: `Collections <span class="pn-num">${money(cmp.cur.collections)}</span>${typical(pctRange(T.staffCostLow, T.staffCostHigh))}` }, range),
  ];
  const rows = Object.entries(c.titles).sort((a, x) => x[1].cost - a[1].cost).map(([k, t]) => [esc(TITLE_NAMES[k] || k), count(t.people), Math.round(t.hours).toLocaleString('en-US'), t.priced ? money(t.cost) : '<span class="tdc-muted">no hourly cost</span>']);
  return `${head}<section class="pn-kpis" aria-label="Staff cost">${cards.join('')}</section>
<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">By job title</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Staff cost by job title table">${table(['Job title', 'People', 'Hours', 'Cost'], rows, { numCols: [1, 2, 3], foot: ['All', '', Math.round(Object.values(c.titles).reduce((t, x) => t + x.hours, 0)).toLocaleString('en-US'), money(c.cost)] })}</div>
<p class="pn-note">Only owners see this. It uses one average hourly cost per job title, never anyone's own pay.</p></section>`;
}

// ------------------------------------------------------------------ Overhead (QuickBooks, owner only)

const QBO_GROUP_NAMES = { COGS: 'Cost of goods sold', Expenses: 'Expenses', OtherExpenses: 'Other expenses' };

/** Healthy range for each overhead group, as a share of collections. */
function ohRanges(who) {
  const O = require('./overhead'); const T = tg(who);
  const r = Object.fromEntries(O.GROUPS.map((g) => [g.id, [g.lo ?? null, g.hi ?? null]]));
  r.staff = [T.staffCostLow, T.staffCostHigh];
  return r;
}
const rangeText = (lo, hi) => (lo !== null && hi !== null ? pctRange(lo, hi) : hi !== null ? `up to ${+(hi * 100).toFixed(1)}%` : lo !== null ? `${+(lo * 100).toFixed(1)}%+` : '');

function overheadSection(oh, who) {
  if (!isOwner(who) || !oh) return '';
  const H = require('./health'); const O = require('./overhead');
  const b = esc(who.base || '');
  const set = `<a class="tdc-link" href="${b}/settings#quickbooks">Targets and staff costs</a>`;
  const head = '<h2 class="tdc-section-title" id="overhead">Where the money goes <span class="tdc-muted">· owner only</span></h2>';
  if (!oh.ok) {
    const [t, html] = {
      qbo_keys: ['Connect QuickBooks to see overhead', `First paste the QuickBooks app keys in the Dashboard: Settings → Connections → QuickBooks Online. Then tap Connect QuickBooks on ${set}. Steps are in the README.`],
      qbo_connect: ['Connect QuickBooks to see overhead', `Tap Connect QuickBooks on ${set}. Practice Numbers only reads the monthly Profit and Loss.`],
      qbo_reconnect: ['Reconnect QuickBooks', `QuickBooks wants you to sign in again (after about 100 days unused, a password change, or a disconnect in QuickBooks). Reconnect on ${set}.`],
      qbo_keys_wrong: ['QuickBooks refused the app keys', 'Check QuickBooks Online in the Dashboard: Settings → Connections. Use the Production keys from developer.intuit.com.'],
    }[oh.why] || ['QuickBooks isn\'t answering', 'Practice Numbers tries again on the next visit.'];
    return `${head}${emptyCardHtml(t, html)}`;
  }
  const a = oh.last3; const p3 = oh.prev3; const T = tg(who);
  if (!a) return `${head}${emptyCard('No months in QuickBooks yet', 'Overhead shows once QuickBooks has a full month of expenses.')}`;
  const R = ohRanges(who);
  const share = (x, t) => (t && t.collections > 0 && !t.missingCollections ? x / t.collections : null);
  const badge = (st) => `<span class="tdc-badge" data-status="${st}">${esc(H.STATUS[st])}</span>`;
  const rows = O.GROUPS.filter((g) => g.id !== 'skip').map((g) => {
    const v = share(a.groups[g.id], a); const [lo, hi] = R[g.id];
    const st = v === null ? 'new' : H.band(v, null, hi); // a group below its range is fine
    return [`${esc(g.name)}<br><span class="tdc-muted">${esc(g.note)}</span>`, money(a.groups[g.id]), v === null ? '—' : pct(v), esc(rangeText(lo, hi)), badge(st)];
  });
  const total = a.rate; const tst = total === null ? 'new' : H.band(total, null, T.overheadHigh);
  const fake = { prev: { short: p3 ? p3.label : '3 months before' }, lastYear: null };
  const cards = [
    kpi({ label: 'Overhead', icon: 'dollar', value: a.overhead, prev: p3 ? p3.overhead : undefined, goodWhenUp: false, sub: `QuickBooks, ${esc(a.label)}. Everything but the doctor's pay.` }, fake),
    kpi({ label: 'Overhead ÷ collections', fmt: pct, diffFmt: points, points: true, goodWhenUp: false, value: total, prev: p3 ? p3.rate : undefined, why: 'none',
      meter: total === null ? undefined : Math.min(total, 1), meterStatus: tst,
      sub: `Collections <span class="pn-num">${money(a.collections)}</span> (Open Dental)${typical(pctRange(T.overheadLow, T.overheadHigh))}` }, fake),
    kpi({ label: 'Profit before doctor pay', fmt: pct, diffFmt: points, points: true, value: a.profit, prev: p3 ? p3.profit : undefined, why: 'none',
      sub: `Income in QuickBooks <span class="pn-num">${money(a.income)}</span> less overhead: <span class="pn-num">${money(a.income - a.overhead)}</span>${typical(`${+((1 - T.overheadHigh) * 100).toFixed(1)}%+`)}` }, fake),
  ];
  const guessed = oh.guessed ? `<div class="tdc-callout" data-status="warn"><span data-icon="alert"></span><div><strong>${count(oh.guessed)} account${oh.guessed === 1 ? ' is' : 's are'} sorted by a guess</strong>Check which group each QuickBooks account belongs in on ${set}.</div></div>` : '';
  const months = oh.months.map((m) => [esc(m.label), money(m.overhead), money(m.collections), m.collections > 0 ? pct(m.overhead / m.collections) : '—', money(m.income), m.income > 0 ? pct((m.income - m.overhead) / m.income) : '—']);
  return `${head}${guessed}
<section class="pn-kpis" aria-label="Overhead">${cards.join('')}</section>
<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">By group, ${esc(a.label)}</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Overhead by group table">${table(['Group', 'Cost', 'Of collections', 'Healthy', 'Status'], rows, { numCols: [1, 2], foot: ['All overhead', money(a.overhead), total === null ? '—' : pct(total), esc(pctRange(T.overheadLow, T.overheadHigh)), badge(tst)] })}</div>
<p class="pn-note">Not counted as overhead: <span class="pn-num">${money(a.groups.skip)}</span> (doctor pay, loans, depreciation and the like). Net income in the books for these months: <span class="pn-num">${money(a.net)}</span>.</p></section>
<details class="pn-figure"><summary class="pn-figtitle">Month by month, last 12 months</summary><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Overhead by month table">${table(['Month', 'Overhead', 'Collections', 'Overhead ÷ collections', 'Income (books)', 'Profit before doctor pay'], months, { numCols: [1, 2, 3, 4, 5] })}</div></details>
<p class="pn-note">From QuickBooks' Profit and Loss, read only, refreshed hourly. Healthy ranges: ADA and Dental Economics (README). Lab includes milling blocks, as dental CPAs book them.</p>`;
}

/** After "Connect QuickBooks": a link to Intuit's sign-in (the Dashboard never redirects off-site). */
function qboGoPage({ who, range, url, redirectUri }) {
  const body = `${pagehead('settings', 'Connect QuickBooks', 'Owner only', 'Practice Numbers asks QuickBooks for read-only access to your books (Accounting).')}
<section class="tdc-card"><h2>Sign in to QuickBooks</h2>
<ol class="pn-steps"><li>Tap <strong>Continue to QuickBooks</strong> and sign in.</li><li>Pick the practice's company and tap <strong>Connect</strong>.</li><li>QuickBooks sends you back to Targets and staff costs.</li></ol>
<p><a class="tdc-btn tdc-btn-primary" href="${esc(url)}" rel="noopener noreferrer">Continue to QuickBooks</a></p>
<p class="tdc-muted">If QuickBooks says the redirect address is wrong, add this exact address under Redirect URIs in your Intuit app's Production settings: <code>${esc(redirectUri)}</code></p></section>`;
  return layout({ who, title: 'Connect QuickBooks', current: '/settings', range, body, scripts: false });
}

/** Targets and staff costs: the QuickBooks connection card (outside the main form). */
function qboCard(st, msgKey, who) {
  const b = esc(who.base || '');
  const MSG = {
    connected: ['ok', 'Connected', 'Overhead and profit now show on At a glance.'],
    disconnected: ['ok', 'Disconnected', 'Practice Numbers no longer reads QuickBooks, and has forgotten its sign-in.'],
    denied: ['warn', 'Not connected', 'QuickBooks said you chose not to connect.'],
    state: ['alert', 'Not connected', 'That sign-in had expired or was started by someone else. Tap Connect QuickBooks again.'],
    error: ['alert', 'Not connected', 'QuickBooks didn\'t accept the sign-in. Check the keys in the Dashboard (Settings → Connections → QuickBooks Online) and that this office address is one of the Redirect URIs in your Intuit app.'],
    unreachable: ['alert', 'Not connected', 'QuickBooks didn\'t answer. Try again in a minute.'],
    no_address: ['alert', 'Not connected', 'Practice Numbers couldn\'t tell this site\'s address. Set QBO_REDIRECT_URI, or open the Dashboard by its https address.'],
    qbo_keys: ['alert', 'Keys needed', 'Paste the QuickBooks app keys in the Dashboard first.'],
  };
  const m = MSG[msgKey];
  const msg = m ? `<div class="tdc-callout" data-status="${m[0]}" role="status"><span data-icon="${m[0] === 'ok' ? 'check' : 'alert'}"></span><div><strong>${esc(m[1])}</strong>${esc(m[2])}</div></div>` : '';
  const connectBtn = (label) => `<form method="post" action="${b}/qbo/connect"><button class="tdc-btn tdc-btn-primary" type="submit">${esc(label)}</button></form>`;
  let inner;
  if (!st.configured) {
    inner = '<p>Two steps, once:</p><ol class="pn-steps"><li>Create a free app at developer.intuit.com (Accounting) and copy its Production <strong>Client ID</strong> and <strong>Client Secret</strong> (README → QuickBooks).</li><li>Paste them in the Dashboard: <strong>Settings → Connections → QuickBooks Online</strong>. This card then shows <strong>Connect QuickBooks</strong>.</li></ol>';
  } else if (!st.connected) {
    inner = `<p>Practice Numbers reads the monthly Profit and Loss, nothing else, and never changes your books.</p>${connectBtn('Connect QuickBooks')}`;
  } else {
    const since = st.connectedAt ? new Date(st.connectedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    inner = `<p>Connected${st.company ? ` to <strong>${esc(st.company)}</strong>` : ''}${since ? ` since ${esc(since)}` : ''}${st.sandbox ? ' (sandbox test company)' : ''}.</p>
${st.needsReconnect ? `<div class="tdc-callout" data-status="warn"><span data-icon="alert"></span><div><strong>Sign in again</strong>QuickBooks ended the connection. Reconnect to keep overhead up to date.</div></div>${connectBtn('Reconnect QuickBooks')}` : ''}
<form method="post" action="${b}/qbo/disconnect"><button class="tdc-btn" type="submit">Disconnect</button></form>`;
  }
  return `<section class="tdc-card" id="quickbooks"><h2>QuickBooks Online</h2>${msg}${inner}</section>`;
}

/** The owner's sorting of QuickBooks accounts into overhead groups (inside the main form). */
function qboAccounts(oh) {
  if (!oh) return '';
  if (!oh.ok) return oh.why === 'qbo_keys' || oh.why === 'qbo_connect' ? '' : `<section class="tdc-card"><h2>QuickBooks accounts</h2><p class="tdc-muted">${esc(SHORT_WHY[oh.why] || 'QuickBooks isn\'t answering')}. The accounts show here once it answers.</p></section>`;
  const O = require('./overhead');
  const list = oh.accounts.filter((x) => x.total !== 0 || !x.guessed).sort((x, y) => Math.abs(y.total) - Math.abs(x.total));
  if (!list.length) return '<section class="tdc-card"><h2>QuickBooks accounts</h2><p class="tdc-muted">No expenses in the last 12 months.</p></section>';
  const name = (id) => O.GROUPS.find((g) => g.id === id).name;
  const rows = list.map((x) => {
    const g0 = x.guessed ? x.group : O.guess(x.name);
    const opts = [`<option value=""${x.guessed ? ' selected' : ''}>Guess: ${esc(name(g0))}</option>`, ...O.GROUPS.map((g) => `<option value="${g.id}"${!x.guessed && x.group === g.id ? ' selected' : ''}>${esc(g.name)}</option>`)].join('');
    return `<tr><th scope="row">${esc(x.name)}<br><span class="tdc-muted">${esc(QBO_GROUP_NAMES[x.qbGroup] || x.qbGroup)}</span></th><td class="pn-n">${money(x.total)}</td><td><select name="acct_${esc(x.key)}" aria-label="Group for ${esc(x.name)}">${opts}</select></td></tr>`;
  }).join('');
  return `<section class="tdc-card"><h2>QuickBooks accounts</h2><p class="tdc-muted">Which group each expense account counts in. “Not overhead” is for the doctor's own pay, loan payments and interest, depreciation and owner perks. Milling blocks go in Lab.</p>
<div class="tdc-table-wrap" tabindex="0" role="region" aria-label="QuickBooks accounts"><table class="tdc-table pn-table"><thead><tr><th scope="col">Account</th><th scope="col" class="pn-n">Last 12 months</th><th scope="col">Group</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

// ------------------------------------------------------------------ Patients
function patientsPage({ who, range, cmp, vis, src, provs, np = null, fl = null }) {
  const c = cmp.cur;
  const v = vis.cur;
  const perVisit = (gross, x) => (gross === null || gross === undefined || !x || !x.ok || !(x.visits > 0) ? null : gross / x.visits);
  const cards = [
    kpi(trio(cmp, 'newPatients', { label: 'New patients', icon: 'plus', big: true, fmt: count, why: whyFor(c, ['new_patients']) }), range),
    !v || !v.ok ? kpi({ label: 'Completed visits', value: null, why: (v && v.why) || 'down' }, null)
      : kpi({ label: 'Completed visits', icon: 'calendar', fmt: count, value: v.visits, prev: vis.prev && vis.prev.ok ? vis.prev.visits : null, ly: vis.ly && vis.ly.ok ? vis.ly.visits : undefined, sub: 'Appointments marked complete' }, range),
    np ? seenCard(np.seen, range) : '',
    !v || !v.ok ? '' : kpi({ label: 'Production per visit', icon: 'tooth', value: perVisit(c.gross, v), prev: perVisit(cmp.prev && cmp.prev.gross, vis.prev), ly: vis.ly ? perVisit(cmp.ly && cmp.ly.gross, vis.ly) : undefined, why: v.visits ? undefined : 'none', sub: 'Gross production ÷ completed visits' }, range),
  ];
  if (src.cur && src.cur.ok && src.cur.patients) {
    const k = src.cur.rows.find((x) => x.source !== 'Unknown');
    cards.push(kpi({ label: 'New-patient production', icon: 'dollar', value: src.cur.production, sub: `What this period's new patients have produced since their first visit · <span class="pn-num">${money(src.cur.production / src.cur.patients)}</span> each${k ? ` · top source: ${esc(k.source)}` : ''}` }, null));
  }

  // Per provider visits
  let provFig = '';
  if (v && v.ok && v.byProv.size) {
    const list = provs.filter((p) => v.byProv.has(p.provNum)).map((p) => ({ ...p, visits: v.byProv.get(p.provNum).visits, hygienist: v.byProv.get(p.provNum).hygienist }));
    const colours = provColours(list, who.prov);
    provFig = `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">Visits by provider</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Visits by provider table">${table(['Provider', 'Visits', 'Production', 'Per visit'],
      list.map((p) => [provCell(p, colours) + (p.hygienist ? ' <span class="tdc-muted">hygiene</span>' : ''), count(p.visits), money(p.gross), p.visits ? money(p.gross / p.visits) : '—']), { numCols: [1, 2, 3] })}</div>
<p class="pn-note">A provider's visits are completed appointments where they completed a procedure, so one appointment can count for a doctor and a hygienist.</p></section>`;
  }

  // New patients by source
  let srcFig;
  if (!src.cur || !src.cur.ok) srcFig = naFigure('New patients by source', (src.cur && src.cur.why) || 'down');
  else if (!src.cur.rows.length) srcFig = `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">New patients by source</span></div>${emptyCard('No new patients in these dates', '')}</section>`;
  else {
    const prevBy = new Map(((src.prev && src.prev.rows) || []).map((x) => [x.source, x.patients]));
    const items = src.cur.rows.map((x) => ({ label: x.source, values: [x.patients], cls: x.source === 'Unknown' ? 'pn-s0' : undefined }));
    const ser = [{ name: 'New patients', cls: 'pn-s1' }];
    srcFig = figure({
      id: 'sources', title: 'New patients by source',
      wide: barChart({ title: 'New patients by referral source', items, series: ser, fmt: count }),
      narrow: barChart({ width: 360, labelWidth: 130, valueWidth: 50, title: 'New patients by referral source', items, series: ser, fmt: count }),
      table: table(['Source', 'New patients', range.prev.short, 'Production since first visit', 'Per patient'],
        src.cur.rows.map((x) => [esc(x.source), count(x.patients), prevBy.has(x.source) ? count(prevBy.get(x.source)) : '—', money(x.production), money(x.production / x.patients)]),
        { numCols: [1, 2, 3, 4], foot: ['All', count(src.cur.patients), src.prev ? count(src.prev.patients) : '—', money(src.cur.production), money(src.cur.production / src.cur.patients)] }),
      note: 'Each new patient\'s first "referred from" in Open Dental. Patients referred by another patient show as "Patient referral"; "Unknown" means no source was entered.',
    });
  }

  const body = `${pagehead('user', 'Patients', range.cur.label, 'New patients and where they came from, completed visits, and production per visit.')}
${picker(range)}
<section class="pn-kpis" aria-label="Key numbers">${cards.filter(Boolean).join('')}</section>
${fl ? flowSection(fl) : ''}
${np ? npAcceptance(np.acceptance, range) : ''}
${np ? npRetention(np.retention) : ''}
${np ? npByMonth(np.byMonth) : ''}
${srcFig}
${np ? npByProv(np.byProv, who) : ''}
${provFig}`;
  return layout({ who, title: 'Patients', current: '/patients', range, body });
}

// ------------------------------------------------------------------ Patients: more on new patients (Ryan, 2026-12-04)
/** Patients coming and leaving (patient_flow): active patients by month, and what moved them. */
function flowSection(fl) {
  const head = '<h2 class="tdc-section-title">Patients coming and leaving</h2>';
  if (!fl.ok) return `${head}<section class="pn-kpis">${kpi({ label: 'Active patients', value: null, why: fl.why }, null)}</section>`;
  const L = fl.latest; const A = fl.yearAgo; const y = fl.ytd;
  const change = L.active - A.active;
  const yr = L.from.slice(0, 4);
  const cards = [
    kpi({ label: 'Active patients', icon: 'user', big: true, fmt: count, value: L.active, prev: A.active, why: 'none',
      sub: `Seen in the last <span class="pn-num">${fl.lapse}</span> months · <span class="pn-num">${change >= 0 ? '+' : '−'}${count(Math.abs(change))}</span> since ${esc(A.label)}` }, { prev: { short: `${A.short} ${A.from.slice(0, 4)}` } }),
    kpi({ label: `Net change in ${yr}`, icon: 'pulse', fmt: count, value: y.net, why: 'none',
      sub: `<span class="pn-num">${count(y.new)}</span> new + <span class="pn-num">${count(y.returned)}</span> came back − <span class="pn-num">${count(y.lost)}</span> lost` }, null),
    kpi({ label: `Lost in ${yr}`, icon: 'alert', fmt: count, value: y.lost, why: 'none',
      sub: `No visit in ${fl.lapse} months and nothing booked · this month <span class="pn-num">${count(L.lost)}</span>` }, null),
  ];
  const items = fl.rows.map((m, i) => ({ label: i === 0 || m.short === 'Jan' ? `${m.short} ${m.from.slice(2, 4)}` : m.short, values: [m.active], highlight: i === fl.rows.length - 1 }));
  const fig = figure({
    id: 'flow', title: 'Active patients by month',
    wide: columnChart({ title: 'Active patients by month', fmt: count, items, series: [{ name: 'Active patients', cls: 'pn-s1' }] }),
    narrow: barChart({ width: 360, labelWidth: 64, valueWidth: 50, fmt: count, title: 'Active patients by month', items: fl.rows.slice().reverse().map((m) => ({ label: `${m.short} ${m.from.slice(2, 4)}`, values: [m.active] })), series: [{ name: 'Active patients', cls: 'pn-s1' }] }),
    table: table(['Month', 'Active', 'New', 'Came back', 'Lost', 'Net'], fl.rows.map((m) => [esc(m.label) + (m.to < P.monthEnd(m.from) ? ' <span class="tdc-muted">(so far)</span>' : ''), count(m.active), count(m.new), count(m.returned), count(m.lost), `${m.net > 0 ? '+' : m.net < 0 ? '−' : ''}${count(Math.abs(m.net))}`]),
      { numCols: [1, 2, 3, 4, 5], foot: [`${esc(yr)} so far`, '', count(y.new), count(y.returned), count(y.lost), `${y.net > 0 ? '+' : y.net < 0 ? '−' : ''}${count(Math.abs(y.net))}`] }),
    note: `An active patient had a completed visit in the last ${fl.lapse} months. Came back: a visit after a longer gap, so they had counted as lost. Lost: their last visit turned ${fl.lapse} months old that month with nothing booked.`,
  });
  return `${head}<section class="pn-kpis" aria-label="Patients coming and leaving">${cards.join('')}</section>${fig}`;
}

function seenCard(seen, range) {
  const c = seen.cur;
  if (!c || !c.ok) return kpi({ label: 'Patients seen', value: null, why: (c && c.why) || 'down' }, null);
  const ok = (x) => (x && x.ok ? x.patients : null);
  return kpi({ label: 'Patients seen', icon: 'user', fmt: count, value: c.patients, prev: ok(seen.prev), ly: seen.ly ? ok(seen.ly) : undefined,
    sub: c.patients ? `<span class="pn-num">${(c.visits / c.patients).toFixed(2)}</span> visits per patient` : 'Different patients with a completed visit' }, range);
}

function npAcceptance(acc, range) {
  const head = '<h2 class="tdc-section-title">New patients: treatment accepted</h2>';
  const c = acc.cur;
  if (!c || !c.ok) return `${head}<section class="pn-kpis">${kpi({ label: 'Accepted', value: null, why: (c && c.why) || 'down' }, null)}</section>`;
  if (!(c.plannedAmt > 0)) return `${head}${emptyCard('No treatment planned for new patients', 'Counts treatment planned from a new patient\'s first visit up to 30 days after it.')}`;
  const pv = (x, k) => (x && x.ok ? x[k] : null);
  return `${head}<section class="pn-kpis" aria-label="New patients: treatment accepted">
${kpi({ label: 'Accepted', icon: 'check', big: true, fmt: pct, diffFmt: points, points: true, value: c.rate, prev: pv(acc.prev, 'rate'), ly: acc.ly ? pv(acc.ly, 'rate') : undefined, why: 'none',
    sub: `<span class="pn-num">${money(c.acceptedAmt)}</span> of <span class="pn-num">${money(c.plannedAmt)}</span> planned for <span class="pn-num">${count(c.patients)}</span> new patient${c.patients === 1 ? '' : 's'} is done or scheduled` }, range)}
${kpi({ label: 'Planned per new patient', icon: 'list', value: c.patients ? c.plannedAmt / c.patients : null, prev: pv(acc.prev, 'patients') ? acc.prev.plannedAmt / acc.prev.patients : null, ly: acc.ly && pv(acc.ly, 'patients') ? acc.ly.plannedAmt / acc.ly.patients : undefined, why: 'none', sub: 'Treatment planned in their first 30 days ÷ new patients with a plan' }, range)}
${kpi({ label: 'Planned, not scheduled', icon: 'pending', value: c.unschedAmt, prev: pv(acc.prev, 'unschedAmt'), goodWhenUp: false, ly: acc.ly ? pv(acc.ly, 'unschedAmt') : undefined,
    sub: `<span class="pn-num">${count(c.toSchedule)}</span> ready to schedule · <span class="pn-num">${count(c.toDiscuss)}</span> still to discuss` }, range)}
</section>
<p class="pn-note">Treatment planned for patients whose first visit is in these dates, from that visit up to 30 days after it, and what has happened to it since.</p>`;
}

function npRetention(r) {
  const win = `${P.label(r.from, r.to)}`;
  const head = '<h2 class="tdc-section-title">Do new patients stay?</h2>';
  if (!r.ok) return `${head}<section class="pn-kpis">${kpi({ label: 'Back within 6 months', value: null, why: r.why }, null)}</section>`;
  if (!r.newPatients) return `${head}${emptyCard('No new patients to follow', `None had a first visit in ${win}.`)}`;
  const meter = (x) => (x === null ? undefined : x);
  return `${head}<section class="pn-kpis" aria-label="Do new patients stay?">
${kpi({ label: 'Back for hygiene within 6 months', icon: 'spark', fmt: pct, value: r.hygiene, meter: meter(r.hygiene), meterStatus: r.hygiene === null ? 'new' : r.hygiene >= 0.6 ? 'ok' : 'warn', why: 'none', sub: `<span class="pn-num">${count(r.returnedHygiene)}</span> of <span class="pn-num">${count(r.base)}</span> new patients` }, null)}
${kpi({ label: 'Back for any visit within 6 months', icon: 'calendar', fmt: pct, value: r.any, meter: meter(r.any), meterStatus: r.any === null ? 'new' : r.any >= 0.7 ? 'ok' : 'warn', why: 'none', sub: `<span class="pn-num">${count(r.returnedAny)}</span> of <span class="pn-num">${count(r.base)}</span> new patients` }, null)}
${kpi({ label: 'Booked ahead today', icon: 'check', fmt: pct, value: r.booked, why: 'none', sub: `<span class="pn-num">${count(r.bookedNow)}</span> of them have a future appointment` }, null)}
</section>
<p class="pn-note">New patients whose first visit was in ${esc(win)}, so every one has had a full 6 months. The same for any dates you pick.</p>`;
}

function npByMonth(bm) {
  if (!bm.ok) return naFigure('New patients by month', bm.why);
  if (!bm.months.some((m) => m.total)) return '';
  return figure({
    id: 'np-months', title: 'New patients by month',
    wide: columnChart({ title: 'New patients by month', fmt: count, items: bm.months.map((m, i) => ({ label: i === 0 || m.short === 'Jan' ? `${m.short} ${m.from.slice(2, 4)}` : m.short, values: [m.total], highlight: i === bm.months.length - 1 })), series: [{ name: 'New patients', cls: 'pn-s1' }] }),
    narrow: barChart({ width: 360, labelWidth: 64, valueWidth: 40, fmt: count, title: 'New patients by month', items: bm.months.slice().reverse().map((m) => ({ label: `${m.short} ${m.from.slice(2, 4)}`, values: [m.total] })), series: [{ name: 'New patients', cls: 'pn-s1' }] }),
    table: table(['Month', 'New patients', ...bm.cols.map((c) => esc(c))], bm.months.map((m) => [esc(m.label) + (m.to < P.monthEnd(m.from) ? ' <span class="tdc-muted">(so far)</span>' : ''), count(m.total), ...bm.cols.map((c) => count(m.by[c]))]), { numCols: bm.cols.map((_, i) => i + 1).concat([1]) }),
    note: 'The last month (outlined) is this month so far. The table splits each month by the four biggest sources.',
  });
}

function npByProv(bp, who) {
  if (!bp.ok) return naFigure('New patients by provider', bp.why);
  if (!bp.rows.length) return '';
  const colours = provColours(bp.rows, who.prov);
  return `<section class="pn-figure"><div class="pn-figcap"><span class="pn-figtitle">New patients by provider</span></div><div class="tdc-table-wrap" tabindex="0" role="region" aria-label="New patients by provider table">${table(['Provider', 'New patients', 'First visit', 'Per patient', 'Since first visit'],
    bp.rows.map((x) => [provCell(x, colours) + (x.hygienist ? ' <span class="tdc-muted">hygiene</span>' : ''), count(x.patients), money(x.first), money(x.first / x.patients), money(x.since)]), { numCols: [1, 2, 3, 4] })}</div>
<p class="pn-note">The provider who produced the most on the new patient's first visit. "First visit" is what was completed that day; "Since first visit" is everything completed since.</p></section>`;
}

// ------------------------------------------------------------------ Owner settings
function settingsPage({ who, range, settings, saved, errors = [], employees = null, qbo = null, oh = null, qboMsg = null }) {
  const T = require('./targets');
  const v = (x) => (x === null || x === undefined ? '' : String(x));
  const rates = T.TITLES.map((t) => `<label class="tdc-field"><span>${esc(t.name)}</span><span class="pn-inline">$ <input type="number" inputmode="decimal" min="0" max="500" step="0.01" name="rate_${t.id}" value="${esc(v(settings.rates[t.id]))}" aria-label="${esc(t.name)} hourly cost in dollars"> per hour</span></label>`).join('');
  const tgts = Object.entries(T.FIELDS).map(([k, f]) => {
    const val = f.pct ? +(settings.targets[k] * 100).toFixed(2) : settings.targets[k];
    if (f.money) return `<label class="tdc-field"><span>${esc(f.label)}</span><span class="pn-inline">$ <input type="number" inputmode="decimal" step="100" min="0" name="target_${k}" value="${esc(v(val))}"></span></label>`;
    return `<label class="tdc-field"><span>${esc(f.label)}</span><span class="pn-inline"><input type="number" inputmode="decimal" step="${f.pct ? '0.5' : '0.1'}" min="0" max="${f.pct ? 100 : 20}" name="target_${k}" value="${esc(v(val))}">${f.pct ? ' %' : ' ×'}</span></label>`;
  }).join('');
  let staff;
  if (!employees) staff = '<p class="tdc-muted">Each person is put in a job title here once Open Dental\'s time clock is connected to Practice Numbers (staff hours report). Only first names are shown, and only to owners.</p>';
  else if (!employees.length) staff = '<p class="tdc-muted">No one has clocked in during the last 90 days.</p>';
  else {
    staff = `<div class="tdc-table-wrap" tabindex="0" role="region" aria-label="Staff job titles"><table class="tdc-table pn-table"><thead><tr><th scope="col">Staff member</th><th scope="col">Job title</th></tr></thead><tbody>${employees.map((e) => `<tr><th scope="row">${esc(e.name)}</th><td><select name="emp_${e.id}" aria-label="Job title for ${esc(e.name)}"><option value="">Not counted</option>${T.TITLES.map((t) => `<option value="${t.id}"${settings.employees[e.id] === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`;
  }
  const msg = errors.length
    ? `<div class="tdc-callout" data-status="alert" role="alert"><span data-icon="alert"></span><div><strong>Not saved</strong>${errors.map((e) => esc(e)).join('<br>')}</div></div>`
    : saved ? '<div class="tdc-callout" data-status="ok" role="status"><span data-icon="check"></span><div><strong>Saved</strong>The pages use these from now on.</div></div>' : '';
  const body = `${pagehead('settings', 'Targets and staff costs', 'Owner only', 'Used for labour cost and the faint “typical” marks. Kept only on this office\'s server, never in Open Dental.')}
${msg}
${qbo ? qboCard(qbo, qboMsg, who) : ''}
<form class="tdc-form pn-settings" method="post" action="${esc(who.base)}/settings">
<section class="tdc-card"><h2>Hourly staff cost by job title</h2><p class="tdc-muted">An average for each job title, including payroll taxes and benefits if you want them counted. No one's own pay is stored. Leave blank to skip.</p>${rates}</section>
<section class="tdc-card"><h2>Who is in which job title</h2>${staff}</section>
${qboAccounts(oh)}
<section class="tdc-card"><h2>Goals and typical targets</h2><p class="tdc-muted">Shown next to the numbers. The collection rate and A/R over 90 days goals match the 2027 plan; the others are common rules of thumb. Change them to your own, or clear a box to go back to the usual value.</p>${tgts}</section>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save</button></div>
</form>`;
  return layout({ who, title: 'Targets and staff costs', current: '/settings', range, body, scripts: false });
}

module.exports = { overheadSection, qboGoPage, qboCard, qboAccounts, healthSection, sparkline, patientsPage, acceptanceSection, staffCostSection, goalCard, perHourCard, settingsPage, hygienePage, loadingPage, provColours, perDayPage, glancePage, productionPage, collectionsPage, arPage, pausedPage, switchedOffPage, notAllowedPage, notFoundPage, PAGES, REPORT_NAMES, SHORT_WHY };
