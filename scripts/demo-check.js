#!/usr/bin/env node
'use strict';
/**
 * Checks a running Practice Numbers against the shared demo Open Dental
 * (opendental-claude `npm run demo`): every page, the tile and the patient lists
 * answer, and no number is missing. Used by CI; also handy on a laptop.
 *
 *   node scripts/demo-check.js http://127.0.0.1:3104 <MODULE_SECRET>
 *
 * Prints only page names and counts, never patient names.
 */
const http = require('node:http');
const { tdcSignature } = require('../lib/tdc-verify');

const base = process.argv[2] || 'http://127.0.0.1:3104';
const secret = process.argv[3] || process.env.MODULE_SECRET;
if (!secret) { console.error('Give the MODULE_SECRET as the second argument.'); process.exit(2); }
const u = new URL(base);

function get(path) {
  const t = String(Date.now());
  const headers = {
    'x-tdc-user': 'ci', 'x-tdc-name': 'CI check', 'x-tdc-roles': 'owner', 'x-tdc-base': '/m/numbers', 'x-tdc-time': t,
    'x-tdc-sig': tdcSignature(secret, t, 'GET', path, 'ci', 'owner', '/m/numbers'),
  };
  return new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, path, headers, agent: false }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    r.on('error', reject); r.setTimeout(60000, () => r.destroy(new Error('timed out'))); r.end();
  });
}

const PAGES = ['/', '/production', '/per-day', '/hygiene', '/hygiene?range=ytd', '/patients', '/patients?range=ytd', '/settings', '/collections', '/ar',
  '/?range=lm', '/?range=qtd', '/?range=ytd', '/production?range=ytd', '/per-day?range=ytd'];
const MISSING = ['Not responding', 'Gateway key refused', 'Check settings', 'Not allowed'];
// A report this demo gateway doesn't have yet (waiting on opendental-claude): reported, not a failure.
const PENDING = ['Not available yet'];

(async () => {
  let bad = 0;
  const fail = (msg) => { bad++; console.log(`FAIL ${msg}`); };
  for (let i = 0; i < 30; i++) { // wait for the first demo check (up to a minute)
    const h = await get('/health').catch(() => null);
    if (h && h.status === 200 && !/"settings"/.test(h.text)) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  for (const p of PAGES) {
    let r = await get(p);
    if (r.text.includes('data-pn-wait')) { // the Loading… page: wait like the browser does, then load again
      await get(`${p}${p.includes('?') ? '&' : '?'}_wait=1`);
      r = await get(p);
    }
    // The demo gateway allows 120 requests a minute; "Busy" means wait and reload, as a person would.
    for (let i = 0; i < 4 && r.text.includes('Busy, reload in a minute'); i++) {
      console.log(`wait ${p}: gateway busy, trying again in 20 s`);
      await new Promise((res) => setTimeout(res, 20000));
      r = await get(p);
    }
    const hit = MISSING.filter((m) => r.text.includes(m));
    if (r.status !== 200) fail(`${p}: status ${r.status}`);
    else if (hit.length) fail(`${p}: shows "${hit.join('", "')}"`);
    else if (PENDING.some((m) => r.text.includes(m))) console.log(`note ${p}: some reports aren't on this gateway yet ("Not available yet")`);
    else if (p !== '/settings' && !/<svg/.test(r.text)) fail(`${p}: no chart`);
    else console.log(`ok   ${p}`);
  }
  const tile = await get('/tiles/production-mtd');
  let tj = null; try { tj = JSON.parse(tile.text); } catch { /* not json */ }
  if (tile.status !== 200 || !tj || !tj.value || /not/i.test(String(tj.value))) fail(`tile: status ${tile.status}`);
  else console.log('ok   tile Production MTD');
  for (const l of ['families', 'outstanding', 'unsent']) {
    let r = await get(`/api/list/${l}`);
    for (let i = 0; i < 4 && r.status !== 200; i++) { await new Promise((res) => setTimeout(res, 20000)); r = await get(`/api/list/${l}`); }
    let j = null; try { j = JSON.parse(r.text); } catch { /* not json */ }
    if (r.status !== 200 || !j || j.ok === false) fail(`list ${l}: status ${r.status}`);
    else console.log(`ok   list ${l} (${(j.rows || j.items || []).length} rows)`);
  }
  console.log(bad ? `\n${bad} problem(s).` : '\nEverything answers from the demo Open Dental.');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
