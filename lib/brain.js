#!/usr/bin/env node
// RuvNet Brain health checks for `steward ai drift` (D55, D110): fast offline file checks plus D55-aware
// interpretation of `ruvnet-brain --doctor --json`. Pure helpers so tests run offline in a throwaway HOME.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const readJSON = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const sha256File = file => { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; } };

// medianStoreDate(source) — Brain dates its knowledge base by the middle build date across its stores.
// Returns { iso: 'YYYY-MM-DD', count, ms } or null when SOURCE.json carries no dated stores.
function medianStoreDate(source) {
  const raw = source && source.stores;
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : [];
  const times = list.map(s => Date.parse((s && s.builtUtc) || '')).filter(Number.isFinite).sort((a, b) => a - b);
  if (!times.length) return null;
  const ms = times[Math.floor(times.length / 2)];
  return { iso: new Date(ms).toISOString().slice(0, 10), count: times.length, ms };
}

// kbInfo(kbSourcePath) — corpus build date, tag and median store date from SOURCE.json (mtime fallback when absent).
function kbInfo(kbSourcePath) {
  if (!kbSourcePath || !fs.existsSync(kbSourcePath)) return null;
  const source = readJSON(kbSourcePath) || {};
  const builtMs = Date.parse(source.builtUtc || '');
  const hasBuilt = Number.isFinite(builtMs);
  const builtDate = hasBuilt ? new Date(builtMs).toISOString().slice(0, 10) : fs.statSync(kbSourcePath).mtime.toISOString().slice(0, 10);
  const median = medianStoreDate(source);
  const tag = source.corpusReleaseTag || source.releaseTag || null;
  const brainVersion = source.brainVersion || null;
  const parts = [];
  if (hasBuilt || median) {
    if (tag) parts.push(`corpus ${tag}`);
    if (median) parts.push(`median store ${median.iso} across ${median.count} stores`);
  }
  const msg = parts.length
    ? `knowledge base last updated ${builtDate} (${parts.join(', ')}; steward sc upgrade keeps it current: [[updater]] brain-kb, after brain-spine moves the hooks)`
    : `knowledge base last updated ${builtDate} (steward sc upgrade keeps it current: [[updater]] brain-kb, after brain-spine moves the hooks)`;
  return { builtDate, median, tag, brainVersion, msg };
}

/**
 * offlineChecks(opts) — deterministic local checks (<10ms, no network):
 *   1. KB corpus date and median store date (SOURCE.json)
 *   2. knowledge-signature.json bound to live kb/COVERAGE.json
 *   3. Stale host-convergence.json left by Brain's global installer (D55)
 *   4. Claude Code installed_plugins.json (user + project scopes) vs mise current npm:ruvnet-brain
 * @param {{ kbSourcePath?: string, claudeDir?: string, miseVersion?: string }} opts
 * @returns {{ lines: Array<{ level: string, msg: string }>, coveredIds: Set<string> }}
 */
function offlineChecks({ kbSourcePath, claudeDir, miseVersion } = {}) {
  /** @type {Array<{ level: string, msg: string }>} */
  const lines = [];
  /** @type {Set<string>} */
  const coveredIds = new Set();

  if (kbSourcePath && fs.existsSync(kbSourcePath)) {
    const info = kbInfo(kbSourcePath);
    if (info) lines.push({ level: 'info', msg: info.msg });
    const kbDir = path.dirname(kbSourcePath);
    const brainHome = path.dirname(kbDir);
    const covPath = path.join(kbDir, 'COVERAGE.json');
    if (fs.existsSync(covPath)) {
      const liveSha = sha256File(covPath);
      const sigPath = path.join(brainHome, 'knowledge-signature.json');
      if (fs.existsSync(sigPath)) {
        const sig = readJSON(sigPath);
        const valid = Boolean(sig && sig.coverageSha256 && liveSha && sig.coverageSha256 === liveSha && sig.bundleSha256);
        if (valid) {
          lines.push({ level: 'ok', msg: `knowledge signature verified (${sig.releaseTag || 'live KB'}, ${String(sig.verifiedAt || '').slice(0, 10) || 'recorded'})` });
        } else {
          coveredIds.add('knowledge');
          lines.push({ level: 'DRIFT', msg: `knowledge signature mismatch (knowledge-signature.json ${sig && sig.releaseTag ? sig.releaseTag : 'unreadable'} does not match live COVERAGE.json; steward sc upgrade runs [[updater]] brain-kb)` });
        }
      } else {
        lines.push({ level: 'WARN', msg: 'knowledge-signature.json is missing (the next steward sc upgrade applying [[updater]] brain-kb will record it)' });
      }
    }
    const convPath = path.join(brainHome, 'host-convergence.json');
    if (fs.existsSync(convPath)) {
      const conv = readJSON(convPath);
      const desired = conv && conv.desiredVersion;
      if (!desired || (miseVersion && desired !== miseVersion)) {
        coveredIds.add('host-convergence');
        lines.push({ level: 'DRIFT', msg: `stale host-convergence.json (${desired || 'unreadable'}${miseVersion ? ` ≠ mise ${miseVersion}` : ''}); Brain's global installer wrote it — back up and remove ~/.cache/ruvnet-brain/host-convergence.json (D55)` });
      }
    }
  }

  if (miseVersion && claudeDir) {
    const reg = readJSON(path.join(claudeDir, 'plugins', 'installed_plugins.json'));
    const raw = reg && reg.plugins && reg.plugins['ruvnet-brain@ruvnet-brain'];
    const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
    if (entries.length) {
      const stale = entries.filter(e => e && e.version !== miseVersion);
      if (stale.length) {
        for (const e of stale) {
          const scope = e.scope || 'user';
          const where = scope === 'project' && e.projectPath ? `project ${e.projectPath}` : scope;
          const fix = scope === 'project' && e.projectPath
            ? `cd ${e.projectPath} && claude plugin update ruvnet-brain@ruvnet-brain --scope project`
            : `claude plugin update ruvnet-brain@ruvnet-brain --scope ${scope}`;
          lines.push({ level: 'DRIFT', msg: `Claude plugin ruvnet-brain@ruvnet-brain (${where}) is ${e.version || 'unknown'}, mise pins ${miseVersion}: ${fix}` });
        }
      } else {
        lines.push({ level: 'ok', msg: `Claude plugin ruvnet-brain@ruvnet-brain: ${miseVersion} across ${entries.length} scope(s) (matches mise pin)` });
      }
    }
  }

  return { lines, coveredIds };
}

// parseDoctorJson(stdout) — extract the trailing JSON verdict from `ruvnet-brain --doctor --json` (human prose precedes it).
function parseDoctorJson(stdout) {
  const s = String(stdout || '').trim();
  if (!s) return null;
  try {
    const j = JSON.parse(s);
    return j && typeof j === 'object' ? j : null;
  } catch { /* prose precedes the JSON payload */ }
  const idx = s.lastIndexOf('\n{\n');
  const start = idx >= 0 ? idx + 1 : s.lastIndexOf('\n{');
  if (start < 0) return null;
  try {
    const j = JSON.parse(s.slice(start));
    return j && typeof j === 'object' ? j : null;
  } catch { return null; }
}

/**
 * interpretDoctor(doc, opts) — translate `ruvnet-brain --doctor --json` into steward drift lines:
 *   - skips `codex` when `brain` is kept off at user level (D55)
 *   - separates `cruft` into WARN for `spine-generation` (kept by D110 `--no-gc`) vs DRIFT for everything else
 *   - deduplicates IDs already reported as DRIFT by offlineChecks
 * @param {any} doc
 * @param {{ userOffCodex?: boolean, coveredIds?: Set<string> }} [opts]
 * @returns {Array<{ level: string, msg: string }>}
 */
function interpretDoctor(doc, opts = {}) {
  const userOffCodex = opts.userOffCodex !== false;
  const coveredIds = opts.coveredIds || new Set();
  if (!doc || !Array.isArray(doc.lines)) return [{ level: 'WARN', msg: 'doctor: unreadable JSON from ruvnet-brain --doctor --json' }];
  /** @type {Array<{ level: string, msg: string }>} */
  const out = [];
  for (const l of doc.lines) {
    if (!l || l.state !== 'fail') continue;
    if (l.id === 'codex' && userOffCodex) continue;
    if (l.id === 'cruft') {
      const items = doc.footprint && Array.isArray(doc.footprint.cruft) ? doc.footprint.cruft : null;
      if (!items || !items.length) {
        out.push({ level: 'DRIFT', msg: `doctor [cruft]: ${l.detail}` });
        continue;
      }
      const spine = items.filter(c => c && c.kind === 'spine-generation');
      const other = items.filter(c => !c || c.kind !== 'spine-generation');
      if (other.length) {
        const names = other.map(c => `${c && c.kind ? c.kind : 'unknown'}:${path.basename(String((c && c.path) || '?'))}`).join(', ');
        out.push({ level: 'DRIFT', msg: `doctor [cruft]: ${other.length} stale item(s) (${names})` });
      }
      if (spine.length) {
        const names = spine.map(c => path.basename(String(c.path || '?'))).join(', ');
        out.push({ level: 'WARN', msg: `doctor [cruft]: ${spine.length} unreferenced spine generation(s) kept by brain-spine --no-gc (${names}); prune with update-apply.mjs --gc` });
      }
      continue;
    }
    if (coveredIds.has(l.id)) continue;
    out.push({ level: 'DRIFT', msg: `doctor [${l.id}]: ${l.detail} (managed by steward sc upgrade: brain-spine / brain-kb; never run Brain's global installer under D55)` });
  }
  if (!out.length) out.push({ level: 'ok', msg: `doctor: all non-D55 checks ok${userOffCodex ? ' (codex expected off per D55)' : ''}` });
  return out;
}

module.exports = { medianStoreDate, kbInfo, offlineChecks, parseDoctorJson, interpretDoctor };
