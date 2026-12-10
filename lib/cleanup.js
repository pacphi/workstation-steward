// The generic core of `steward ai cleanup` (D113). It knows no tool. A tool that wants its leftovers moved aside declares a
// [[cleanup]] entry: the engine's shipped ai-tooling/cleanup-defaults.toml, or the owner's ai-tooling.toml (an entry with the
// same name replaces the default; `off = true` drops it). An entry:
//   name        the tool's name, the folder its pieces go under
//   when        a path that must exist, so the entry is active only where the tool is installed (optional)
//   candidates  a shell command that prints { "items": [{ "class", "path", "why" }], "keep": [{ "path", "why" }] }
//   why         one line: what this entry cleans
// The tool owns its guards: the command says which pieces are safe to move now and why the rest stay. The core owns what is the
// same for every tool: it checks each answer, sizes it, plans, asks once, MOVES (never deletes) into a dated folder with a
// manifest, runs the command again after the yes, and can move each piece back. A command comes only from the engine's defaults
// or the owner's own config, never from a project file.
const fs = require('fs');
const path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const C = require('./config.js');

const DEFAULTS = path.join(__dirname, '..', 'ai-tooling', 'cleanup-defaults.toml');
const MIN_DEPTH = 2;   // a piece is at least this many folders below the home folder: ~/.cache/<tool>, never ~/Documents or ~

const toml = f => { try { return JSON.parse(execFileSync('yq', ['-p', 'toml', '-o', 'json', '.', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) || {}; } catch { return {}; } };

// problems(e) — what is wrong with an entry (it is left out and reported)
function problems(e) {
  if (!e || typeof e !== 'object') return ['must be a table'];
  const bad = [];
  if (typeof e.name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(e.name)) bad.push('name must be lowercase letters, digits and dashes');
  if (typeof e.candidates !== 'string' || !e.candidates.trim()) bad.push('candidates (the command) is missing');
  if (typeof e.why !== 'string' || !e.why.trim()) bad.push('why is missing');
  if ('when' in e && (typeof e.when !== 'string' || !e.when)) bad.push('when must be a path');
  return bad;
}

// merge(defaults, mine) — { entries, warnings }: the owner's entry replaces the default with its name, `off = true` drops one
function merge(defaults, mine) {
  const warnings = [];
  const byName = new Map();
  for (const e of defaults || []) if (e && e.name) byName.set(e.name, { ...e, source: 'default' });
  for (const e of mine || []) {
    if (!e || typeof e.name !== 'string') { warnings.push('a [[cleanup]] entry without a name was left out'); continue; }
    if (e.off === true) { if (!byName.delete(e.name)) warnings.push(`cleanup ${e.name}: off = true matches no entry`); continue; }
    byName.set(e.name, { ...e, source: 'yours' });
  }
  const entries = [];
  for (const e of byName.values()) {
    const bad = problems(e);
    if (bad.length) warnings.push(`cleanup ${e.name || '?'}: ${bad.join('; ')}; left out`);
    else entries.push(e);
  }
  return { entries, warnings };
}

// load() — the merged entries, with {{NAME}} paths filled, for this machine
function load() {
  const ph = C.placeholders();
  const mine = (C.policy('ai-tooling/ai-tooling.toml') || {}).cleanup;
  return merge(C.fill(toml(DEFAULTS).cleanup || [], ph), mine);
}

const present = p => { try { fs.lstatSync(p); return true; } catch { return false; } };   // a dangling link is still a piece
const underHome = p => { const rel = path.relative(C.HOME, p); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).length : 0; };

// check(items, stateDir) — { ok: [{class, path, why}], refused: [{path, why}] }: what the core will move. A piece must be an
// absolute path that exists, below the home folder by at least MIN_DEPTH, not inside another piece, and not the steward's own
// cleanup folders; a symlink is moved as the link itself
function check(items, stateDir) {
  const ok = [], refused = [];
  const seen = new Set();
  for (const raw of items) {
    const p = raw && typeof raw.path === 'string' ? C.untilde(raw.path) : '';
    const why = (raw && typeof raw.why === 'string' && raw.why) || '';
    const cls = raw && typeof raw.class === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(raw.class) ? raw.class : null;
    const no = r => refused.push({ path: p || String(raw && raw.path), why: r });
    if (!cls) no('class must be lowercase letters, digits and dashes');
    else if (!p || !path.isAbsolute(p) || String(raw.path).split(/[\\/]/).includes('..')) no('the path must be absolute, with no ..');   // judged as written: untilde may already have resolved a ..
    else if (underHome(p) < MIN_DEPTH) no(`the path must be at least ${MIN_DEPTH} folders below your home folder`);
    else if (p === stateDir || p.startsWith(`${stateDir}${path.sep}cleanup-`)) no("that is the steward's own state or cleanup folder");
    else if (!present(p)) no('it does not exist');
    else if (seen.has(p)) no('listed twice');
    else { seen.add(p); ok.push({ class: cls, path: p, why }); }
  }
  // a piece inside another piece would be moved twice
  const keep = ok.filter(a => !ok.some(b => b !== a && a.path.startsWith(`${b.path}${path.sep}`)));
  for (const a of ok) if (!keep.includes(a)) refused.push({ path: a.path, why: 'it is inside another piece in the same answer' });
  return { ok: keep, refused };
}

// kb(p) — kilobytes on disk, by du; 0 when it can't be read
function kb(p) { try { return parseInt(execFileSync('du', ['-sk', p], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\s/)[0], 10) || 0; } catch { return 0; } }

// collect(entry, stateDir) — ran the entry's command: { entry, active, items, keep, refused, error }. `active` is false where
// the entry's `when` path is missing (the tool isn't installed here); `error` says why a command couldn't be used
function collect(entry, stateDir) {
  const out = { entry, active: true, items: [], keep: [], refused: [], error: null };
  if (entry.when && !fs.existsSync(C.untilde(entry.when))) { out.active = false; return out; }
  const r = spawnSync('bash', ['-c', entry.candidates], { encoding: 'utf8', env: { ...process.env, STEWARD_ENGINE: C.REPO_ROOT }, timeout: 120e3 });
  if (r.status !== 0) { out.error = `its command failed (${r.status === null ? 'did not finish' : `exit ${r.status}`}): ${(r.stderr || '').trim().split('\n').pop() || 'no message'}`; return out; }
  let j;
  try { j = JSON.parse(r.stdout); } catch { out.error = 'its command did not print JSON'; return out; }
  if (!j || !Array.isArray(j.items) || (j.keep !== undefined && !Array.isArray(j.keep))) { out.error = 'its answer must be { "items": [...], "keep": [...] }'; return out; }
  const c = check(j.items, stateDir);
  out.items = c.ok.map(i => ({ ...i, kb: kb(i.path) }));
  out.refused = c.refused;
  out.keep = (j.keep || []).filter(k => k && typeof k.path === 'string').map(k => ({ path: C.untilde(k.path), why: String(k.why || '') }));
  return out;
}

module.exports = { problems, merge, load, check, collect, kb, MIN_DEPTH };
