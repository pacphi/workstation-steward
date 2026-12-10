// `steward ai cleanup`'s generic core (D113, lib/cleanup.js and ai-tooling/bin/cleanup.js): it names no tool, takes entries from the
// engine's defaults and the owner's ai-tooling.toml, checks each answer, and moves (never deletes) with a manifest and an undo.
// A stand-in tool's command prints whatever the test puts in answer.json. Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const K = require('../lib/cleanup.js');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-cleanup-')));
const HOME = path.join(ROOT, 'home');
const STATE = path.join(HOME, '.local', 'state', 'workstation-steward');
const INSTANCE = path.join(ROOT, 'instance');
const TOOL = path.join(HOME, '.cache', 'sometool');
const ANSWER = path.join(ROOT, 'answer.json');
const STUB = path.join(ROOT, 'tool.js');
const BIN = path.join(__dirname, '..', 'ai-tooling', 'bin', 'cleanup.js');
const strip = s => s.replace(/\x1b\[[0-9;]*m/g, '');
fs.mkdirSync(path.join(INSTANCE, 'ai-tooling'), { recursive: true });
fs.writeFileSync(path.join(INSTANCE, 'steward.toml'), `[paths]\nstate = "${STATE}"\n`);
fs.writeFileSync(STUB, `process.stdout.write(require('fs').readFileSync(${JSON.stringify(ANSWER)}, 'utf8'));\n`);
const policy = extra => fs.writeFileSync(path.join(INSTANCE, 'ai-tooling', 'ai-tooling.toml'), `# the shipped defaults' tool is switched off here\n[[cleanup]]\nname = "brain"\noff = true\n\n${extra}`);
const ENTRY = `[[cleanup]]\nname = "sometool"\nwhen = "${TOOL}"\nwhy = "a stand-in tool"\ncandidates = 'node "${STUB}"'\n`;
const ENV = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(ROOT, 'xdg'), XDG_STATE_HOME: path.join(HOME, '.local', 'state'), STEWARD_CONFIG: path.join(INSTANCE, 'steward.toml'), STEWARD_INSTANCE: INSTANCE, NO_PROGRESS: '1' };
const run = (args, input = '') => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: ENV, input });
const answer = (items, keep = []) => fs.writeFileSync(ANSWER, JSON.stringify({ items, keep }));
const snap = () => spawnSync('find', [HOME], { encoding: 'utf8' }).stdout;

function world() {
  fs.rmSync(HOME, { recursive: true, force: true });
  for (const f of ['old-a', 'old-b']) { fs.mkdirSync(path.join(TOOL, 'versions', f), { recursive: true }); fs.writeFileSync(path.join(TOOL, 'versions', f, 'f'), 'x'); }
  fs.mkdirSync(path.join(TOOL, 'live'), { recursive: true });
  fs.mkdirSync(STATE, { recursive: true });
  policy(ENTRY);
  answer([{ class: 'versions', path: path.join(TOOL, 'versions', 'old-a'), why: 'old' }, { class: 'versions', path: path.join(TOOL, 'versions', 'old-b'), why: 'old' }], [{ path: path.join(TOOL, 'live'), why: 'in use' }]);
}

test('the core and its command name no tool', () => {
  for (const f of ['lib/cleanup.js', 'ai-tooling/bin/cleanup.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(src, /ruvnet|brain|aqe|ruflo|agentdb|ruvector|claude-flow/i, `${f} names a tool`);
  }
});

test('merge: the owner adds, replaces by name, or drops with off; an incomplete entry is left out and reported', () => {
  const d = [{ name: 'a', candidates: 'x', why: 'A' }, { name: 'b', candidates: 'y', why: 'B' }];
  let m = K.merge(d, [{ name: 'c', candidates: 'z', why: 'C' }, { name: 'a', candidates: 'x2', why: 'A2' }, { name: 'b', off: true }]);
  assert.deepEqual(m.entries.map(e => `${e.name}:${e.source}:${e.candidates}`).sort(), ['a:yours:x2', 'c:yours:z']);
  m = K.merge(d, [{ name: 'nope', off: true }, { name: 'bad name!', candidates: 'x', why: 'w' }, { name: 'nocmd', why: 'w' }]);
  assert.equal(m.entries.length, 2);   // the two defaults
  assert.ok(m.warnings.some(w => /off = true matches no entry/.test(w)));
  assert.ok(m.warnings.some(w => /bad name!.*name must be lowercase/.test(w)));
  assert.ok(m.warnings.some(w => /nocmd.*candidates \(the command\) is missing/.test(w)));
});

test('check: a piece must be absolute, below the home folder, existing, not nested, not the steward\'s own folders', () => {
  world();
  const a = path.join(TOOL, 'versions', 'old-a');
  const items = [
    { class: 'ok', path: a, why: 'w' },
    { class: 'ok', path: a, why: 'again' },
    { class: 'ok', path: path.join(a, 'f'), why: 'inside' },
    { class: 'ok', path: 'relative/x', why: 'w' },
    { class: 'ok', path: path.join(HOME, 'Documents'), why: 'one folder below home' },
    { class: 'ok', path: HOME, why: 'home' },
    { class: 'ok', path: '/etc/hosts', why: 'outside home' },
    { class: 'ok', path: path.join(TOOL, 'nope'), why: 'missing' },
    { class: 'Bad Class', path: path.join(TOOL, 'live'), why: 'w' },
    { class: 'ok', path: path.join(STATE, 'cleanup-20260101T000000'), why: 'our own' },
    { class: 'ok', path: `${TOOL}/versions/x/../old-b`, why: 'dotdot' },
    null,
  ];
  // in a child process: the home folder is read when the module loads, and this test's HOME is a temp folder
  const out = spawnSync(process.execPath, ['-e', `console.log(JSON.stringify(require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'cleanup.js'))}).check(${JSON.stringify(items)}, ${JSON.stringify(STATE)})))`], { encoding: 'utf8', env: ENV });
  assert.equal(out.status, 0, out.stderr);
  const c = JSON.parse(out.stdout);
  assert.deepEqual(c.ok.map(i => i.path), [a]);
  const why = f => (c.refused.find(r => r.path.endsWith(f)) || {}).why || '';
  assert.match(why('relative/x'), /absolute/);
  assert.match(why('Documents'), /at least 2 folders below/);
  assert.match(why('/etc/hosts'), /at least 2 folders below/);
  assert.match(why('nope'), /does not exist/);
  assert.match(why('live'), /class must be/);
  assert.match(why('cleanup-20260101T000000'), /steward's own/);
  assert.match(why('old-b'), /absolute, with no \.\./);
  assert.ok(c.refused.some(r => /listed twice/.test(r.why)) && c.refused.some(r => /inside another piece/.test(r.why)));
});

test('plan: shows the entry, what moves and what stays, and changes nothing', () => {
  world();
  const before = snap();
  const r = run([]);
  assert.equal(r.status, 0, r.stderr);
  const out = strip(r.stdout);
  assert.match(out, /sometool \(yours\): a stand-in tool/);
  assert.match(out, /keep +~\/\.cache\/sometool\/live +in use/);
  assert.match(out, /move +~\/\.cache\/sometool\/versions\/old-a .*\[versions\] old/);
  assert.match(out, /2 piece\(s\) to move aside/);
  assert.doesNotMatch(out, /brain/);   // the shipped default is off in this instance
  assert.equal(snap(), before);
  assert.equal(run(['--apply'], 'n\n').status, 0);
  assert.equal(snap(), before);
});

test('an entry whose tool is not installed (when is missing) is skipped; one whose command fails or prints junk moves nothing', () => {
  world();
  fs.rmSync(TOOL, { recursive: true });
  assert.match(strip(run([]).stdout), /sometool: not installed here/);
  world();
  fs.writeFileSync(ANSWER, 'not json');
  let out = strip(run([]).stdout);
  assert.match(out, /ERROR +its command did not print JSON; nothing from it will move/);
  assert.match(out, /0 piece\(s\)/);
  fs.writeFileSync(ANSWER, '{"items": "no"}');
  assert.match(strip(run([]).stdout), /its answer must be/);
  world();
  policy(ENTRY.replace(`node "${STUB}"`, 'exit 3'));
  out = strip(run([]).stdout);
  assert.match(out, /its command failed \(exit 3\)/);
  assert.equal(run(['--apply'], 'y\n').status, 0);
  assert.ok(fs.existsSync(path.join(TOOL, 'versions', 'old-a')));
});

test('a refused piece is shown and left in place; the rest of the answer still moves', () => {
  world();
  answer([{ class: 'versions', path: path.join(TOOL, 'versions', 'old-a'), why: 'old' }, { class: 'versions', path: HOME, why: 'oops' }]);
  const out = strip(run([]).stdout);
  assert.match(out, /REFUSED .*at least 2 folders below/);
  assert.equal(run(['--apply'], 'y\n').status, 0);
  assert.ok(fs.existsSync(HOME) && !fs.existsSync(path.join(TOOL, 'versions', 'old-a')));
});

test('apply moves into <state>/cleanup-<UTC>/<tool>/<class>/, deletes nothing, writes a manifest; --undo moves each back', () => {
  world();
  const r = run(['--apply'], 'y\n');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const dir = fs.readdirSync(STATE).find(n => n.startsWith('cleanup-'));
  const folder = path.join(STATE, dir);
  const m = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  assert.equal(m.kind, 'cleanup');
  assert.deepEqual(m.moved.map(x => x.entry), ['sometool', 'sometool']);
  assert.ok(fs.existsSync(path.join(folder, 'sometool', 'versions', 'old-a', 'f')) && fs.existsSync(path.join(folder, 'sometool', 'versions', 'old-b', 'f')));
  assert.ok(!fs.existsSync(path.join(TOOL, 'versions', 'old-a')) && fs.existsSync(path.join(TOOL, 'live')));
  assert.match(strip(r.stdout), /Nothing was deleted/);
  const back = run(['--undo', path.join(folder, 'manifest.json')], 'y\n');
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.ok(fs.existsSync(path.join(TOOL, 'versions', 'old-a', 'f')) && fs.existsSync(path.join(TOOL, 'versions', 'old-b', 'f')));
});

test('two pieces with the same name in one class both move, and both come back', () => {
  world();
  fs.mkdirSync(path.join(TOOL, 'other', 'old-a'), { recursive: true });
  answer([{ class: 'versions', path: path.join(TOOL, 'versions', 'old-a'), why: 'w' }, { class: 'versions', path: path.join(TOOL, 'other', 'old-a'), why: 'w' }]);
  assert.equal(run(['--apply'], 'y\n').status, 0);
  const folder = path.join(STATE, fs.readdirSync(STATE).find(n => n.startsWith('cleanup-')));
  assert.deepEqual(fs.readdirSync(path.join(folder, 'sometool', 'versions')).sort(), ['old-a', 'old-a-2']);
  assert.equal(run(['--undo', path.join(folder, 'manifest.json')], 'y\n').status, 0);
  assert.ok(fs.existsSync(path.join(TOOL, 'other', 'old-a')) && fs.existsSync(path.join(TOOL, 'versions', 'old-a')));
});

test('after the yes the command runs again: a piece it no longer lists stays', () => {
  world();
  // the second run of the command (after the yes) drops old-b: the stand-in prints a different answer once the first run is done
  const flip = path.join(ROOT, 'flip.js');
  fs.writeFileSync(flip, `const fs = require('fs'); const m = ${JSON.stringify(path.join(ROOT, 'ran'))};
const items = [{ class: 'versions', path: ${JSON.stringify(path.join(TOOL, 'versions', 'old-a'))}, why: 'w' }, { class: 'versions', path: ${JSON.stringify(path.join(TOOL, 'versions', 'old-b'))}, why: 'w' }];
const second = fs.existsSync(m); fs.writeFileSync(m, '1'); console.log(JSON.stringify({ items: second ? items.slice(0, 1) : items, keep: [] }));\n`);
  fs.rmSync(path.join(ROOT, 'ran'), { force: true });
  policy(ENTRY.replace(`node "${STUB}"`, `node "${flip}"`));
  const r = run(['--apply'], 'y\n');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(strip(r.stdout), /left +~\/\.cache\/sometool\/versions\/old-b \(sometool no longer lists it\)/);
  assert.ok(!fs.existsSync(path.join(TOOL, 'versions', 'old-a')) && fs.existsSync(path.join(TOOL, 'versions', 'old-b')));
});

test('undo leaves a piece whose old place is taken, and refuses a file that is not a cleanup manifest', () => {
  world();
  assert.equal(run(['--apply'], 'y\n').status, 0);
  const folder = path.join(STATE, fs.readdirSync(STATE).find(n => n.startsWith('cleanup-')));
  fs.mkdirSync(path.join(TOOL, 'versions', 'old-a'), { recursive: true });
  const back = run(['--undo', path.join(folder, 'manifest.json')], 'y\n');
  assert.equal(back.status, 1);
  assert.match(strip(back.stdout), /stays .*old-a.*something is at its old place now/);
  assert.ok(fs.existsSync(path.join(folder, 'sometool', 'versions', 'old-a', 'f')) && fs.existsSync(path.join(TOOL, 'versions', 'old-b', 'f')));
  const f = path.join(ROOT, 'other.json');
  fs.writeFileSync(f, JSON.stringify({ kind: 'approvals', files: [] }));
  const r = run(['--undo', f], 'y\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not a cleanup manifest/);
});

test('the shipped defaults declare a complete entry for each tool they name', () => {
  const toml = JSON.parse(spawnSync('yq', ['-p', 'toml', '-o', 'json', '.', path.join(__dirname, '..', 'ai-tooling', 'cleanup-defaults.toml')], { encoding: 'utf8' }).stdout);
  assert.ok(toml.cleanup.length >= 1);
  for (const e of toml.cleanup) {
    assert.deepEqual(K.problems(e), [], e.name);
    assert.match(e.candidates, /\$STEWARD_ENGINE\//);   // the engine's own script, never a path that moves with a project
  }
});
