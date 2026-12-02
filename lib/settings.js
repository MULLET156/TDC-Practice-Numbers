'use strict';
// Practice Numbers' settings (CONTRACT §8).
//
// Three layers, later ones win:
//   1. .env next to server.js, or $TDC_CONFIG/.env      (laptops, tests, old installs)
//   2. the real environment (the Docker YAML)
//   3. <shared>/module.env, written by the Dashboard     (the office: MODULE_SECRET, GATEWAY_KEY)
//
// <shared> is $TDC_SHARED, else $TDC_CONFIG/shared (/config/shared in the
// container, mounted read-only). module.env is checked every 30 seconds and
// re-read when it changes, so a new or changed key works without a restart.
// No value is ever logged or printed: change events name the keys only.

const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('./env');

const CHECK_MS = 30 * 1000;

function readFileEnv(file) {
  try { return parseEnv(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function stamp(file) {
  try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}:${s.ino}`; } catch { return null; }
}

/**
 * @param {object} o
 * @param {string} o.envFile     the .env file (may not exist)
 * @param {string|null} o.sharedDir  folder holding module.env (may not exist)
 * @param {object} [o.env]       the real environment (default process.env)
 * @param {(keys: string[]) => void} [o.onChange]  called with the names of changed keys
 */
/**
 * @param {() => (void|Promise<void>)} [o.onRecheck]  CONTRACT §8: the Dashboard switched Open Dental
 *   (demo ↔ real, address, keys) and wrote module-settings/<id>/recheck. Clear the cache and re-check
 *   demo/real; the file is deleted after that.
 */
function createSettings({ envFile, sharedDir, env = process.env, onChange = () => {}, onRecheck = () => {}, checkMs = CHECK_MS } = {}) {
  const base = { ...(readFileEnv(envFile) || {}), ...env };
  const moduleFile = sharedDir ? path.join(sharedDir, 'module.env') : null;
  let shared = {};
  let lastStamp = null;
  let merged = {};

  function load() {
    lastStamp = moduleFile ? stamp(moduleFile) : null;
    shared = (moduleFile && lastStamp && readFileEnv(moduleFile)) || {};
    // An empty value in module.env doesn't blank out a value from .env/the environment.
    const filled = Object.fromEntries(Object.entries(shared).filter(([, v]) => v !== ''));
    merged = { ...base, ...filled };
  }
  load();

  /** Re-read module.env if it changed. Returns the names of keys whose value changed. */
  function refresh() {
    if (!moduleFile) return [];
    const now = stamp(moduleFile);
    if (now === lastStamp) return [];
    const before = merged;
    load();
    const keys = [...new Set([...Object.keys(before), ...Object.keys(merged)])].filter((k) => before[k] !== merged[k]).sort();
    if (keys.length) onChange(keys);
    return keys;
  }

  const recheckFile = sharedDir ? path.join(sharedDir, 'recheck') : null;
  let rechecking = null;
  /** Handle a recheck file if there is one. Resolves true when it handled one. */
  function recheck() {
    if (!recheckFile || rechecking || !fs.existsSync(recheckFile)) return Promise.resolve(false);
    rechecking = Promise.resolve().then(onRecheck).catch(() => {}).then(() => {
      try { fs.unlinkSync(recheckFile); } catch { /* already gone */ }
      rechecking = null;
      return true;
    });
    return rechecking;
  }

  let timer = null;
  function watch() {
    if (!moduleFile || timer) return;
    timer = setInterval(() => { refresh(); recheck(); }, checkMs);
    timer.unref();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  return {
    get: (k) => merged[k],
    /** Where each key came from, for the startup log (never the value). */
    source: (k) => (shared[k] ? 'module.env' : env[k] !== undefined ? 'environment' : base[k] !== undefined ? '.env' : 'not set'),
    hasModuleFile: () => !!(moduleFile && lastStamp),
    moduleFile,
    refresh, recheck, watch, stop,
  };
}

/** The shared folder: $TDC_SHARED, else $TDC_CONFIG/shared, else none. */
function sharedDirFrom(env = process.env) {
  if (env.TDC_SHARED) return env.TDC_SHARED;
  if (env.TDC_CONFIG) return path.join(env.TDC_CONFIG, 'shared');
  return null;
}

module.exports = { createSettings, sharedDirFrom, CHECK_MS };
