#!/usr/bin/env node
'use strict';
/**
 * Makes a Practice Numbers settings file, for running it WITHOUT the Dashboard's
 * module.env (a test box). In the office the Dashboard writes the keys instead
 * (CONTRACT §8) and its module.env wins over this file.
 *
 *   node scripts/init.js /config            writes /config/.env (live stage)
 *   node scripts/init.js /config --force    replaces an existing one
 *
 * It fills in a new random MODULE_SECRET; enter the same secret in the Dashboard
 * (Settings -> Modules -> numbers) so the two match. GATEWAY_KEY is left for you
 * to paste from the gateway's module-keys.txt. Nothing is printed except the
 * file's path. See docs/truenas.md.
 * (Same pattern as the Daysheet's scripts/init.js.)
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function settingsText(secret) {
  return `# Practice Numbers settings on the office server. Only the owner can read this file.
# Never paste its values into GitHub, email or chat.
TDC_STAGE=live
PORT=3104

# The gateway on this NAS, and the "numbers" key from its module-keys.txt.
GATEWAY_URL=http://127.0.0.1:8787
GATEWAY_KEY=

# Shared with the Dashboard (Settings -> Modules -> numbers -> Secret). Made for you.
MODULE_SECRET=${secret}

# The office's time zone (decides what "today" is).
TDC_TZ=America/Los_Angeles

# Procedure codes counted in "Procedures I watch" on the Production page.
COUNT_CODES=D2740,D6058,D6065,D6010,D2950

# off hides the A/R family and claims lists (the only lists with names).
PATIENT_LISTS=on
`;
}

function init(dir, { force = false } = {}) {
  const file = path.join(dir, '.env');
  if (fs.existsSync(file) && !force) throw new Error(`${file} already exists. Add --force to replace it (this makes a new MODULE_SECRET).`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, settingsText(crypto.randomBytes(32).toString('hex')), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return file;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--'));
  if (!dir) { console.error('Usage: node scripts/init.js <config folder> [--force]'); process.exit(1); }
  try {
    const file = init(path.resolve(dir), { force: args.includes('--force') });
    console.log(`Wrote ${file}. Next: paste the numbers GATEWAY_KEY into it (see docs/truenas.md).`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { init, settingsText };
