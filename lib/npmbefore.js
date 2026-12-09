#!/usr/bin/env node
// npm's --before for an npm -g hybrid install (D89): every dependency npm resolves must be at least the release-age gate's
// days old, as the hybrid itself is. Without it, a pinned, gated hybrid still pulls sub-dependencies published hours ago
// (2026-11-16: ruflo@3.77.0 would have taken six under 3 days old).
//   - the cutoff is now minus [policy] min_release_age_days
//   - when the pinned version itself is newer than that (a security exception), the cutoff moves to just after its own
//     publish time, so npm can still find it; its dependencies are then those of that moment, never newer
//   - and just after the newest of the dependencies it names with an exact version (D89 follow-up, 2026-12-09:
//     ruflo@3.85.0 was published five minutes before its exact-pinned @claude-flow/cli@3.85.0, so npm said the core
//     package did not exist). Those are part of the release. Ranges stay behind the cutoff.
//   - npm view's time answer is an object, or (npm 12) a one-element array holding it; both are read
// Usage: npmbefore.js <days> [<name> <version>]   prints the ISO cutoff. DRY_RUN=1: npm isn't asked.
const { execFileSync } = require('child_process');

// The walk's limits: how far down exact pins it follows, and how many npm lookups it makes in all. A release whose set
// is bigger or deeper keeps the cutoff found so far (npm then says which package it cannot find).
const MAX_DEPTH = 3;
const MAX_LOOKUPS = 30;
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// times(text) — {version: ISO} from `npm view <name> time --json`, an object or an array of them; {} when unreadable
function times(text) {
  try {
    const j = JSON.parse(text);
    const t = Array.isArray(j) ? Object.assign({}, ...j.filter(x => x && typeof x === 'object')) : j;
    return t && typeof t === 'object' ? t : {};
  } catch { return {}; }
}

// pins(text) — {name: version} for the dependencies and optionalDependencies a package names with an exact version, from
// `npm view <name>@<version> dependencies optionalDependencies --json` (an object, or npm 12's array of them); {} when
// unreadable. Peer dependencies and ranges are left out: they are not part of the release.
function pins(text) {
  let j;
  try { j = JSON.parse(text); } catch { return {}; }
  const out = {};
  for (const o of Array.isArray(j) ? j : [j]) {
    for (const key of ['dependencies', 'optionalDependencies']) {
      const d = o && typeof o === 'object' ? o[key] : null;
      if (!d || typeof d !== 'object') continue;
      for (const [n, spec] of Object.entries(d)) if (typeof spec === 'string' && EXACT.test(spec)) out[n] = spec;
    }
  }
  return out;
}

// before(days, published, now) — the ISO cutoff: now minus days, or one second after published when that is later
function before(days, published, now = new Date()) {
  let t = now.getTime() - Number(days) * 864e5;
  const p = Date.parse(published || '');
  if (Number.isFinite(p) && p + 1000 > t) t = p + 1000;
  return new Date(t).toISOString();
}

// cutoff(days, name, version, now, view) — before() for a pinned version, widened when that version is newer than the
// gate to one second after its newest exact-pinned dependency, followed down newer-than-the-gate pins only.
// view = { times(name) → {version: ISO}, pins(name, version) → {name: version} }
function cutoff(days, name, version, now = new Date(), view = npmView()) {
  const gate = now.getTime() - Number(days) * 864e5;
  let cut = Date.parse(before(days, view.times(name)[version] || '', now));
  if (cut <= gate) return new Date(cut).toISOString();   // the pin is older than the gate: nothing newer to find
  let lookups = 0;
  let level = [[name, version]];
  const seen = new Set([`${name}@${version}`]);
  for (let depth = 0; depth < MAX_DEPTH && level.length && lookups < MAX_LOOKUPS; depth++) {
    const next = [];
    for (const [n, v] of level) {
      if (lookups >= MAX_LOOKUPS) break;
      lookups++;
      for (const [dn, dv] of Object.entries(view.pins(n, v))) {
        const key = `${dn}@${dv}`;
        if (seen.has(key) || lookups >= MAX_LOOKUPS) continue;
        seen.add(key);
        lookups++;
        const p = Date.parse(view.times(dn)[dv] || '');
        if (!Number.isFinite(p) || p <= gate) continue;   // older than the gate: inside the window already
        if (p + 1000 > cut) cut = p + 1000;
        next.push([dn, dv]);
      }
    }
    level = next;
  }
  return new Date(cut).toISOString();
}

// npmView() — the real lookups, through `npm view`; an unreadable answer is {} and the walk goes on without it
function npmView() {
  const ask = args => execFileSync('npm', ['view', ...args, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000 });
  const seen = new Map();
  return {
    times: n => {
      if (!seen.has(n)) { let t = {}; try { t = times(ask([n, 'time'])); } catch { /* unreadable */ } seen.set(n, t); }
      return seen.get(n);
    },
    pins: (n, v) => { try { return pins(ask([`${n}@${v}`, 'dependencies', 'optionalDependencies'])); } catch { return {}; } },
  };
}

module.exports = { times, pins, before, cutoff };

if (require.main === module) {
  const [days, name, version] = process.argv.slice(2);
  if (!/^\d+$/.test(days || '')) { console.error('usage: npmbefore.js <days> [<name> <version>]'); process.exit(2); }
  if (name && version && process.env.DRY_RUN !== '1') console.log(cutoff(days, name, version));
  else console.log(before(days, ''));
}
