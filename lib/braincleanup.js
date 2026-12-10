// What a Brain move leaves behind, and the guards that say when each piece is safe to move aside (D113). Pure file reads:
// `candidates(env)` lists what is eligible and why; `kept(env)` lists what looked like a candidate and why it stays.
// Nothing here changes a file: ai-tooling/bin/brain-cleanup.js moves them, into a dated folder, and can move them back.
// Never a candidate: anything Brain or a hook may be using now (the active spine version and the one before it, which
// `update-apply --rollback` needs), mise's old installs (`steward sc prune` removes them after the soak), the live
// hook shim, and config branches (the owner's call).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DAY = 86400e3;
const AGE = { codex: 7, transaction: 7, backup: 14, rescued: 30 };   // days a piece must have been idle
const KEEP_BACKUPS = 2;                                              // newest receipts kept per updater

const stat = p => { try { return fs.lstatSync(p); } catch { return null; } };
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const names = p => { try { return fs.readdirSync(p).sort(); } catch { return []; } };
// kilobytes on disk, by du (a folder of many small files); 0 when it can't be read
function kb(p) { try { return parseInt(execFileSync('du', ['-sk', p], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split(/\s/)[0], 10) || 0; } catch { return 0; } }
const ageDays = (p, now) => { const s = stat(p); return s ? Math.max(0, (now - s.mtimeMs) / DAY) : 0; };   // never negative: a folder touched a moment ago is 0 days old

// textOf(files) — the text of every file that can be read, joined (what a path must not appear in)
const textOf = files => files.map(f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }).join('\n');

// candidates(env) — env: { cache, state, codexHome, projectConfigs: [.codex/config.toml…], now }
// → { items: [{ class, from, why, kb }], kept: [{ from, why }] }
function candidates(env) {
  const { cache, state, codexHome, now = Date.now() } = env;
  const items = [];
  const kept = [];
  const add = (cls, from, why) => items.push({ class: cls, from, why, kb: kb(from) });
  const keep = (from, why) => kept.push({ from, why });

  // 1. the copy of the Codex plugin Brain's installer wrote: only when nothing reads it (the user's marketplace and every
  //    project's server), and the move to the pinned package (brain-codex) is a week old
  const market = path.join(cache, 'codex-marketplace');
  if (stat(market)) {
    const readers = [];
    const user = textOf([path.join(codexHome, 'config.toml')]);
    if (user.includes(market)) readers.push('the user-level Codex marketplace');
    const pc = (env.projectConfigs || []).filter(f => textOf([f]).includes(market));
    if (pc.length) readers.push(`${pc.length} project .codex/config.toml file(s), e.g. ${pc[0]}`);
    const rc = names(path.join(state, 'backups')).filter(n => n.startsWith('updater-brain-codex-')).pop();
    const recent = rc && ageDays(path.join(state, 'backups', rc), now) < AGE.codex;
    if (readers.length) keep(market, `still read by ${readers.join(' and ')}`);
    else if (recent) keep(market, `Codex moved to the pinned package less than ${AGE.codex} days ago (${rc})`);
    else add('codex-marketplace', market, 'nothing reads it: Codex runs the pinned package');
  }

  // 2. spine versions: not the active one, not the one before it (Brain's own rollback needs it), not part of a running flip
  const active = readJson(path.join(cache, 'active.json'));
  const txn = readJson(path.join(cache, 'update-txn.json'));
  const inUse = new Set([active && active.version, active && active.previous && active.previous.version].filter(Boolean));
  if (txn && txn.state && txn.state !== 'done') for (const v of [txn.from, txn.to]) if (v) inUse.add(v);
  if (!active) keep(path.join(cache, 'versions'), 'no active.json: which version is live is unknown');
  else for (const v of names(path.join(cache, 'versions'))) {
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v)) continue;
    const dir = path.join(cache, 'versions', v);
    if (inUse.has(v)) keep(dir, v === active.version ? 'the live version' : 'the version before the live one: `update-apply --rollback` needs it');
    else add('spine-version', dir, `neither live nor the one before it (live ${active.version})`);
  }

  // 3. knowledge-base update transactions that finished long ago
  const tdir = path.join(cache, '.kb.update-transactions');
  for (const n of names(tdir)) {
    const dir = path.join(tdir, n);
    const d = ageDays(dir, now);
    if (d < AGE.transaction) keep(dir, `a knowledge-base update from ${Math.floor(d)} day(s) ago (kept ${AGE.transaction})`);
    else add('kb-transaction', dir, `${Math.floor(d)} days old`);
  }

  // 4. the steward's own backups of Brain updaters: the newest few stay for a rollback; older ones go once they are old
  const backups = path.join(state, 'backups');
  const byUpdater = {};
  for (const n of names(backups)) { const m = n.match(/^updater-(brain-[a-z]+)-\d/); if (m) (byUpdater[m[1]] = byUpdater[m[1]] || []).push(n); }
  for (const list of Object.values(byUpdater)) {
    list.sort();   // names carry the UTC stamp, so sorted is oldest first
    list.slice(0, Math.max(0, list.length - KEEP_BACKUPS)).forEach(n => {
      const dir = path.join(backups, n);
      const d = ageDays(dir, now);
      if (d < AGE.backup) keep(dir, `a backup from ${Math.floor(d)} day(s) ago (kept ${AGE.backup})`);
      else add('updater-backup', dir, `${Math.floor(d)} days old, and a newer one of the same updater exists`);
    });
    for (const n of list.slice(Math.max(0, list.length - KEEP_BACKUPS))) keep(path.join(backups, n), `one of the newest ${KEEP_BACKUPS} backups of its updater: a rollback uses it`);
  }

  // 5. a copy of the knowledge base an earlier install set aside
  const rescued = path.join(cache, 'kb-copy-rescued');
  for (const n of names(rescued)) {
    const dir = path.join(rescued, n);
    const d = ageDays(dir, now);
    if (d < AGE.rescued) keep(dir, `set aside ${Math.floor(d)} day(s) ago (kept ${AGE.rescued})`);
    else add('kb-rescued', dir, `set aside ${Math.floor(d)} days ago`);
  }
  return { items, kept };
}

module.exports = { candidates, AGE, KEEP_BACKUPS };
