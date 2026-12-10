// ai-tooling/bin/approvals.js on throwaway repos, and the Brain profile's rendering. Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-approvals-')));
const PROJECTS = path.join(ROOT, 'projects');
fs.mkdirSync(PROJECTS);
fs.writeFileSync(path.join(ROOT, 'steward.toml'), `[projects]\nroots = ["${PROJECTS}"]\nexclude = []\n[paths]\nstate = "${path.join(ROOT, 'state')}"\n`);
const MISE = path.join(ROOT, 'mise');
const SERVER = path.join(MISE, 'installs', 'npm-ruvnet-brain', '5', 'node_modules', 'ruvnet-brain', 'plugin', 'mcp', 'server.mjs');
fs.mkdirSync(path.dirname(SERVER), { recursive: true });
fs.writeFileSync(SERVER, '// stand-in for the pinned package\n');
const ENV = { ...process.env, MISE_DATA_DIR: MISE, XDG_CONFIG_HOME: path.join(ROOT, 'xdg'), STEWARD_CONFIG: path.join(ROOT, 'steward.toml'), GIT_CONFIG_GLOBAL: path.join(ROOT, 'gitconfig'), NO_PROGRESS: '1' };
fs.writeFileSync(ENV.GIT_CONFIG_GLOBAL, '');
const BIN = path.join(__dirname, '..', 'ai-tooling', 'bin', 'approvals.js');
const run = (args, input = '') => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: ENV, input });
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { env: ENV, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
const strip = s => s.replace(/\x1b\[[0-9;]*m/g, '');

const OLD_SCRIPT = '/Users/x/.cache/ruvnet-brain/codex-marketplace/plugin/mcp/server.mjs';
const CFG = (mode, cmd = 'node', script = OLD_SCRIPT) => `# this project's Codex config
[mcp_servers.agentic-qe]
command = "aqe-mcp"
args = []

[mcp_servers.ruvnet-brain]
command = "${cmd}"
args = ["${script}"]
enabled = true

[mcp_servers.ruvnet-brain.tools.ruvnet_cli_run]
approval_mode = "${mode}"

[mcp_servers.ruvnet-brain.tools.search_ruvnet]
approval_mode = "approve"
`;
function project(name, text, { track = false } = {}) {
  const dir = path.join(PROJECTS, name);
  fs.mkdirSync(path.join(dir, '.codex'), { recursive: true });
  git(dir, 'init', '-q', '-b', 'main'); git(dir, 'config', 'user.email', 't@e.com'); git(dir, 'config', 'user.name', 't');
  const f = path.join(dir, '.codex', 'config.toml');
  fs.writeFileSync(f, text);
  fs.writeFileSync(path.join(dir, 'package.json'), '{}\n');
  if (track) { git(dir, 'add', '.codex/config.toml'); git(dir, 'commit', '-qm', 'x'); }
  return f;
}
const reset = () => { for (const d of fs.readdirSync(PROJECTS)) fs.rmSync(path.join(PROJECTS, d), { recursive: true, force: true }); };

test('plan: finds the auto-approved tool and the bare node, skips tracked files, compliant ones and missing tables; writes nothing', () => {
  reset();
  const a = project('a', CFG('approve'));
  project('tracked', CFG('approve'), { track: true });
  project('ok', CFG('prompt', '/Users/x/.local/share/mise/installs/node/26/bin/node', SERVER));
  project('none', '[mcp_servers.agentic-qe]\ncommand = "aqe-mcp"\n');
  const before = fs.readFileSync(a, 'utf8');
  const r = run([]);
  assert.equal(r.status, 0, r.stderr);
  const out = strip(r.stdout);
  assert.match(out, /apply .*\/a\/\.codex\/config\.toml +ruvnet-brain ruvnet_cli_run: approve → prompt; ruvnet-brain: command node → .*; ruvnet-brain: script .*codex-marketplace.* → .*npm-ruvnet-brain\/5\//);
  assert.match(out, /SKIP .*tracked\/.*tracked by Git/);
  assert.doesNotMatch(out, /\/ok\/\.codex|\/none\/\.codex/);
  assert.equal(fs.readFileSync(a, 'utf8'), before);
});

test('apply: "n" changes nothing; "y" changes exactly the three lines, backs up, writes a receipt, and rolls back', () => {
  reset();
  const f = project('a', CFG('approve'));
  const orig = fs.readFileSync(f, 'utf8');
  assert.equal(run(['--apply'], 'n\n').status, 0);
  assert.equal(fs.readFileSync(f, 'utf8'), orig);

  const done = run(['--apply'], 'y\n');
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const now = fs.readFileSync(f, 'utf8');
  const a = orig.split('\n'), b = now.split('\n');
  assert.equal(a.length, b.length);
  const diff = a.map((l, i) => [l, b[i]]).filter(([x, y]) => x !== y);
  assert.equal(diff.length, 3, JSON.stringify(diff));
  assert.deepEqual(diff.map(d => d[1].replace(/"\/.*\/installs/g, '"…/installs')), ['command = "…/installs/node/26/bin/node"', 'args = ["…/installs/npm-ruvnet-brain/5/node_modules/ruvnet-brain/plugin/mcp/server.mjs"]', 'approval_mode = "prompt"']);
  assert.match(now, /^# this project's Codex config/); // comments stay
  assert.match(now, /\[mcp_servers\.ruvnet-brain\.tools\.search_ruvnet\]\napproval_mode = "approve"/); // the read-only tool stays approved
  assert.match(strip(run([]).stdout), /already matches/);

  const bk = path.join(ROOT, 'state', 'backups');
  const dir = fs.readdirSync(bk).find(d => d.startsWith('approvals-'));
  const receipt = path.join(bk, dir, 'receipt.json');
  assert.equal(JSON.parse(fs.readFileSync(receipt, 'utf8')).kind, 'approvals');
  const back = run(['--rollback', receipt], 'y\n');
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.equal(fs.readFileSync(f, 'utf8'), orig);
});

test('apply: a server that already prompts only gets its bare node replaced; a missing approval_mode line is added', () => {
  reset();
  const f = project('p', CFG('prompt'));
  const g = project('m', CFG('approve').replace('approval_mode = "approve"\n\n[mcp_servers.ruvnet-brain.tools.search', '\n[mcp_servers.ruvnet-brain.tools.search'));
  assert.doesNotMatch(fs.readFileSync(g, 'utf8'), /ruvnet_cli_run\]\napproval_mode/);
  assert.equal(run(['--apply'], 'y\n').status, 0);
  assert.match(fs.readFileSync(f, 'utf8'), /command = ".*\/node\/26\/bin\/node"/);
  assert.match(fs.readFileSync(f, 'utf8'), /ruvnet_cli_run\]\napproval_mode = "prompt"/);
  assert.match(fs.readFileSync(g, 'utf8'), /ruvnet_cli_run\]\napproval_mode = "prompt"/);
});

test('the Brain server script follows [brain] codex_server: an old steward path is replaced, an owner path is kept and listed, a comment stays', () => {
  reset();
  const OLD_MISE = '/Users/x/.local/share/mise/installs/npm-ruvnet-brain/5.5.6/node_modules/ruvnet-brain/plugin/mcp/server.mjs';
  const a = project('old-mise', CFG('prompt', '/n/bin/node', OLD_MISE).replace(/(args = \["[^"]+"\])/, '$1  # keep this'));
  const mine = project('mine', CFG('prompt', '/n/bin/node', '/Users/x/my-fork/server.mjs'));
  const good = project('good', CFG('prompt', '/n/bin/node', SERVER));
  const goodBefore = fs.readFileSync(good, 'utf8'), mineBefore = fs.readFileSync(mine, 'utf8');
  const out = strip(run([]).stdout);
  assert.match(out, /apply .*\/old-mise\/\.codex\/config\.toml +ruvnet-brain: script .*5\.5\.6.* → /);
  assert.match(out, /KEPT .*\/mine\/\.codex\/config\.toml +ruvnet-brain: args .*my-fork.* isn't one the steward wrote; kept/);
  assert.doesNotMatch(out, /\/good\/\.codex/);
  assert.equal(run(['--apply'], 'y\n').status, 0);
  assert.match(fs.readFileSync(a, 'utf8'), new RegExp(`args = \\["${SERVER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\]  # keep this`));
  assert.equal(fs.readFileSync(mine, 'utf8'), mineBefore);
  assert.equal(fs.readFileSync(good, 'utf8'), goodBefore);
});

test('the Brain server script is not changed to a path that does not exist', () => {
  reset();
  const f = project('x', CFG('prompt', '/n/bin/node'));
  const before = fs.readFileSync(f, 'utf8');
  fs.renameSync(SERVER, `${SERVER}.away`);
  try {
    const out = strip(run([]).stdout);
    assert.match(out, /SKIP .*\/x\/\.codex\/config\.toml.*server\.mjs doesn't exist/);
    assert.equal(run(['--apply'], 'y\n').status, 0);
    assert.equal(fs.readFileSync(f, 'utf8'), before);
  } finally { fs.renameSync(`${SERVER}.away`, SERVER); }
});

test('server scripts are policy-driven: the code names no server; an owner entry adds another tool, off drops the shipped one, a bad entry is reported', () => {
  for (const f of ['ai-tooling/bin/approvals.js', 'lib/codexserver.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.doesNotMatch(src, /mcp_servers\.ruvnet-brain|'ruvnet-brain'|"ruvnet-brain"|\[brain\]/, `${f} names the Brain server`);
  }
  // an instance of its own: the examples plus the owner's entries
  const inst = path.join(ROOT, 'instance');
  fs.cpSync(path.join(__dirname, '..', 'examples'), inst, { recursive: true });
  const other = path.join(ROOT, 'other', 'server.js');
  fs.mkdirSync(path.dirname(other), { recursive: true });
  fs.writeFileSync(other, '//');
  fs.appendFileSync(path.join(inst, 'ai-tooling', 'ai-tooling.toml'), `
[[codex_server_path]]
server = "ruvnet-brain"
off = true

[[codex_server_path]]
server = "other-tool"
script = "${other}"
replaces = ['/old/other-tool/server\\.js$']
why = "a stand-in tool"

[[codex_server_path]]
server = "broken"
why = "no script"
`);
  reset();
  const cfg = (script, name = 'other-tool') => `[mcp_servers.${name}]\ncommand = "/n/bin/node"\nargs = ["${script}"]\nenabled = true\n`;
  const a = project('a', cfg('/Users/x/old/other-tool/server.js') + cfg(OLD_SCRIPT, 'ruvnet-brain'));
  const b = project('b', cfg('/Users/x/mine/server.js'));
  const env = { ...ENV, STEWARD_INSTANCE: inst };
  const plan = spawnSync(process.execPath, [BIN], { encoding: 'utf8', env });
  const out = strip(plan.stdout);
  assert.match(out, /WARN +codex_server_path broken: .*left out/);
  assert.match(out, /other-tool must run .*server\.js \(a stand-in tool\)/);
  assert.doesNotMatch(out, /ruvnet-brain must run/);
  assert.match(out, /apply .*\/a\/\.codex\/config\.toml +other-tool: script .*old\/other-tool\/server\.js → /);
  assert.match(out, /KEPT .*\/b\/\.codex\/config\.toml +other-tool: args .*mine.* isn't one the steward wrote; kept/);
  const bBefore = fs.readFileSync(b, 'utf8');
  assert.equal(spawnSync(process.execPath, [BIN, '--apply'], { encoding: 'utf8', env, input: 'y\n' }).status, 0);
  const now = fs.readFileSync(a, 'utf8');
  assert.ok(now.includes(`[mcp_servers.other-tool]\ncommand = "/n/bin/node"\nargs = ["${other}"]`));
  assert.ok(now.includes(OLD_SCRIPT), 'the shipped Brain entry is off: its server keeps its old script');
  assert.equal(fs.readFileSync(b, 'utf8'), bBefore);
});

test('codexserver.merge: script_from reads the policy; the owner replaces by server; a missing key or a bad pattern is reported', () => {
  const S = require('../lib/codexserver.js');
  const d = [{ server: 'a', script_from: 'x.y', replaces: ['/old$'], why: 'A' }];
  let m = S.merge(d, [], { x: { y: '/tmp/p/a.js' } });
  assert.deepEqual(m.entries.map(e => [e.server, e.script, e.source, e.replaces[0].test('/old')]), [['a', '/tmp/p/a.js', 'default', true]]);
  m = S.merge(d, [{ server: 'a', script: '/mine.js', replaces: [], why: 'mine' }], {});
  assert.deepEqual(m.entries.map(e => [e.script, e.source]), [['/mine.js', 'yours']]);
  m = S.merge(d, [{ server: 'b', script: '/b.js', replaces: ['('], why: 'bad' }], {});
  assert.deepEqual(m.entries, []);
  assert.ok(m.warnings.some(w => /a: x\.y is not set in ai-tooling\.toml; left out/.test(w)) && m.warnings.some(w => /b: replaces: \( is not a regular expression/.test(w)));
});

test('rollback refuses when a file changed since', () => {
  reset();
  const f = project('a', CFG('approve'));
  assert.equal(run(['--apply'], 'y\n').status, 0);
  fs.appendFileSync(f, '# edited later\n');
  const bk = path.join(ROOT, 'state', 'backups');
  const dirs = fs.readdirSync(bk).filter(d => d.startsWith('approvals-')).sort();
  const r = run(['--rollback', path.join(bk, dirs[dirs.length - 1], 'receipt.json')], 'y\n');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /refusing/);
});

test('the Brain profile renders search_ruvnet as approve and ruvnet_cli_run as prompt (even with approvals off), with the stable node', () => {
  const F = require('../lib/profiles.js');
  const full = F.render(['brain'], '/tmp/p', {}).codex.mcp_servers['ruvnet-brain'];
  assert.equal(full.tools.search_ruvnet.approval_mode, 'approve');
  assert.equal(full.tools.ruvnet_cli_run.approval_mode, 'prompt');
  assert.match(full.command, /\/installs\/node\/26\/bin\/node$/);
  const off = F.render(['brain'], '/tmp/p', { approvals: false }).codex.mcp_servers['ruvnet-brain'];
  assert.deepEqual(off.tools, { ruvnet_cli_run: { approval_mode: 'prompt' } });
});
