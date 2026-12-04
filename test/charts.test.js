'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { columnChart, barChart, figure } = require('../lib/charts');
const { delta, deltaHtml, moneyShort, money, count } = require('../lib/fmt');

test('charts print their values (no hover needed) and never break on empty data', () => {
  const s = [{ name: 'Gross production', cls: 'pn-s1' }];
  const svg = columnChart({ items: [{ label: 'Oct', values: [3200] }, { label: 'Nov', values: [1500] }], series: s });
  assert.match(svg, />\$3\.2k</); assert.match(svg, />\$1\.5k</);
  for (const out of [columnChart({ items: [], series: s }), barChart({ items: [], series: s }), columnChart({ items: [{ label: 'x', values: [0] }], series: s })]) {
    assert.doesNotMatch(out, /NaN|Infinity|undefined/);
  }
  const f = figure({ id: 'x', title: 'T', wide: svg, table: '<table></table>' });
  assert.match(f, /data-view="table"/);
});

test('arrows: up is good for production, bad for write-offs', () => {
  assert.equal(delta(110, 100).tone, 'good');
  assert.equal(delta(110, 100, false).tone, 'bad');
  assert.equal(delta(100, 100).dir, 'flat');
  assert.equal(delta(null, 100).dir, 'none');
  assert.equal(delta(5, 0).pct, null);
  assert.equal(moneyShort(1234567), '$1.23M');
  assert.equal(money(-1234.4), '-$1,234');
});

test('issue #18: no percent against a zero, negative or tiny baseline; the difference instead', () => {
  assert.equal(delta(2699, -150).pct, null); // negative adjustments last time
  assert.equal(delta(2699, 0).pct, null);
  assert.equal(delta(3200, 100).pct, null); // ▲ 3100% says nothing
  assert.ok(Math.abs(delta(150, 100).pct - 0.5) < 1e-9);
  assert.equal(delta(-26578, 7857).pct, null); // issue #24: crossed zero, no 'Down 438.3%'
  assert.match(deltaHtml(delta(-26578, 7857), 'Nov 1 – 2', '$7,857'), /Down<\/span> \$34,435/); // no '−' after 'Down'
  assert.ok(Math.abs(delta(50, 100).pct + 0.5) < 1e-9); // a real drop keeps its percent
  const h = deltaHtml(delta(2699, -150), 'Nov 1 – 2', '-$150');
  assert.match(h, /Up<\/span> \$2,849/);
  assert.doesNotMatch(h, /%|new/);
  assert.match(deltaHtml(delta(-50, 0, false), 'Nov 1', '$0'), /Down<\/span> \$50/);
  assert.match(deltaHtml(delta(7, 0), 'Nov 1', '0', count), /Up<\/span> 7</);
});
