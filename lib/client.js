'use strict';
// The gateway client, rebuilt when GATEWAY_URL or GATEWAY_KEY changes in
// module.env (CONTRACT §8), so a new key works without a restart. Uses the
// shared core/ client; with no key yet, every call fails with code "no_key"
// (the pages say to enter the key in the Dashboard).

const { createClient } = require('../vendor/opendental-core/odclient');

function noKeyError() {
  return Object.assign(new Error('GATEWAY_KEY is not set yet (Dashboard → Settings → Modules).'), { code: 'no_key' });
}
const NO_KEY_CLIENT = {
  hasKey: false,
  async health() { throw noKeyError(); },
  async request() { throw noKeyError(); },
  async runReport() { throw noKeyError(); },
};

function createSwitchableClient(getSettings) {
  let current = null;
  let sig = null;
  function rebuild() {
    const { url, key } = getSettings();
    const next = `${url}\n${key}`;
    if (current && next === sig) return false;
    sig = next;
    current = key ? Object.assign(createClient({ gatewayUrl: url, gatewayKey: key }), { hasKey: true }) : NO_KEY_CLIENT;
    return true;
  }
  rebuild();
  const client = new Proxy({}, {
    get(_, prop) {
      const v = current[prop];
      return typeof v === 'function' ? v.bind(current) : v;
    },
    has(_, prop) { return prop in current; },
  });
  return { client, rebuild };
}

module.exports = { createSwitchableClient, NO_KEY_CLIENT };
