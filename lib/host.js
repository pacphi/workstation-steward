#!/usr/bin/env node
// The host policy the supply chain checks (D40): the engine's shared defaults (supply-chain/host-defaults.toml) under
// the instance's own supply-chain/host.toml. A plain value: the instance wins. A list (always_current, vendored_node,
// vendored_node_dirs): the instance adds. A named entry ([[distrusted_root]], [[ioc]], [[updater]], [[advisory_feed]]):
// the instance adds, or replaces the default with the same name. An [[updater]] or [[advisory_feed]] that's incomplete
// (lib/updaters.js and lib/vulns.js problems) is left out and reported. [off] in the instance turns defaults off by name
// or value. security_exception, hold (D93) and advisory_ignore are the instance's alone (an incomplete hold or
// advisory_ignore is left out and reported). Each merged value records its source, and an [off] that matches no default is reported.
// Platforms (R5c): an entry that holds on some platforms only says so with `platforms = ["macos"]` (a named entry, a
// security_exception, or a list item written as a table: { name = "…", platforms = [...] }, or path = for a path);
// without the key it holds everywhere. Entries for another platform are left out here and shown as elsewhere.
// Usage: host.js --json       the merged policy as JSON, the shape host.toml has (lib/lib.sh host_json reads it)
//        host.js              which value came from where: default, yours, or off
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('./config.js');
const PL = require('./platform.js');
const U = require('./updaters.js');
const V = require('./vulns.js');

const DEFAULTS_FILE = path.join(__dirname, '..', 'supply-chain', 'host-defaults.toml');
const LISTS = ['always_current', 'vendored_node', 'vendored_node_dirs'];
const NAMED = ['distrusted_root', 'ioc', 'updater', 'advisory_feed'];
const SCALARS = ['electron_supported_majors'];
// A settings table: each key the instance gives wins over the default's (the engine's host-defaults.toml); unknown keys
// and wrong kinds are reported and the default kept (lib/vulns.js settings)
const TABLES = { vulns: V.settings };

const toml = f => (fs.existsSync(f) ? JSON.parse(execFileSync('yq', ['-p', 'toml', '-o', 'json', '.', f], { encoding: 'utf8' })) || {} : {});

// holdProblems(e) — what is wrong with a [[hold]] entry (D93): it names one tool by kind and name, says why, and expires
const HOLD_KINDS = ['formula', 'cask', 'mise', 'apt', 'dnf', 'zypper'];
function holdProblems(e) {
  if (!e || typeof e !== 'object') return ['must be a table'];
  const bad = [];
  if (!HOLD_KINDS.includes(e.kind)) bad.push(`kind must be ${HOLD_KINDS.join(', ')}`);
  if (typeof e.name !== 'string' || !e.name) bad.push('name is missing');
  if (typeof e.why !== 'string' || !e.why.trim()) bad.push('why is missing');
  if (typeof e.expires !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.expires) || Number.isNaN(Date.parse(e.expires))) bad.push('expires must be a date, YYYY-MM-DD');
  return bad;
}

// value(item) — a list item's value: the string itself, or a table's name, path or value
const value = x => (x && typeof x === 'object' ? x.name ?? x.path ?? x.value : x);

// merge(defaults, mine, platform, family) — { policy, sources: [{key, item, source}], warnings } (pure; host.test.js).
// family is this machine's Linux family (lib/platform.js), for entries with `families` (D63); null elsewhere
function merge(defaults, mine, platform = PL.current(), family = platform === PL.current() ? PL.describe().family : null) {
  const off = mine.off || {};
  const sources = [], warnings = [];
  // here(e, key, src) — whether an entry holds on this platform; one that doesn't is recorded as elsewhere
  const here = (e, key, src) => {
    if (e && typeof e === 'object' && 'platforms' in e) {
      const bad = [].concat(e.platforms).filter(p => !PL.PLATFORMS.includes(p));
      if (!Array.isArray(e.platforms) || bad.length) warnings.push(`${key} ${value(e)}: platforms must list ${PL.PLATFORMS.join(', ')}${bad.length ? ` (not ${bad.join(', ')})` : ''}`);
    }
    if (e && typeof e === 'object' && 'families' in e) {
      const bad = [].concat(e.families).filter(f => !PL.FAMILIES.includes(f));
      if (!Array.isArray(e.families) || bad.length) warnings.push(`${key} ${value(e)}: families must list ${PL.FAMILIES.join(', ')}${bad.length ? ` (not ${bad.join(', ')})` : ''}`);
      // an older steward ignores families, so without platforms beside it the entry would hold everywhere there
      if (!('platforms' in e)) warnings.push(`${key} ${value(e)}: families needs platforms = ["linux"] too (an older steward ignores families and would apply the entry everywhere)`);
    }
    if (PL.applies(e, platform, family)) return true;
    const limits = [['platforms', e.platforms], ['families', e.families]].filter(([, v]) => v !== undefined).map(([k, v]) => `${k} = ${JSON.stringify(v)}`);
    sources.push({ key, item: String(value(e)), source: 'elsewhere', why: `${src}; ${limits.join(', ')}` });
    return false;
  };
  const policy = { security_exception: (mine.security_exception || []).filter(e => here(e, 'security_exception', 'yours')) };
  // [[hold]] (D93): yours alone. One tool kept at its version until a date, whatever the gate says; an incomplete one is left out
  policy.hold = (mine.hold || []).filter(e => {
    const bad = holdProblems(e);
    for (const p of bad) warnings.push(`hold ${(e && e.name) || '?'}: ${p}; left out`);
    return !bad.length && here(e, 'hold', 'yours');
  });
  policy.advisory_ignore = (mine.advisory_ignore || []).filter(e => {
    const bad = V.ignoreProblems(e);
    for (const p of bad) warnings.push(`advisory_ignore ${(e && e.id) || '?'}: ${p}; left out`);
    return !bad.length && here(e, 'advisory_ignore', 'yours');
  });
  for (const k of Object.keys(off)) if (![...LISTS, ...NAMED].includes(k)) warnings.push(`[off] ${k}: not a key that has defaults (${[...LISTS, ...NAMED].join(', ')})`);
  for (const k of SCALARS) {
    if (k in mine) { policy[k] = mine[k]; sources.push({ key: k, item: String(mine[k]), source: 'yours' }); }
    else if (k in defaults) { policy[k] = defaults[k]; sources.push({ key: k, item: String(defaults[k]), source: 'default' }); }
  }
  for (const [k, check] of Object.entries(TABLES)) {
    for (const [n, v] of Object.entries(defaults[k] || {})) if (!(n in (mine[k] || {}))) sources.push({ key: `${k}.${n}`, item: String(v), source: 'default' });
    for (const [n, v] of Object.entries(mine[k] || {})) sources.push({ key: `${k}.${n}`, item: String(v), source: 'yours' });
    const { values, problems } = check({ ...(defaults[k] || {}), ...(mine[k] || {}) });
    for (const p of problems) warnings.push(`[${k}] ${p}; the default is kept`);
    policy[k] = values;
  }
  for (const k of LISTS) {
    const offs = new Set(off[k] || []), said = new Set();
    const out = [];
    for (const x of defaults[k] || []) {
      const v = value(x);
      // one value can be a default on several platforms (firefox: a cask on macOS, a package on Linux): [off] turns
      // off all of them, and the report says it once
      if (offs.has(v)) { if (!said.has(v)) sources.push({ key: k, item: v, source: 'off' }); said.add(v); continue; }
      if (!here(x, k, 'default')) continue;
      out.push(v); sources.push({ key: k, item: v, source: 'default' });
    }
    for (const x of mine[k] || []) { const v = value(x); if (here(x, k, 'yours') && !out.includes(v)) { out.push(v); sources.push({ key: k, item: v, source: 'yours' }); } }
    for (const v of offs) if (!(defaults[k] || []).some(x => value(x) === v)) warnings.push(`[off] ${k}: "${v}" is not a default (a typo?)`);
    policy[k] = out;
  }
  for (const k of NAMED) {
    const offs = new Set(off[k] || []);
    const mineByName = new Map((mine[k] || []).filter(e => here(e, k, 'yours')).map(e => [e.name, e]));
    const out = [];
    for (const d of defaults[k] || []) {
      if (offs.has(d.name)) { sources.push({ key: k, item: d.name, source: 'off' }); continue; }
      if (!mineByName.has(d.name) && !here(d, k, 'default')) continue;
      if (mineByName.has(d.name)) { out.push({ ...mineByName.get(d.name), _source: 'yours' }); sources.push({ key: k, item: d.name, source: 'yours' }); mineByName.delete(d.name); }
      else { out.push({ ...d, _source: 'default' }); sources.push({ key: k, item: d.name, source: 'default' }); }
    }
    for (const e of mineByName.values()) { out.push({ ...e, _source: 'yours' }); sources.push({ key: k, item: e.name, source: 'yours' }); }
    for (const n of offs) if (!(defaults[k] || []).some(d => d.name === n)) warnings.push(`[off] ${k}: "${n}" is not a default (a typo?)`);
    policy[k] = out;
  }
  policy.updater = policy.updater.filter(u => {
    const bad = U.problems(u);
    for (const p of bad) warnings.push(`updater ${u.name} (${u._source}): ${p}; left out`);
    return !bad.length;
  });
  policy.advisory_feed = policy.advisory_feed.filter(f => {
    const bad = V.problems(f);
    for (const p of bad) warnings.push(`advisory_feed ${f.name || '?'} (${f._source}): ${p}; left out`);
    return !bad.length;
  });
  // an IOC that nothing can check on a platform it applies to would always read clean there (parity 0.4)
  for (const e of [...(defaults.ioc || []), ...(mine.ioc || [])]) {
    const where = blind(e);
    if (where.length) warnings.push(`ioc ${e.name}: nothing it lists can be checked on ${where.join(' or ')}${(e.environment || []).some(Boolean) ? ' (environment markers need Linux; add a file, process or package marker)' : ''}`);
  }
  return { policy, sources, warnings };
}

// The platforms the steward supports today, and where each kind of IOC marker can be checked (macOS shows no process
// environment). Windows joins when it is supported.
const SUPPORTED = ['macos', 'linux'];
const CHECKABLE = { files: SUPPORTED, processes: SUPPORTED, site_packages_files: SUPPORTED, docker_digests: SUPPORTED, environment: ['linux'] };
// blind(ioc) — the supported platforms it applies to on which none of its markers can be checked
const blind = e => (Array.isArray(e.platforms) ? e.platforms : SUPPORTED).filter(p => SUPPORTED.includes(p))
  .filter(p => !Object.entries(CHECKABLE).some(([k, on]) => on.includes(p) && [].concat(e[k] || []).some(Boolean)));

// load() — merge() of this engine's defaults and the instance's host.toml
const load = () => merge(toml(DEFAULTS_FILE), toml(C.instance('supply-chain/host.toml')));

module.exports = { merge, load, DEFAULTS_FILE, holdProblems };

if (require.main === module) {
  const { policy, sources, warnings } = load();
  if (process.argv.includes('--json')) { console.log(JSON.stringify(policy)); process.exit(0); }
  const count = s => sources.filter(x => x.source === s).length;
  const d = PL.describe();
  const where = d.platform === 'linux' ? `linux, ${d.distro ? `${d.distro}${d.version ? ` ${d.version}` : ''}` : 'unknown distribution'}, family ${d.family || 'unknown'}` : d.platform;
  console.log(`host policy (${where}): ${count('default')} default(s) from the engine, ${count('yours')} of yours, ${count('off')} turned off${count('elsewhere') ? `, ${count('elsewhere')} for other platforms` : ''}`);
  for (const s of sources) console.log(`  ${s.source.padEnd(9)} ${s.key.padEnd(20)} ${s.item}${s.why ? ` (${s.why})` : ''}`);
  for (const w of warnings) console.log(`  WARN ${w}`);
}
