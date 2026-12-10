// What a Brain move leaves behind (D113): the guards in ai-tooling/cleanup/brain.js (Brain's own entry), and `steward ai
// cleanup` running the shipped Brain entry on a throwaway HOME: the plan changes nothing, --apply moves (never deletes) into a
// dated folder with a manifest, --undo moves back.
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const BC = require('../ai-tooling/cleanup/brain.js');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-cleanup-brain-')));
const HOME = path.join(ROOT, 'home');
const CACHE = path.join(HOME, '.cache', 'ruvnet-brain');
const STATE = path.join(HOME, '.local', 'state', 'workstation-steward');
const CODEX = path.join(HOME, '.codex');
const PROJECTS = path.join(ROOT, 'projects');
const INSTANCE = path.join(ROOT, 'instance');
const SCRIPT = path.join(__dirname, '..', 'ai-tooling', 'cleanup', 'brain.js');
const BIN = path.join(__dirname, '..', 'ai-tooling', 'bin', 'cleanup.js');
const DAY = 86400e3;
const NOW = Date.now();
const strip = s => s.replace(/\x1b\[[0-9;]*m/g, '');
fs.mkdirSync(path.join(INSTANCE, 'ai-tooling'), { recursive: true });
fs.writeFileSync(path.join(INSTANCE, 'ai-tooling', 'ai-tooling.toml'), '[brain]\nkb_source = "~/.cache/ruvnet-brain/kb/SOURCE.json"\n');
fs.mkdirSync(PROJECTS, { recursive: true });
fs.mkdirSync(path.join(ROOT, 'xdg'), { recursive: true });
fs.writeFileSync(path.join(INSTANCE, 'steward.toml'), `[projects]\nroots = ["${PROJECTS}"]\nexclude = []\n[paths]\nstate = "${STATE}"\n`);
fs.writeFileSync(path.join(ROOT, 'steward.toml'), `[projects]\nroots = ["${PROJECTS}"]\nexclude = []\n[paths]\nstate = "${STATE}"\n`);
const { CODEX_HOME: _unused, ...BASE_ENV } = process.env;   // CODEX_HOME would point the command at the real Codex
const ENV = { ...BASE_ENV, HOME, XDG_CONFIG_HOME: path.join(ROOT, 'xdg'), XDG_STATE_HOME: path.join(HOME, '.local', 'state'), STEWARD_CONFIG: path.join(ROOT, 'steward.toml'), STEWARD_INSTANCE: INSTANCE, NO_PROGRESS: '1' };
const run = (args, input = '') => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: ENV, input });

// put(p, daysOld) — a small file (or folder when p ends in /), its mtime that many days back
function put(p, daysOld = 100, text = 'x') {
  if (p.endsWith('/')) fs.mkdirSync(p, { recursive: true }); else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); }
  const t = new Date(NOW - daysOld * DAY);
  fs.utimesSync(p, t, t);
  return p;
}
function world({ marketReadBy = null, receiptDays = null } = {}) {
  fs.rmSync(HOME, { recursive: true, force: true });
  fs.rmSync(PROJECTS, { recursive: true, force: true });
  fs.mkdirSync(PROJECTS, { recursive: true });
  fs.mkdirSync(CODEX, { recursive: true });
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(path.join(CACHE, 'active.json'), JSON.stringify({ version: '5.5.7', previous: { version: '4.7.21' } }));
  fs.writeFileSync(path.join(CACHE, 'update-txn.json'), JSON.stringify({ state: 'done', from: '4.7.21', to: '5.5.7' }));
  for (const v of ['4.7.6', '4.7.21', '5.5.7']) put(path.join(CACHE, 'versions', v, 'f.txt'), 90);
  put(path.join(CACHE, 'versions', 'brain-note-keep-me/'), 90);                       // not a version name: never a candidate
  put(path.join(CACHE, '.kb.update-transactions', '100-old', 'f'), 20);
  fs.utimesSync(path.join(CACHE, '.kb.update-transactions', '100-old'), new Date(NOW - 20 * DAY), new Date(NOW - 20 * DAY));
  put(path.join(CACHE, '.kb.update-transactions', '200-new', 'f'), 1);
  put(path.join(CACHE, 'codex-marketplace', 'plugin', 'mcp', 'server.mjs'), 50);
  fs.utimesSync(path.join(CACHE, 'codex-marketplace'), new Date(NOW - 50 * DAY), new Date(NOW - 50 * DAY));
  put(path.join(CACHE, 'kb-copy-rescued', 'kb.install-preserved-x', 'f'), 40);
  fs.utimesSync(path.join(CACHE, 'kb-copy-rescued', 'kb.install-preserved-x'), new Date(NOW - 40 * DAY), new Date(NOW - 40 * DAY));
  put(path.join(CACHE, 'codex-hook.mjs'), 30);                                          // the live shim: never touched
  /** @type {Array<[string, number]>} */
  const stamps = [['20261001T000000', 60], ['20261015T000000', 50], ['20261101T000000', 30], ['20261201T000000', 5], ['20261209T000000', 1]];
  for (const [n, d] of stamps) {
    put(path.join(STATE, 'backups', `updater-brain-kb-${n}`, 'receipt.json'), d);
    fs.utimesSync(path.join(STATE, 'backups', `updater-brain-kb-${n}`), new Date(NOW - d * DAY), new Date(NOW - d * DAY));
  }
  put(path.join(STATE, 'backups', 'approvals-20261001T000000', 'receipt.json'), 60);   // another command's backup: not Brain's
  const readers = { user: path.join(CODEX, 'config.toml'), project: path.join(PROJECTS, 'p', '.codex', 'config.toml') };
  fs.mkdirSync(path.dirname(readers.project), { recursive: true });
  fs.writeFileSync(readers.user, '[plugins."other@x"]\nenabled = true\n');
  fs.writeFileSync(readers.project, '[mcp_servers.agentic-qe]\ncommand = "aqe-mcp"\n');
  if (marketReadBy) fs.appendFileSync(readers[marketReadBy], `\nsource = "${path.join(CACHE, 'codex-marketplace')}"\n`);
  if (receiptDays !== null) { put(path.join(STATE, 'backups', 'updater-brain-codex-20261208T000000', 'receipt.json'), receiptDays); fs.utimesSync(path.join(STATE, 'backups', 'updater-brain-codex-20261208T000000'), new Date(NOW - receiptDays * DAY), new Date(NOW - receiptDays * DAY)); }
  return readers;
}
const find = () => BC.candidates({ cache: CACHE, state: STATE, codexHome: CODEX, projectConfigs: [path.join(PROJECTS, 'p', '.codex', 'config.toml')], now: NOW });
const rel = p => path.relative(HOME, p);
const moved = r => r.items.map(i => `${i.class}:${rel(i.path)}`).sort();

test('guards: what is eligible and what stays, with the reason', () => {
  world();
  const r = find();
  assert.deepEqual(moved(r), [
    'codex-marketplace:.cache/ruvnet-brain/codex-marketplace',
    'kb-rescued:.cache/ruvnet-brain/kb-copy-rescued/kb.install-preserved-x',
    'kb-transaction:.cache/ruvnet-brain/.kb.update-transactions/100-old',
    'spine-version:.cache/ruvnet-brain/versions/4.7.6',
    'updater-backup:.local/state/workstation-steward/backups/updater-brain-kb-20261001T000000',
    'updater-backup:.local/state/workstation-steward/backups/updater-brain-kb-20261015T000000',
    'updater-backup:.local/state/workstation-steward/backups/updater-brain-kb-20261101T000000',
  ].sort());
  const why = f => (r.keep.find(k => k.path.endsWith(f)) || {}).why;
  assert.match(why('versions/5.5.7'), /the live version/);
  assert.match(why('versions/4.7.21'), /`update-apply --rollback` needs it/);
  assert.match(why('200-new'), /a knowledge-base update from [01] day/);
  assert.match(why('updater-brain-kb-20261209T000000'), /newest 2 backups/);
  assert.match(why('updater-brain-kb-20261201T000000'), /newest 2 backups/);
  for (const f of ['codex-hook.mjs', 'brain-note-keep-me', 'approvals-20261001T000000']) assert.ok(!moved(r).some(m => m.includes(f)), f);   // never offered
});

test('guards: the old marketplace stays while the user config or a project reads it, or the Codex move is under a week old', () => {
  world({ marketReadBy: 'user' });
  assert.match(find().keep.find(k => k.path.endsWith('codex-marketplace')).why, /still read by the user-level Codex marketplace/);
  world({ marketReadBy: 'project' });
  assert.match(find().keep.find(k => k.path.endsWith('codex-marketplace')).why, /still read by 1 project \.codex\/config\.toml/);
  world({ receiptDays: 2 });
  assert.match(find().keep.find(k => k.path.endsWith('codex-marketplace')).why, /less than 7 days ago \(updater-brain-codex-/);
  world({ receiptDays: 9 });
  assert.ok(moved(find()).includes('codex-marketplace:.cache/ruvnet-brain/codex-marketplace'));
});

test('guards: a flip in progress protects both of its versions; no active.json protects every version', () => {
  world();
  fs.writeFileSync(path.join(CACHE, 'update-txn.json'), JSON.stringify({ state: 'active', from: '4.7.6', to: '5.5.7' }));
  assert.ok(!moved(find()).some(m => m.includes('versions/4.7.6')));
  fs.rmSync(path.join(CACHE, 'active.json'));
  const r = find();
  assert.ok(!moved(r).some(m => m.startsWith('spine-version')));
  assert.ok(r.keep.some(k => /no active\.json/.test(k.why)));
});

test('plan writes nothing; "n" changes nothing', () => {
  world();
  const snap = () => spawnSync('find', [HOME], { encoding: 'utf8' }).stdout;
  const before = snap();
  const plan = run([]);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(strip(plan.stdout), /brain \(default\)/);
  assert.match(strip(plan.stdout), /move +~\/\.cache\/ruvnet-brain\/versions\/4\.7\.6 .*\[spine-version\]/);
  assert.match(strip(plan.stdout), /plan only/);
  assert.equal(snap(), before);
  assert.equal(run(['--apply'], 'n\n').status, 0);
  assert.equal(snap(), before);
});

test('apply moves into a dated folder with a manifest, deletes nothing, and --undo moves each piece back', () => {
  world();
  const r = run(['--apply'], 'y\n');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const dir = fs.readdirSync(STATE).find(n => n.startsWith('cleanup-'));
  assert.ok(dir, 'a dated folder was made');
  const folder = path.join(STATE, dir);
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  assert.equal(manifest.kind, 'cleanup');
  assert.ok(manifest.moved.every(m => m.entry === 'brain'));
  assert.equal(manifest.moved.length, 7);
  assert.ok(!fs.existsSync(path.join(CACHE, 'versions', '4.7.6')) && fs.existsSync(path.join(folder, 'brain', 'spine-version', '4.7.6', 'f.txt')));
  assert.ok(!fs.existsSync(path.join(CACHE, 'codex-marketplace')) && fs.existsSync(path.join(folder, 'brain', 'codex-marketplace', 'codex-marketplace', 'plugin', 'mcp', 'server.mjs')));
  for (const keep of ['versions/5.5.7', 'versions/4.7.21', 'codex-hook.mjs', 'active.json', '.kb.update-transactions/200-new']) assert.ok(fs.existsSync(path.join(CACHE, keep)), keep);
  assert.ok(fs.existsSync(path.join(STATE, 'backups', 'approvals-20261001T000000')));
  assert.match(strip(r.stdout), /Nothing was deleted/);
  assert.equal(strip(run([]).stdout).includes('  move '), false);   // a second plan has nothing left to move

  const back = run(['--undo', path.join(folder, 'manifest.json')], 'y\n');
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.ok(fs.existsSync(path.join(CACHE, 'versions', '4.7.6', 'f.txt')));
  assert.ok(fs.existsSync(path.join(CACHE, 'codex-marketplace', 'plugin', 'mcp', 'server.mjs')));
  assert.ok(fs.existsSync(path.join(STATE, 'backups', 'updater-brain-kb-20261001T000000', 'receipt.json')));
});

test('--undo leaves a piece whose old place is taken, and says so', () => {
  world();
  assert.equal(run(['--apply'], 'y\n').status, 0);
  const folder = path.join(STATE, fs.readdirSync(STATE).find(n => n.startsWith('cleanup-')));
  fs.mkdirSync(path.join(CACHE, 'versions', '4.7.6'), { recursive: true });   // something new is there now
  const back = run(['--undo', path.join(folder, 'manifest.json')], 'y\n');
  assert.equal(back.status, 1);
  assert.match(strip(back.stdout), /stays .*4\.7\.6.*something is at its old place now/);
  assert.ok(fs.existsSync(path.join(folder, 'brain', 'spine-version', '4.7.6', 'f.txt')));      // still in the dated folder
  assert.ok(fs.existsSync(path.join(CACHE, 'codex-marketplace')));                     // the rest came back
});

test('--undo refuses a file that is not a cleanup manifest', () => {
  world();
  const f = path.join(ROOT, 'other.json');
  fs.writeFileSync(f, JSON.stringify({ kind: 'approvals', files: [] }));
  const r = run(['--undo', f], 'y\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a cleanup manifest/);
});

test('the entry command prints the JSON the core reads: items and keep, with paths and reasons', () => {
  world();
  const out = spawnSync(process.execPath, [SCRIPT, '--candidates'], { encoding: 'utf8', env: ENV });
  assert.equal(out.status, 0, out.stderr);
  const j = JSON.parse(out.stdout);
  assert.ok(Array.isArray(j.items) && Array.isArray(j.keep));
  assert.ok(j.items.every(i => i.class && path.isAbsolute(i.path) && i.why));
  assert.ok(j.keep.every(k => path.isAbsolute(k.path) && k.why));
  assert.ok(j.items.some(i => i.path === path.join(CACHE, 'versions', '4.7.6')));
});
