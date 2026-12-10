#!/usr/bin/env node
// Brain's Codex plugin on this machine, read from files (D111): the user-level pieces Codex keeps for it, and what the
// mise-pinned package says they should be. Pure helpers, no network and no `codex` command: `ai-tooling/bin/brain-codex.js`
// (the [[updater]] brain-codex) changes them, `steward ai drift` reads them (lib/brain.js).
//   marketplace  ~/.codex/config.toml [marketplaces.ruvnet-brain] source: the folder Codex reads the plugin from. Codex
//                records the REAL path of what it was given, so a link such as mise's `5` is stored as `5.5.7/…`
//   cache        ~/.codex/plugins/cache/ruvnet-brain/ruvnet-brain/<version>/: Codex's own copy, made by `codex plugin add`
//   enabled      ~/.codex/config.toml [plugins."ruvnet-brain@ruvnet-brain"] enabled: false at user level (D55), a project's
//                own .codex/config.toml turns the plugin on
//   hook trust   [hooks.state."<plugin>:hooks/codex-hooks.json:<event>:<i>:<j>"] trusted_hash: the owner's review of each
//                hook; only the owner can give it (Codex's own prompt), and a moved plugin leaves hooks held until then
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { headerPath } = require('./write.js');

const MARKET = 'ruvnet-brain';
const PLUGIN = 'ruvnet-brain@ruvnet-brain';
const VER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

const readText = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const readJSON = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const real = p => { try { return fs.realpathSync(p); } catch { return null; } };
const cmp = (a, b) => {
  const x = String(a).match(VER), y = String(b).match(VER);
  for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] - +y[i];
  return x[4] === y[4] ? 0 : !x[4] ? 1 : !y[4] ? -1 : x[4] < y[4] ? -1 : 1;
};

// tableLines(text, keyPath) — {start, end} line numbers of the table `[a."b"]` with that key path, or null: from its
// header line up to the next table header
function tableLines(text, keyPath) {
  const lines = text.split('\n');
  const at = lines.findIndex(l => { const h = headerPath(l); return h && h.length === keyPath.length && h.every((k, i) => k === keyPath[i]); });
  if (at < 0) return null;
  let end = at + 1;
  while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
  return { lines, start: at, end };
}

// tableValue(text, keyPath, key) — the value of `key = …` in that table: a string, a boolean, or undefined
function tableValue(text, keyPath, key) {
  const t = tableLines(text || '', keyPath);
  if (!t) return undefined;
  for (let i = t.start + 1; i < t.end; i++) {
    const m = t.lines[i].match(/^\s*([A-Za-z0-9_-]+)\s*=\s*(.*?)\s*(#.*)?$/);
    if (!m || m[1] !== key) continue;
    if (m[2] === 'true') return true;
    if (m[2] === 'false') return false;
    try { return JSON.parse(m[2]); } catch { return undefined; }
  }
  return undefined;
}

// hasTable(text, keyPath) — whether the file has a header for that table or one beneath it
function hasTable(text, keyPath) {
  return String(text || '').split('\n').some(l => { const h = headerPath(l); return h && h.length >= keyPath.length && keyPath.every((k, i) => h[i] === k); });
}

// setEnabled(text, keyPath, value) — text with `enabled` in that table set to value (one line changed, its comment and
// the file's layout kept); the text itself when the table or the key isn't there or already holds it
function setEnabled(text, keyPath, value) {
  const t = tableLines(text, keyPath);
  if (!t) return text;
  for (let i = t.start + 1; i < t.end; i++) {
    const m = t.lines[i].match(/^(\s*enabled\s*=\s*)(true|false)(\s*(#.*)?)$/);
    if (!m) continue;
    if (m[2] === String(value)) return text;
    t.lines[i] = `${m[1]}${value}${m[3]}`;
    return t.lines.join('\n');
  }
  return text;
}

const configFile = codexHome => path.join(codexHome, 'config.toml');

// marketplaceSource(codexHome) — the folder Codex reads Brain's plugin from, or null
function marketplaceSource(codexHome) {
  const v = tableValue(readText(configFile(codexHome)), ['marketplaces', MARKET], 'source');
  return typeof v === 'string' ? v : null;
}

// pluginEnabled(codexHome) — the user-level flag: true, false, or null when the file has no such table
function pluginEnabled(codexHome) {
  const v = tableValue(readText(configFile(codexHome)), ['plugins', PLUGIN], 'enabled');
  return typeof v === 'boolean' ? v : null;
}

// userServer(codexHome) — whether the user-level config holds a [mcp_servers.ruvnet-brain] block (D55: it must not)
const userServer = codexHome => hasTable(readText(configFile(codexHome)), ['mcp_servers', 'ruvnet-brain']);

// versionOf(manifestFile) — "version" in a plugin manifest, or null
function versionOf(file) {
  const v = (readJSON(file) || {}).version;
  return typeof v === 'string' && VER.test(v) ? v : null;
}

// sourceVersion(dir) — the plugin version a marketplace folder offers: the Codex manifest under its plugin/ folder (the
// package folder, or Brain's own copy), or null
const sourceVersion = dir => (dir ? versionOf(path.join(dir, 'plugin', '.codex-plugin', 'plugin.json')) : null);

// cacheVersions(codexHome) — [{version, dir}] Codex holds for the plugin, newest first
function cacheVersions(codexHome) {
  const root = path.join(codexHome, 'plugins', 'cache', MARKET, MARKET);
  let names = [];
  try { names = fs.readdirSync(root); } catch { return []; }
  return names.map(n => ({ version: versionOf(path.join(root, n, '.codex-plugin', 'plugin.json')), dir: path.join(root, n) }))
    .filter(e => e.version).sort((a, b) => cmp(b.version, a.version));
}

// installed(codexHome) — {marketplace, cache, oldest}: the versions of the two user-level pieces and the lower of them
// (null when a piece is missing). The updater calls the plugin current only when both have caught up with the pin
function installed(codexHome) {
  const marketplace = sourceVersion(marketplaceSource(codexHome));
  const cache = (cacheVersions(codexHome)[0] || {}).version || null;
  const oldest = marketplace && cache ? (cmp(marketplace, cache) <= 0 ? marketplace : cache) : null;
  return { marketplace, cache, oldest };
}

// packageDir(version, run) — the mise install folder of npm:ruvnet-brain@version that holds the plugin, or null.
// run(cmd, args) → {status, stdout}; mise's npm backend puts it under node_modules/ (aube) or lib/node_modules/ (npm)
function packageDir(version, run = defaultRun) {
  const r = run('mise', ['where', `npm:ruvnet-brain@${version}`]);
  const base = r.status === 0 ? String(r.stdout).trim().split('\n').pop() : '';
  if (!base) return null;
  for (const d of [path.join(base, 'node_modules', 'ruvnet-brain'), path.join(base, 'lib', 'node_modules', 'ruvnet-brain')]) {
    if (versionOf(path.join(d, 'plugin', '.codex-plugin', 'plugin.json')) === version && fs.existsSync(path.join(d, '.claude-plugin', 'marketplace.json'))) return d;
  }
  return null;
}

function defaultRun(cmd, args, o = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: o.timeout || 120000, env: { ...process.env, ...(o.env || {}) }, stdio: ['ignore', 'pipe', 'pipe'] });
  return { status: r.error ? 127 : r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// hookTrust(codexHome, packageFolder, run) — {total, trusted, held, untrusted} for the Brain hooks Codex would run from its
// cache, by Brain's own hook hash (the package's scripts/codex-hook-trust.mjs, read-only), or null when that can't be read.
//   trusted    a trusted_hash that equals the hook's hash now
//   held       a trusted_hash that differs: the owner reviewed an older hook, and Codex holds the new one until reviewed
//   untrusted  a hook with no trusted_hash at all
// Codex 0.164+ also holds every hook of a plugin whose bytes changed (Brain #492); that is Codex's own rule and can't be
// read from files, so "trusted" here means the hash matches, not that Codex will run it
function hookTrust(codexHome, packageFolder, run = defaultRun) {
  const cache = cacheVersions(codexHome)[0];
  const helper = packageFolder && path.join(packageFolder, 'scripts', 'codex-hook-trust.mjs');
  if (!cache || !helper || !fs.existsSync(helper)) return null;
  const hooksFile = path.join(cache.dir, 'hooks', 'codex-hooks.json');
  if (!fs.existsSync(hooksFile)) return null;
  const script = `
    import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
    const { codexHookIdentities } = await import(pathToFileURL(process.argv[1]).href);
    const ids = codexHookIdentities(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
    process.stdout.write(JSON.stringify([...ids]));`;
  const r = run(process.execPath, ['--input-type=module', '-e', script, helper, hooksFile], { timeout: 20000 });
  if (r.status !== 0) return null;
  let ids;
  try { ids = new Map(JSON.parse(r.stdout)); } catch { return null; }
  const trusted = new Map();
  let key = null;
  for (const l of (readText(configFile(codexHome)) || '').split('\n')) {
    const h = headerPath(l);
    if (h) { key = h.length === 3 && h[0] === 'hooks' && h[1] === 'state' ? h[2] : null; continue; }
    const m = key && l.match(/^\s*trusted_hash\s*=\s*"([^"]*)"/);
    if (m) { trusted.set(key, m[1]); key = null; }
  }
  const out = { total: ids.size, trusted: 0, held: 0, untrusted: 0 };
  for (const [k, hash] of ids) {
    if (!trusted.has(k)) out.untrusted++;
    else if (trusted.get(k) === hash) out.trusted++;
    else out.held++;
  }
  return out;
}

// driftLines({codexHome, miseVersion, miseDir, run}) — [{level, msg}] for `steward ai drift`: the user-level pieces against
// the pin. Nothing is reported for a machine whose Codex has never held Brain's plugin (no marketplace, cache or flag).
// miseDir: the folder of the pinned package that holds the plugin (packageDir), or null
/** @param {{ codexHome: string, miseVersion?: string, miseDir?: string | null, run?: typeof defaultRun }} o */
function driftLines(o) {
  const { codexHome, miseVersion, miseDir, run } = o;
  /** @type {Array<{ level: string, msg: string }>} */
  const lines = [];
  const text = readText(configFile(codexHome)) || '';
  const src = marketplaceSource(codexHome);
  const cache = cacheVersions(codexHome);
  if (!src && !cache.length && !hasTable(text, ['plugins', PLUGIN])) return lines;
  const fix = 'steward sc upgrade (the [[updater]] brain-codex)';
  if (!miseVersion) {
    lines.push({ level: 'info', msg: 'Codex plugin: no mise version of npm:ruvnet-brain to compare with' });
  } else {
    const want = miseDir ? real(miseDir) : null;
    if (!src) lines.push({ level: 'DRIFT', msg: `Codex has no marketplace "${MARKET}" but holds its plugin: ${fix}` });
    else if (!fs.existsSync(src)) lines.push({ level: 'DRIFT', msg: `Codex marketplace "${MARKET}" reads ${src}, which doesn't exist: ${fix}` });
    else {
      const have = sourceVersion(src);
      if (have !== miseVersion) lines.push({ level: 'DRIFT', msg: `Codex marketplace "${MARKET}" offers Brain ${have || 'no plugin'}, the mise pin is ${miseVersion} (${src}): ${fix}` });
      else if (want && real(src) !== want) lines.push({ level: 'DRIFT', msg: `Codex marketplace "${MARKET}" reads ${src}, not the pinned package ${want}: ${fix}` });
      else lines.push({ level: 'ok', msg: `Codex marketplace "${MARKET}" reads the pinned package (${miseVersion})` });
    }
    const c = cache[0];
    if (!c) lines.push({ level: 'DRIFT', msg: `Codex has no cached copy of the Brain plugin: ${fix}` });
    else if (c.version !== miseVersion) lines.push({ level: 'DRIFT', msg: `Codex's cached Brain plugin is ${c.version}, the mise pin is ${miseVersion}: ${fix}` });
    else lines.push({ level: 'ok', msg: `Codex's cached Brain plugin is ${c.version} (matches the mise pin)` });
    if (cache.length > 1) lines.push({ level: 'WARN', msg: `Codex holds ${cache.length} cached Brain plugin versions (${cache.map(e => e.version).join(', ')}); only the newest is used` });
  }
  if (pluginEnabled(codexHome) === true) lines.push({ level: 'DRIFT', msg: `~/.codex/config.toml turns the Brain plugin on for every project (D55): set [plugins."${PLUGIN}"] enabled = false; \`codex plugin add\` sets it true, and the updater sets it back` });
  if (userServer(codexHome)) lines.push({ level: 'DRIFT', msg: '~/.codex/config.toml has a [mcp_servers.ruvnet-brain] block, which loads Brain in every Codex session (D55): remove it' });
  const trust = miseDir ? hookTrust(codexHome, miseDir, run) : null;
  if (trust && cache[0] && cache[0].version === miseVersion) {
    if (trust.held || trust.untrusted) lines.push({ level: 'WARN', msg: `${trust.held + trust.untrusted} of ${trust.total} Brain hook(s) need your review in Codex (${trust.held} changed since you accepted them, ${trust.untrusted} new): start Codex in a project that has Brain and accept them; the steward never accepts hooks for you` });
    else lines.push({ level: 'ok', msg: `all ${trust.total} Brain hooks match what you accepted in Codex` });
  }
  return lines;
}

module.exports = {
  MARKET, PLUGIN, cmp, tableValue, hasTable, setEnabled, marketplaceSource, pluginEnabled, userServer, sourceVersion,
  cacheVersions, installed, packageDir, hookTrust, driftLines, defaultRun, real,
};
