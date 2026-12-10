#!/usr/bin/env node
// Moves aside what a tool's move leaves behind, for the tools that declared a [[cleanup]] entry (D113, lib/cleanup.js). The
// engine names no tool: each entry's command says which pieces are safe now and why the rest stay. Nothing is deleted: a
// piece is MOVED into a dated folder under the state folder, with a manifest, and `--undo` moves it back. Remove that folder
// yourself when you are sure; the steward never does. The entry's command runs again after the yes, and only pieces still on
// its list move.
// Usage: cleanup.js                      plan: what would move and why, what stays and why; changes nothing
//        cleanup.js --apply              plan, ask [y/N], then move (DRY_RUN=1 stops after the plan)
//        cleanup.js --undo <manifest.json>   move the pieces of one run back (a piece whose old place is taken stays)
const fs = require('fs');
const path = require('path');
const C = require('../../lib/config.js');
const K = require('../../lib/cleanup.js');
const { ask } = require('../../lib/localedit.js');

const state = C.load().values.paths.state;
const mb = k => `${(k / 1024).toFixed(k >= 10240 ? 0 : 1)} MB`;
const say = s => console.log(s);

function gather() {
  const { entries, warnings } = K.load();
  for (const w of warnings) say(`  WARN  ${w}`);
  return entries.map(e => K.collect(e, state));
}

function show(results) {
  say(`\x1b[1;34m==>\x1b[0m What a move leaves behind, for each tool that declared a [[cleanup]] entry`);
  if (!results.length) say('  no entries (the engine ships none for tools you do not have, and your ai-tooling.toml has none)');
  let n = 0, total = 0;
  for (const r of results) {
    const e = r.entry;
    if (!r.active) { say(`  ${e.name}: not installed here (${C.tilde(C.untilde(e.when))} is missing)`); continue; }
    say(`  ${e.name} (${e.source}): ${e.why}`);
    if (r.error) { say(`    ERROR  ${r.error}; nothing from it will move`); continue; }
    for (const k of r.keep) say(`    keep   ${C.tilde(k.path)}  ${k.why}`);
    for (const x of r.refused) say(`    REFUSED ${C.tilde(x.path)}  ${x.why}`);
    for (const i of r.items) say(`    move   ${C.tilde(i.path)}  ${mb(i.kb)}  [${i.class}] ${i.why}`);
    n += r.items.length; total += r.items.reduce((a, i) => a + i.kb, 0);
  }
  say(`\x1b[1;34m==>\x1b[0m ${n} piece(s) to move aside (${mb(total)})`);
  return n;
}

// move(from, to, folder) — rename within one filesystem; false (and nothing moved) when they are on different ones
function move(from, to, folder) {
  if (fs.statSync(path.dirname(from)).dev !== fs.statSync(folder).dev) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return true;
}

function claim() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
  for (let n = 1; ; n++) {
    const dir = path.join(state, n === 1 ? `cleanup-${stamp}` : `cleanup-${stamp}-${n}`);
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

async function applyPlan() {
  const first = gather();
  const n = show(first);
  if (!n) { say('nothing to move.'); return 0; }
  if (!(await ask(`Move ${n} piece(s) into a dated folder under ${C.tilde(state)}?`, 'ai-cleanup'))) { say('nothing changed'); return 0; }
  // each entry's command again, now that the answer is in: only pieces still on its list move
  const now = new Map(first.map(r => [r.entry.name, r.items.length ? K.collect(r.entry, state) : r]));
  const dir = claim();
  const manifest = { kind: 'cleanup', at: new Date().toISOString(), engine: C.ENGINE_VERSION, folder: C.tilde(dir), moved: [] };
  const write = () => fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  write();
  const used = new Set();
  for (const r of first) {
    const again = new Set(((now.get(r.entry.name) || {}).items || []).map(i => `${i.class}\0${i.path}`));
    for (const i of r.items) {
      if (!again.has(`${i.class}\0${i.path}`)) { say(`  left   ${C.tilde(i.path)} (${r.entry.name} no longer lists it)`); continue; }
      let to = path.join(dir, r.entry.name, i.class, path.basename(i.path));
      for (let k = 2; used.has(to); k++) to = path.join(dir, r.entry.name, i.class, `${path.basename(i.path)}-${k}`);
      used.add(to);
      let ok = false;
      try { ok = move(i.path, to, dir); } catch (e) { say(`  FAILED ${C.tilde(i.path)}: ${e.message}`); }
      if (!ok) { say(`  left   ${C.tilde(i.path)} (couldn't move it within one filesystem)`); continue; }
      manifest.moved.push({ entry: r.entry.name, class: i.class, from: C.tilde(i.path), to: C.tilde(to), kb: i.kb });
      write();
      say(`  moved  ${C.tilde(i.path)}  →  ${C.tilde(to)}`);
    }
  }
  say(`\x1b[1;34m==>\x1b[0m moved ${manifest.moved.length} piece(s); manifest ${C.tilde(path.join(dir, 'manifest.json'))}`);
  say(`  undo: steward ai cleanup --undo ${C.tilde(path.join(dir, 'manifest.json'))}`);
  say(`  Nothing was deleted. When you're sure, remove ${C.tilde(dir)} yourself.`);
  return 0;
}

async function undo(file) {
  if (!file || file.startsWith('--')) { console.error('usage: --undo <manifest.json>'); return 2; }
  const m = JSON.parse(fs.readFileSync(C.userPath(file), 'utf8'));
  if (m.kind !== 'cleanup') { console.error(`ERROR ${file} is not a cleanup manifest`); return 1; }
  const rows = m.moved.map(r => {
    const from = C.untilde(r.from), to = C.untilde(r.to);
    return { r, from, to, why: !fs.existsSync(to) ? 'it is no longer in the dated folder' : fs.existsSync(from) ? 'something is at its old place now' : null };
  });
  for (const x of rows) say(`  ${x.why ? 'stays ' : 'back  '} ${C.tilde(x.to)}  →  ${C.tilde(x.from)}${x.why ? `  (${x.why})` : ''}`);
  const todo = rows.filter(x => !x.why);
  if (!todo.length) { say('nothing to move back.'); return rows.length ? 1 : 0; }
  if (!(await ask(`Move ${todo.length} piece(s) back?`, 'rollback'))) { say('nothing changed'); return 0; }
  for (const x of todo) { fs.mkdirSync(path.dirname(x.from), { recursive: true }); fs.renameSync(x.to, x.from); }
  say(`moved ${todo.length} piece(s) back`);
  return todo.length === rows.length ? 0 : 1;
}

(async () => {
  const args = process.argv.slice(2);
  if (args.includes('--undo')) { process.exitCode = await undo(args[args.indexOf('--undo') + 1]); return; }
  if (args.includes('--apply')) { process.exitCode = await applyPlan(); return; }
  show(gather());
  say('  plan only; run `steward ai cleanup --apply` to move them (asks first)');
})().catch(e => { console.error(`ERROR ${e.message}`); process.exit(1); });
