// Brain's Codex plugin follows the mise pin (D111): lib/braincodex.js and ai-tooling/bin/brain-codex.js against a throwaway
// Codex home, a stand-in `codex` that behaves as codex-cli 0.174.0 did when it was tried in a scratch CODEX_HOME (marketplace
// add records the real path, plugin add replaces the cache and turns the plugin on at user level), and a stand-in `mise`.
// No network and nothing outside the temp folder. Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const B = require('../lib/braincodex.js');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-braincodex-')));
const BIN = path.join(ROOT, 'bin');
const MISE = path.join(ROOT, 'mise');
const HOME = path.join(ROOT, 'home');
const CODEX_HOME = path.join(HOME, '.codex');
const SCRIPT = path.join(__dirname, '..', 'ai-tooling', 'bin', 'brain-codex.js');
const strip = s => s.replace(/\x1b\[[0-9;]*m/g, '');
fs.mkdirSync(BIN, { recursive: true });
fs.mkdirSync(path.join(ROOT, 'state'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'steward.toml'), `[paths]\nstate = "${path.join(ROOT, 'state')}"\n`);

const KEY = 'ruvnet-brain@ruvnet-brain:hooks/codex-hooks.json';
const HOOKS = { hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo start' }] }], Stop: [{ hooks: [{ type: 'command', command: 'echo stop' }, { type: 'command', command: 'echo stop2' }] }] } };
// the stand-in for Brain's scripts/codex-hook-trust.mjs: a hash of the command text per key, the same shape as the real helper's Map
const TRUST_STUB = `export function codexHookIdentities(f, src = 'ruvnet-brain@ruvnet-brain:hooks/codex-hooks.json') {
  const out = new Map(); const labels = { SessionStart: 'session_start', Stop: 'stop' };
  for (const [ev, groups] of Object.entries(f.hooks)) groups.forEach((g, gi) => g.hooks.forEach((h, hi) => out.set(src + ':' + labels[ev] + ':' + gi + ':' + hi, 'sha256:' + Buffer.from(h.command).toString('hex'))));
  return out;
}\n`;

// package(version) — a mise-like install of npm:ruvnet-brain@version, with a Codex plugin of that version
function pkg(version) {
  const dir = path.join(MISE, 'npm-ruvnet-brain', version, 'node_modules', 'ruvnet-brain');
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'plugin', '.codex-plugin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'plugin', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'ruvnet-brain', plugins: [{ name: 'ruvnet-brain', source: './plugin' }] }));
  fs.writeFileSync(path.join(dir, 'plugin', '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
  fs.writeFileSync(path.join(dir, 'plugin', 'hooks', 'codex-hooks.json'), JSON.stringify(HOOKS));
  fs.writeFileSync(path.join(dir, 'scripts', 'codex-hook-trust.mjs'), TRUST_STUB);
  return dir;
}
// the stand-in `mise`: `where npm:ruvnet-brain@X` and `current`
fs.writeFileSync(path.join(BIN, 'mise'), `#!${process.execPath}
const [a, b] = process.argv.slice(2);
if (a === 'where') { const v = b.split('@')[1]; const d = ${JSON.stringify(path.join(MISE, 'npm-ruvnet-brain'))} + '/' + v; if (!require('fs').existsSync(d)) process.exit(1); console.log(d); }
else if (a === 'current') console.log(process.env.STUB_PIN || '5.5.7');
else process.exit(2);
`, { mode: 0o755 });
// the stand-in `codex` (what codex-cli 0.174.0 did in a scratch CODEX_HOME): works on $CODEX_HOME/config.toml and the cache
fs.writeFileSync(path.join(BIN, 'codex'), `#!${process.execPath}
const fs = require('fs'), path = require('path');
const home = process.env.CODEX_HOME, cfg = path.join(home, 'config.toml'), argv = process.argv.slice(2);
fs.appendFileSync(path.join(home, 'calls.log'), argv.join(' ') + '\\n');
const fail = process.env.STUB_FAIL || '';
const text = () => fs.readFileSync(cfg, 'utf8');
const drop = t => text().replace(/\\[marketplaces\\.ruvnet-brain\\]\\n(?:[^\\[\\n][^\\n]*\\n)*\\n?/, '');
const [a, b, c, d] = argv;
if (a === 'plugin' && b === 'marketplace' && c === 'list') {
  const m = text().match(/\\[marketplaces\\.ruvnet-brain\\]\\nsource_type = "local"\\nsource = "([^"]*)"/);
  console.log(JSON.stringify({ marketplaces: m ? [{ name: 'ruvnet-brain', root: m[1], marketplaceSource: { sourceType: 'local', source: m[1] } }] : [] }));
} else if (a === 'plugin' && b === 'marketplace' && c === 'remove') {
  if (fail === 'remove') { console.error('boom'); process.exit(1); }
  fs.writeFileSync(cfg, drop()); console.log(JSON.stringify({ marketplaceName: 'ruvnet-brain', installedRoot: null }));
} else if (a === 'plugin' && b === 'marketplace' && c === 'add') {
  if (fail === 'add' && !d.includes('4.7.6')) { console.error('cannot add'); process.exit(1); }
  const root = fs.realpathSync(d);
  fs.writeFileSync(cfg, text().replace(/\\n*$/, '\\n') + '\\n[marketplaces.ruvnet-brain]\\nsource_type = "local"\\nsource = "' + root + '"\\n');
  console.log(JSON.stringify({ marketplaceName: 'ruvnet-brain', installedRoot: root, alreadyAdded: false }));
} else if (a === 'plugin' && b === 'add') {
  if (fail === 'plugin-add') { console.error('no plugin'); process.exit(1); }
  const m = text().match(/\\[marketplaces\\.ruvnet-brain\\]\\nsource_type = "local"\\nsource = "([^"]*)"/);
  const src = path.join(m[1], 'plugin'), version = JSON.parse(fs.readFileSync(path.join(src, '.codex-plugin', 'plugin.json'), 'utf8')).version;
  const root = path.join(home, 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
  fs.rmSync(root, { recursive: true, force: true });
  fs.cpSync(src, path.join(root, version), { recursive: true });
  const t = text(); fs.writeFileSync(cfg, /\\[plugins\\."ruvnet-brain@ruvnet-brain"\\]/.test(t) ? t.replace(/(\\[plugins\\."ruvnet-brain@ruvnet-brain"\\]\\n)enabled = false/, '$1enabled = true') : t + '\\n[plugins."ruvnet-brain@ruvnet-brain"]\\nenabled = true\\n');
  if (fail === 'server') fs.appendFileSync(cfg, '\\n[mcp_servers.ruvnet-brain]\\ncommand = "node"\\n');
  console.log(JSON.stringify({ pluginId: 'ruvnet-brain@ruvnet-brain', name: 'ruvnet-brain', marketplaceName: 'ruvnet-brain', version: fail === 'wrong-version' ? '0.0.1' : version, installedPath: path.join(root, version) }));
} else { console.error('unexpected: ' + argv.join(' ')); process.exit(2); }
`, { mode: 0o755 });

const env = (extra = {}) => ({ ...process.env, HOME, CODEX_HOME, PATH: `${BIN}:${process.env.PATH}`, STEWARD_CONFIG: path.join(ROOT, 'steward.toml'), XDG_CONFIG_HOME: path.join(ROOT, 'xdg'), NO_PROGRESS: '1', ...extra });
const run = (args, extra) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: env(extra) });
const calls = () => (fs.existsSync(path.join(CODEX_HOME, 'calls.log')) ? fs.readFileSync(path.join(CODEX_HOME, 'calls.log'), 'utf8').trim().split('\n') : []);
const cfg = () => fs.readFileSync(path.join(CODEX_HOME, 'config.toml'), 'utf8');
const hashOf = cmd => `sha256:${Buffer.from(cmd).toString('hex')}`;

// the machine before the move: Brain 4.7.6's copy as the marketplace and in Codex's cache, user flag off, 3 hooks accepted
function before({ enabled = false, extra = '', accept = true } = {}) {
  fs.rmSync(CODEX_HOME, { recursive: true, force: true });
  fs.rmSync(MISE, { recursive: true, force: true });
  const old = pkg('4.7.6');
  pkg('5.5.7');
  const cache = path.join(CODEX_HOME, 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain', '4.7.6');
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.cpSync(path.join(old, 'plugin'), cache, { recursive: true });
  const trust = accept ? [['session_start:0:0', 'echo start'], ['stop:0:0', 'echo stop'], ['stop:0:1', 'echo stop2']].map(([k, c]) => `\n[hooks.state."${KEY}:${k}"]\ntrusted_hash = "${hashOf(c)}"\n`).join('') : '';
  fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), `# my Codex config\n[marketplaces.ruvnet-brain]\nsource_type = "local"\nsource = "${old}"\n\n[plugins."ruvnet-brain@ruvnet-brain"]\nenabled = ${enabled}  # keep off\n\n[plugins."other@x"]\nenabled = true\n${trust}${extra}`);
  return old;
}

test('installed: the lower of the marketplace and the cache; a missing piece counts as 0.0.0', () => {
  const old = before();
  assert.equal(run(['--installed']).stdout.trim(), '4.7.6');
  // marketplace moved, cache not: still the old version
  fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), cfg().replace(old, path.join(MISE, 'npm-ruvnet-brain', '5.5.7', 'node_modules', 'ruvnet-brain')));
  assert.equal(run(['--installed']).stdout.trim(), '4.7.6');
  fs.rmSync(path.join(CODEX_HOME, 'plugins'), { recursive: true });
  assert.equal(run(['--installed']).stdout.trim(), '0.0.0');
});

test('apply: points Codex at the pinned package, replaces the cache, turns the user flag back off, keeps the rest of the file', () => {
  before({ enabled: false });
  const r = run(['--apply', '5.5.7']);
  const out = strip(r.stdout);
  assert.equal(r.status, 0, r.stderr + out);
  assert.match(out, /brain-codex ok: Codex plugin 5\.5\.7 from /);
  assert.deepEqual(calls(), ['plugin marketplace list --json', 'plugin marketplace remove ruvnet-brain --json', `plugin marketplace add ${path.join(MISE, 'npm-ruvnet-brain', '5.5.7', 'node_modules', 'ruvnet-brain')} --json`, 'plugin add ruvnet-brain@ruvnet-brain --json']);
  const text = cfg();
  assert.match(text, /\[plugins\."ruvnet-brain@ruvnet-brain"\]\nenabled = false {2}# keep off/);   // flipped on by plugin add, back to false, comment kept
  assert.match(text, /# my Codex config/);
  assert.match(text, /\[plugins\."other@x"\]\nenabled = true/);
  assert.equal(B.marketplaceSource(CODEX_HOME), path.join(MISE, 'npm-ruvnet-brain', '5.5.7', 'node_modules', 'ruvnet-brain'));
  assert.deepEqual(B.cacheVersions(CODEX_HOME).map(e => e.version), ['5.5.7']);   // the 4.7.6 copy is gone: codex plugin add replaced it
  assert.equal(run(['--installed']).stdout.trim(), '5.5.7');
  assert.equal((text.match(/\[hooks\.state\./g) || []).length, 3);                  // the owner's hook trust is untouched
});

test('apply: says which hooks wait for the owner, and never accepts them', () => {
  before();
  // the 5.5.7 package changed one hook: the stop:0:1 handler's command
  const hooks = path.join(MISE, 'npm-ruvnet-brain', '5.5.7', 'node_modules', 'ruvnet-brain', 'plugin', 'hooks', 'codex-hooks.json');
  fs.writeFileSync(hooks, JSON.stringify({ hooks: { ...HOOKS.hooks, Stop: [{ hooks: [{ type: 'command', command: 'echo stop' }, { type: 'command', command: 'echo CHANGED' }] }] } }));
  const before_ = cfg().match(/trusted_hash = "[^"]+"/g);
  const r = run(['--apply', '5.5.7']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(strip(r.stdout), /NEXT \(yours, in Codex\): 1 of 3 Brain hooks wait for your review/);
  assert.deepEqual(cfg().match(/trusted_hash = "[^"]+"/g), before_);
});

test('apply: a user-level flag already off stays off, and no flag is added when the plugin has no table', () => {
  before({ enabled: false });
  fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), cfg().replace(/\[plugins\."ruvnet-brain@ruvnet-brain"\]\nenabled = false[^\n]*\n\n/, ''));
  const r = run(['--apply', '5.5.7']);
  // plugin add made the table (enabled = true); the updater turns it back off
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(B.pluginEnabled(CODEX_HOME), false);
});

test('apply: refuses a version mise has no plugin for, and changes nothing', () => {
  before();
  const text = cfg();
  const r = run(['--apply', '9.9.9']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /mise has no npm:ruvnet-brain@9\.9\.9 install/);
  assert.equal(cfg(), text);
  assert.deepEqual(calls(), []);
});

test('apply: a failed marketplace add puts the previous marketplace back and stops', () => {
  const old = before();
  const r = run(['--apply', '5.5.7'], { STUB_FAIL: 'add' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /marketplace add .* failed/);
  assert.match(strip(r.stdout), /the previous marketplace .* was added back/);
  assert.equal(B.marketplaceSource(CODEX_HOME), fs.realpathSync(old));
  assert.equal(run(['--installed']).stdout.trim(), '4.7.6');
});

test('apply: a failed plugin add, a wrong version, or a user-level server block stops the run with a way back', () => {
  before();
  let r = run(['--apply', '5.5.7'], { STUB_FAIL: 'plugin-add' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /codex plugin add ruvnet-brain@ruvnet-brain failed/);
  before();
  r = run(['--apply', '5.5.7'], { STUB_FAIL: 'wrong-version' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Codex installed 0\.0\.1, not 5\.5\.7/);
  before();
  r = run(['--apply', '5.5.7'], { STUB_FAIL: 'server' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\[mcp_servers\.ruvnet-brain\] block.*\(D55\)/);
});

test('setEnabled and tableValue: one line changes, comments and other tables stay; quoted table names resolve', () => {
  const t = '[plugins."a@b"]\nenabled = true # why\n\n[plugins."c@d"]\nenabled = true\n';
  assert.equal(B.setEnabled(t, ['plugins', 'a@b'], false), '[plugins."a@b"]\nenabled = false # why\n\n[plugins."c@d"]\nenabled = true\n');
  assert.equal(B.setEnabled(t, ['plugins', 'nope'], false), t);
  assert.equal(B.tableValue(t, ['plugins', 'c@d'], 'enabled'), true);
  assert.equal(B.tableValue('[marketplaces.x]\nsource = "/p q"\n', ['marketplaces', 'x'], 'source'), '/p q');
});

test('hookTrust: counts the hooks that match, changed and new, by the package helper', () => {
  before();
  const pkgDir = path.join(MISE, 'npm-ruvnet-brain', '4.7.6', 'node_modules', 'ruvnet-brain');
  assert.deepEqual(B.hookTrust(CODEX_HOME, pkgDir), { total: 3, trusted: 3, held: 0, untrusted: 0 });
  fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), cfg().replace(hashOf('echo start'), 'sha256:old'));
  assert.deepEqual(B.hookTrust(CODEX_HOME, pkgDir), { total: 3, trusted: 2, held: 1, untrusted: 0 });
  before({ accept: false });
  assert.deepEqual(B.hookTrust(CODEX_HOME, pkgDir), { total: 3, trusted: 0, held: 0, untrusted: 3 });
  assert.equal(B.hookTrust(CODEX_HOME, path.join(ROOT, 'nowhere')), null);
});

test('driftLines: names each piece that lags the pin; reports nothing on a machine Codex never gave Brain', () => {
  const old = before({ enabled: true, extra: '\n[mcp_servers.ruvnet-brain]\ncommand = "node"\n' });
  const pin = path.join(MISE, 'npm-ruvnet-brain', '5.5.7', 'node_modules', 'ruvnet-brain');
  const msgs = B.driftLines({ codexHome: CODEX_HOME, miseVersion: '5.5.7', miseDir: pin }).map(l => `${l.level} ${l.msg}`);
  assert.ok(msgs.some(m => /^DRIFT Codex marketplace "ruvnet-brain" offers Brain 4\.7\.6, the mise pin is 5\.5\.7/.test(m)), msgs.join('\n'));
  assert.ok(msgs.some(m => /^DRIFT Codex's cached Brain plugin is 4\.7\.6, the mise pin is 5\.5\.7/.test(m)));
  assert.ok(msgs.some(m => /^DRIFT .*turns the Brain plugin on for every project \(D55\)/.test(m)));
  assert.ok(msgs.some(m => /^DRIFT .*\[mcp_servers\.ruvnet-brain\] block/.test(m)));
  assert.ok(msgs.every(m => !/need your review/.test(m)));   // the cache is 4.7.6, so no review count against 5.5.7
  // a marketplace folder that was pruned
  fs.rmSync(old, { recursive: true });
  assert.ok(B.driftLines({ codexHome: CODEX_HOME, miseVersion: '5.5.7', miseDir: pin }).some(l => /which doesn't exist/.test(l.msg)));
  // after the move: all ok, and the hooks the owner hasn't reviewed are a WARN, not DRIFT
  before();
  assert.equal(run(['--apply', '5.5.7']).status, 0);
  let lines = B.driftLines({ codexHome: CODEX_HOME, miseVersion: '5.5.7', miseDir: pin });
  assert.deepEqual(lines.filter(l => l.level === 'DRIFT'), []);
  assert.ok(lines.some(l => l.level === 'ok' && /all 3 Brain hooks match/.test(l.msg)), JSON.stringify(lines));
  fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), cfg().replace(hashOf('echo start'), 'sha256:old'));
  lines = B.driftLines({ codexHome: CODEX_HOME, miseVersion: '5.5.7', miseDir: pin });
  assert.ok(lines.some(l => l.level === 'WARN' && /1 of 3 Brain hook\(s\) need your review/.test(l.msg)));
  fs.rmSync(CODEX_HOME, { recursive: true });
  fs.mkdirSync(CODEX_HOME, { recursive: true });
  fs.writeFileSync(path.join(CODEX_HOME, 'config.toml'), '[plugins."other@x"]\nenabled = true\n');
  assert.deepEqual(B.driftLines({ codexHome: CODEX_HOME, miseVersion: '5.5.7', miseDir: pin }), []);
});

test('the shipped brain-codex updater is complete, follows the pin and is active only where Codex holds the plugin', () => {
  const U = require('../lib/updaters.js');
  const toml = fs.readFileSync(path.join(__dirname, '..', 'supply-chain', 'host-defaults.toml'), 'utf8');
  assert.match(toml, /name = "brain-codex"/);
  const out = spawnSync(process.execPath, ['-e', `const h=require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'host.js'))}).load(); const u=h.policy.updater.find(x=>x.name==='brain-codex'); console.log(JSON.stringify(u))`], { encoding: 'utf8', env: env({ STEWARD_INSTANCE: path.join(__dirname, '..', 'examples') }) });
  const u = JSON.parse(out.stdout);
  assert.deepEqual(U.problems(u), []);
  assert.equal(u.follows, 'npm:ruvnet-brain');
  assert.equal(u.class, 'gated');
  assert.equal(u.when, '~/.codex/plugins/cache/ruvnet-brain');
  assert.ok(u.backup.includes('~/.codex/config.toml') && u.backup.includes('~/.codex/plugins/cache/ruvnet-brain'));
  assert.equal(U.active({ updater: [u] }).length, 0 + (fs.existsSync(path.join(os.homedir(), '.codex', 'plugins', 'cache', 'ruvnet-brain')) ? 1 : 0));
  assert.match(u.apply, /\{version\}/);
  assert.equal(process.env.STEWARD_ENGINE, require('../lib/config.js').REPO_ROOT);   // updaters.js exposes the engine folder to the commands
});
