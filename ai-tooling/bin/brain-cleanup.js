#!/usr/bin/env node
// What a Brain move leaves behind (D113): the copy of the Codex plugin Brain's installer wrote, spine versions nothing uses,
// finished knowledge-base update transactions, and old backups of Brain's updaters. Each piece is eligible only under its
// own guard (lib/braincleanup.js), and the guards are checked again at apply. Nothing is deleted: a piece is MOVED into a
// dated folder under the state folder, with a manifest, and `--undo` moves it back. Delete that folder yourself when you
// are sure; the steward never does.
// Usage: brain-cleanup.js                      plan: what would move and why, and what stays and why; changes nothing
//        brain-cleanup.js --apply              plan, ask [y/N], then move (DRY_RUN=1 stops after the plan)
//        brain-cleanup.js --undo <manifest.json>   move the pieces of one run back (a piece whose old place is taken stays)
const fs = require('fs');
const path = require('path');
const C = require('../../lib/config.js');
const P = require('../../lib/projects.js');
const BC = require('../../lib/braincleanup.js');
const { ask } = require('../../lib/localedit.js');

const policy = C.policy('ai-tooling/ai-tooling.toml');
const values = C.load().values;
const cache = path.dirname(path.dirname(C.untilde(policy.brain.kb_source)));   // ~/.cache/ruvnet-brain, from the kb_source the policy names
const state = values.paths.state;
const codexHome = C.untilde(values.paths.codex_home);
const mb = k => `${(k / 1024).toFixed(k >= 10240 ? 0 : 1)} MB`;
const say = s => console.log(s);

function projectConfigs() {
  return P.discover().map(f => path.join(f.path, '.codex', 'config.toml')).filter(f => fs.existsSync(f));
}
const find = () => BC.candidates({ cache, state, codexHome, projectConfigs: projectConfigs() });

function show({ items, kept }) {
  say(`\x1b[1;34m==>\x1b[0m What a Brain move leaves behind (cache ${C.tilde(cache)})`);
  for (const k of kept) say(`  keep   ${C.tilde(k.from)}  ${k.why}`);
  for (const i of items) say(`  move   ${C.tilde(i.from)}  ${mb(i.kb)}  [${i.class}] ${i.why}`);
  const total = items.reduce((a, i) => a + i.kb, 0);
  say(`\x1b[1;34m==>\x1b[0m ${items.length} piece(s) to move aside (${mb(total)}); ${kept.length} stay`);
  say('  not covered here: mise\'s old Brain installs (`steward sc prune`, after the soak), the live hook shim, config branches (yours to decide)');
}

// move(from, to) — rename within one filesystem; false (and nothing moved) when they are on different ones
function move(from, to, folder) {
  if (fs.statSync(path.dirname(from)).dev !== fs.statSync(folder).dev) return false;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return true;
}

function claim() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
  for (let n = 1; ; n++) {
    const dir = path.join(state, n === 1 ? `cleanup-brain-${stamp}` : `cleanup-brain-${stamp}-${n}`);
    try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); return dir; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

async function applyPlan() {
  const first = find();
  show(first);
  if (!first.items.length) { say('nothing to move.'); return 0; }
  if (!(await ask(`Move ${first.items.length} piece(s) into a dated folder under ${C.tilde(state)}?`, 'ai-cleanup'))) { say('nothing changed'); return 0; }
  // the guards again, now that the answer is in: only pieces still eligible move
  const now = new Set(find().items.map(i => i.from));
  const todo = first.items.filter(i => now.has(i.from));
  if (todo.length < first.items.length) say(`  ${first.items.length - todo.length} piece(s) stopped being eligible since the plan; left in place`);
  const dir = claim();
  const manifest = { kind: 'cleanup-brain', at: new Date().toISOString(), engine: C.ENGINE_VERSION, folder: C.tilde(dir), moved: [] };
  const write = () => fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  write();
  for (const i of todo) {
    const to = path.join(dir, i.class, path.basename(i.from));
    let ok = false;
    try { ok = move(i.from, to, dir); } catch (e) { say(`  FAILED ${C.tilde(i.from)}: ${e.message}`); }
    if (!ok) { say(`  left   ${C.tilde(i.from)} (couldn't move it within one filesystem)`); continue; }
    manifest.moved.push({ class: i.class, from: C.tilde(i.from), to: C.tilde(to), kb: i.kb });
    write();
    say(`  moved  ${C.tilde(i.from)}  →  ${C.tilde(to)}`);
  }
  say(`\x1b[1;34m==>\x1b[0m moved ${manifest.moved.length} piece(s); manifest ${C.tilde(path.join(dir, 'manifest.json'))}`);
  say(`  undo: steward ai brain-cleanup --undo ${C.tilde(path.join(dir, 'manifest.json'))}`);
  say(`  Nothing was deleted. When you're sure, remove ${C.tilde(dir)} yourself.`);
  return 0;
}

async function undo(file) {
  if (!file || file.startsWith('--')) { console.error('usage: --undo <manifest.json>'); return 2; }
  const m = JSON.parse(fs.readFileSync(C.userPath(file), 'utf8'));
  if (m.kind !== 'cleanup-brain') { console.error(`ERROR ${file} is not a brain-cleanup manifest`); return 1; }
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
  show(find());
  say('  plan only; run `steward ai brain-cleanup --apply` to move them (asks first)');
})().catch(e => { console.error(`ERROR ${e.message}`); process.exit(1); });
