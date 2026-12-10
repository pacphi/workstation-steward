// Where a Codex MCP server's script must point (D112): the [[codex_server_path]] entries `steward ai approvals` fixes and
// `steward ai drift` checks. The engine names no tool; a tool opts in with an entry, in the engine's
// ai-tooling/codex-server-defaults.toml or the owner's ai-tooling.toml (an entry with the same `server` replaces the default;
// `off = true` drops it). An entry:
//   server       the server's name in a project's .codex/config.toml ([mcp_servers.<server>])
//   script       the path its first argument must be; or script_from, a dotted key in ai-tooling.toml that holds it
//   replaces     regular expressions for the paths the steward or the tool's installer wrote: only those are replaced; any other path is
//                the owner's, is kept and is listed
//   why          one line
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('./config.js');

const DEFAULTS = path.join(__dirname, '..', 'ai-tooling', 'codex-server-defaults.toml');
const toml = f => { try { return JSON.parse(execFileSync('yq', ['-p', 'toml', '-o', 'json', '.', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) || {}; } catch { return {}; } };
const dotted = (obj, key) => String(key).split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);

// problems(e) — what is wrong with an entry (it is left out and reported)
function problems(e) {
  if (!e || typeof e !== 'object') return ['must be a table'];
  const bad = [];
  if (typeof e.server !== 'string' || !/^[A-Za-z0-9_-]+$/.test(e.server)) bad.push('server must be a server name');
  if (typeof e.script !== 'string' && typeof e.script_from !== 'string') bad.push('script (a path) or script_from (a policy key) is missing');
  if (!Array.isArray(e.replaces) || e.replaces.some(r => typeof r !== 'string')) bad.push('replaces must list regular expressions');
  else for (const r of e.replaces) { try { new RegExp(r); } catch { bad.push(`replaces: ${r} is not a regular expression`); } }
  if (typeof e.why !== 'string' || !e.why.trim()) bad.push('why is missing');
  return bad;
}

// merge(defaults, mine, pol) — { entries: [{server, script, replaces: [RegExp], why, source}], warnings } (pure; pol is the
// filled ai-tooling.toml, for script_from)
function merge(defaults, mine, pol = {}) {
  const warnings = [];
  const by = new Map();
  for (const e of defaults || []) if (e && e.server) by.set(e.server, { ...e, source: 'default' });
  for (const e of mine || []) {
    if (!e || typeof e.server !== 'string') { warnings.push('a [[codex_server_path]] entry without a server was left out'); continue; }
    if (e.off === true) { if (!by.delete(e.server)) warnings.push(`codex_server_path ${e.server}: off = true matches no entry`); continue; }
    by.set(e.server, { ...e, source: 'yours' });
  }
  const entries = [];
  for (const e of by.values()) {
    const bad = problems(e);
    const script = typeof e.script === 'string' ? e.script : dotted(pol, e.script_from);
    if (!bad.length && typeof script !== 'string') bad.push(`${e.script_from} is not set in ai-tooling.toml`);
    if (bad.length) { warnings.push(`codex_server_path ${e.server || '?'}: ${bad.join('; ')}; left out`); continue; }
    entries.push({ server: e.server, script: C.untilde(script), replaces: e.replaces.map(r => new RegExp(r)), why: e.why, source: e.source });
  }
  return { entries, warnings };
}

// load(pol) — the merged entries for this machine; pol is C.policy('ai-tooling/ai-tooling.toml')
function load(pol) {
  const ph = C.placeholders();
  return merge(C.fill(toml(DEFAULTS).codex_server_path || [], ph), (pol || {}).codex_server_path, pol || {});
}

module.exports = { problems, merge, load };
