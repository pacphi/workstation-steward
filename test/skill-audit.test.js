// The skill library audit (D106): lib/skill-audit.js against a throwaway home with skills in every tool's folders, and
// the skill-audit skill's own static checks. No network. Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const SA = require('../lib/skill-audit.js');

const REPO = path.join(__dirname, '..');
const BIN = path.join(REPO, 'bin', 'steward.js');
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const skill = (dir, name, desc = `${name} does one job.`, body = 'Body.') => put(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${desc}\n---\n${body}\n`);

// box() — a home with Claude, Codex, Gemini CLI, Copilot, Grok Build (and the Cursor folders it took over), Hermes and
// the shared folder, plus one checkout with project skills for several tools; and an instance pointing at it all
function box(name, tomlExtra = '') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `steward-skill-audit-${name}-`));
  const home = path.join(root, 'home');
  skill(path.join(home, '.claude', 'skills'), 'my-skill', 'Writes the weekly note. Use when asked to "write the weekly note".', 'Hands off to `codex-one` and /shared-one.');
  fs.symlinkSync(path.join(root, 'nowhere'), path.join(home, '.claude', 'skills', 'gone'));
  skill(path.join(home, '.codex', 'skills'), 'codex-one');
  skill(path.join(home, '.codex', 'skills', '.system'), 'codex-builtin');
  skill(path.join(home, '.gemini', 'skills'), 'gem-one');
  skill(path.join(home, '.gemini', 'extensions', 'ext-a', 'skills'), 'ext-skill');
  skill(path.join(home, '.copilot', 'skills'), 'pilot-one');
  skill(path.join(home, '.grok', 'skills'), 'grok-one');
  skill(path.join(home, '.cursor', 'skills', 'group'), 'cursor-one');
  skill(path.join(home, '.hermes', 'skills', 'mlops'), 'axolotl');
  skill(path.join(home, '.agents', 'skills'), 'shared-one');
  const repo = path.join(home, 'dev', 'repo');
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });
  skill(path.join(repo, '.claude', 'skills'), 'proj-claude');
  skill(path.join(repo, '.github', 'skills'), 'proj-gh');
  skill(path.join(repo, '.cursor', 'skills', 'group'), 'proj-cursor');
  // a backup folder and a worktree (a .git file) are never read
  skill(path.join(home, 'dev', 'repo-backup', '.claude', 'skills'), 'nope');
  fs.mkdirSync(path.join(home, 'dev', 'repo-backup', '.git'), { recursive: true });
  put(path.join(home, 'dev', 'wt', '.git'), 'gitdir: elsewhere\n');
  skill(path.join(home, 'dev', 'wt', '.claude', 'skills'), 'nope-wt');
  const inst = path.join(root, 'inst');
  put(path.join(inst, 'steward.toml'), `schema = 1\n[paths]\nstate = "${root}/state"\nclaude_dir = "${home}/.claude"\ncodex_home = "${home}/.codex"\n[projects]\nroots = ["${home}/dev"]\nexclude = ["${home}/dev/repo"]\n`);
  if (tomlExtra) put(path.join(inst, 'skills', 'skill-audit.toml'), tomlExtra);
  const env = { ...process.env, HOME: home, STEWARD_INSTANCE: inst, NO_PROGRESS: '1', NO_COLOR: '1' };
  for (const k of ['STEWARD_CONFIG', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'DRY_RUN']) delete env[k];
  const run = args => spawnSync(process.execPath, [BIN, 'skills', 'audit', ...args], { cwd: root, encoding: 'utf8', env: { ...env, STEWARD_CWD: root } });
  return { root, home, inst, run, data: f => SA.pageData(fs.readFileSync(path.join(root, f), 'utf8')) };
}

test('first audit: every tool\'s folders, each skill once, with the tools that load it; nothing else written', () => {
  const b = box('first');
  const before = fs.readdirSync(b.root).sort();
  const r = b.run(['--out', 'new.html']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(b.root).sort(), [...before, 'new.html'].sort(), 'writes only the page it was given');
  const d = b.data('new.html');
  const by = Object.fromEntries(d.skills.map(s => [s.id, s]));
  assert.deepEqual(Object.keys(by).sort(), ['agents:shared-one', 'codex:codex-builtin', 'codex:codex-one', 'copilot:pilot-one', 'gemini/ext-a:ext-skill',
    'gemini:gem-one', 'grok:cursor-one', 'grok:grok-one', 'hermes:axolotl', 'my-skill', 'project:cursor:proj-cursor', 'project:github:proj-gh', 'project:proj-claude']);
  assert.deepEqual(by['my-skill'].tools, ['Claude', 'GitHub Copilot', 'Grok Build'], 'other tools read Claude\'s own folder');
  assert.deepEqual(by['agents:shared-one'].tools, ['Codex', 'Gemini CLI', 'Grok Build'], 'Hermes reads the shared folder only when its config says so');
  assert.deepEqual(by['codex:codex-one'].tools, ['Codex', 'Grok Build']);
  assert.deepEqual(by['project:cursor:proj-cursor'].tools, ['Grok Build'], 'the Cursor folders belong to Grok Build');
  assert.ok(by['project:proj-claude'], '[projects] exclude does not hide a checkout\'s skills from the audit');
  assert.equal(by['codex:codex-builtin'].origin, 'OpenAI');
  assert.equal(by['gemini/ext-a:ext-skill'].plugin, 'Ext A');
  assert.equal(by['my-skill'].purpose, 'Writes the weekly note.');
  assert.deepEqual(by['my-skill'].triggers, ['write the weekly note']);
  assert.equal(by['my-skill'].status, '', 'a first audit marks nothing as new');
  assert.equal(by['my-skill'].usage.countLabel, 'No data', 'usage it can\'t read is No data, never zero');
  assert.deepEqual(d.edges.map(e => `${e.source}>${e.target}`).sort(), ['my-skill>agents:shared-one', 'my-skill>codex:codex-one']);
  assert.ok(d.meta.gaps.some(g => /Broken link.*gone/.test(g)), 'a broken link is a gap, not an error');
  assert.ok(d.meta.gaps.some(g => /installed_plugins\.json/.test(g)));
  assert.equal(d.meta.history.length, 1);
  assert.equal(JSON.parse(r.stdout).skills, 13);
});

test('plugin names are title-cased the way the first audits were ("n8n" → "N8N")', () => {
  assert.equal(SA.titleCase('n8n mcp skills'), 'N8N Mcp Skills');
  assert.equal(SA.titleCase('small business'), 'Small Business');
});

test('refresh: judgements carried forward; new, changed and removed marked; the page config kept', () => {
  const b = box('refresh');
  assert.equal(b.run(['--out', 'one.html', '--trigger', 'trig_x', '--url', 'https://claude.ai/artifact/abc']).status, 0);
  const one = b.data('one.html');
  const s = one.skills.find(x => x.id === 'my-skill');
  Object.assign(s, { verdict: 'Merge', reason: 'Same job as gem-one.', dept: 'Writing', usecase: 'Notes' });
  one.overlaps.push({ skills: ['my-skill', 'grok:grok-one'], kind: 'Same job', overlap: 'x', differs: 'y', use: 'z', action: 'merge' });
  one.recs = { top: ['**Merge** [[my-skill]] into [[gemini:gem-one]].'] };
  fs.writeFileSync(path.join(b.root, 'one.html'), SA.writePage(fs.readFileSync(SA.TEMPLATE, 'utf8'), one));
  skill(path.join(b.home, '.claude', 'skills'), 'my-skill', 'Rewritten.', 'New text.');
  skill(path.join(b.home, '.copilot', 'skills'), 'pilot-two');
  fs.rmSync(path.join(b.home, '.grok'), { recursive: true });
  const r = b.run(['--page', 'one.html', '--out', 'two.html']);
  assert.equal(r.status, 0, r.stderr);
  const two = b.data('two.html');
  const m = two.skills.find(x => x.id === 'my-skill');
  assert.equal(m.verdict, 'Merge');
  assert.equal(m.dept, 'Writing');
  assert.equal(m.status, 'changed');
  assert.equal(two.skills.find(x => x.id === 'copilot:pilot-two').status, 'new');
  assert.deepEqual(two.meta.changes.removed.map(x => x.id), ['grok:grok-one']);
  assert.deepEqual(two.overlaps[0].gone, ['grok:grok-one']);
  assert.deepEqual(two.recs, one.recs, 'recommendations are carried forward');
  assert.deepEqual(two.meta.refresh, { trigger: 'trig_x', url: 'https://claude.ai/artifact/abc' });
  assert.ok(!two.edges.some(e => e.source === 'my-skill' && e.target === 'codex:codex-one'), 'a link whose name left the changed text goes');
  assert.equal(two.meta.history.length, 2);
});

test('the machine is named by what the owner set, not by a hostname the router can change', () => {
  const mac = (computer, local, host) => SA.machineIdentity({ platform: 'darwin', hostname: host,
    run: (_c, a) => (a[1] === 'ComputerName' ? computer : a[1] === 'LocalHostName' ? local : '') });
  const id = mac('blackmagic', 'blackmagic', 'mac.lan');
  assert.equal(id.name, 'blackmagic');
  assert.deepEqual(id.aliases, ['mac'], 'the hostname is kept as an alias');
  assert.equal(mac('', '', 'mac.lan').name, 'mac', 'with no ComputerName it falls back to the short hostname');
  const lin = SA.machineIdentity({ platform: 'linux', hostname: 'box.lan', run: () => '', readFile: () => 'devbox\n' });
  assert.deepEqual(lin, { name: 'devbox', aliases: ['box'] }, 'Linux: /etc/hostname when hostnamectl has nothing');
  assert.equal(SA.machineIdentity({ platform: 'linux', hostname: 'box.lan', run: () => 'My Laptop\n' }).name, 'My Laptop');
  assert.equal(SA.machineIdentity({ platform: 'linux', hostname: '', run: () => '', readFile: () => { throw new Error('x'); } }).name, 'this machine');
});

test('a renamed hostname is not a different machine: removals stay real, and old pages with either name still match', () => {
  const b = box('machine');
  assert.equal(b.run(['--out', 'one.html']).status, 0);
  const one = b.data('one.html');
  const write = (name, meta) => fs.writeFileSync(path.join(b.root, name), SA.writePage(fs.readFileSync(SA.TEMPLATE, 'utf8'), { ...one, meta: { ...one.meta, ...meta } }));
  const id = { name: 'blackmagic', aliases: ['mac'] };
  assert.ok(SA.sameMachine({ machine: 'blackmagic' }, id), 'history recorded as blackmagic');
  assert.ok(SA.sameMachine({ machine: 'mac' }, id), 'history recorded as the old hostname');
  assert.ok(SA.sameMachine({ machine: 'Blackmagic' }, id), 'case does not matter');
  assert.ok(SA.sameMachine({ machine: 'old', machineAliases: ['mac'] }, id), 'a recorded alias matches');
  assert.ok(!SA.sameMachine({ machine: 'other-box' }, id));
  // the real command on this machine: the page it just wrote reads as the same machine, with no note
  assert.equal(b.run(['--page', 'one.html', '--out', 'two.html']).status, 0);
  const two = b.data('two.html');
  assert.equal(two.meta.machine, one.meta.machine);
  assert.ok(!two.meta.history.at(-1).note, 'no machine-changed note');
  // a page from a really different machine still says so
  write('other.html', { machine: 'other-box', machineAliases: [] }); // aliases cleared: on a Mac whose hostname differs from its name, the real run's alias would make this page this machine's
  assert.equal(b.run(['--page', 'other.html', '--out', 'three.html']).status, 0);
  assert.match(b.data('three.html').meta.history.at(-1).note, /the last one read other-box/);
});

test('skill-audit.toml: optional labels; a typo is an error; tools narrows what is read', () => {
  const ok = box('labels', 'own_marketplaces = ["mine"]\ntools = ["codex"]\n[vendors]\n"Acme" = ["my-skill"]\n[plugin_names]\next-a = "Ext Alpha"\n[departments]\nmy-skill = ["Writing", "Notes"]\n');
  assert.equal(ok.run(['--out', 'n.html']).status, 0);
  const d = ok.data('n.html');
  assert.equal(d.skills.find(x => x.id === 'my-skill').origin, 'Acme');
  assert.equal(d.skills.find(x => x.id === 'my-skill').dept, 'Writing');
  assert.deepEqual([...new Set(d.skills.map(x => x.ns))].sort(), ['', 'agents', 'codex', 'project'], 'only Claude, Codex and their shared folders');
  const bad = box('bad', 'vendor = ["x"]\n');
  const r = bad.run(['--out', 'n.html']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown key vendor/);
  assert.ok(!fs.existsSync(path.join(bad.root, 'n.html')));
  assert.match(SA.labels({ tools: ['cursor'] }).errors.join(), /unknown tool "cursor"/, 'Cursor is now Grok Build');
});

test('a page without data, and an empty machine, write nothing', () => {
  const b = box('empty');
  fs.writeFileSync(path.join(b.root, 'x.html'), '<html></html>');
  assert.equal(b.run(['--page', 'x.html', '--out', 'n.html']).status, 2);
  fs.rmSync(b.home, { recursive: true });
  fs.mkdirSync(b.home);
  const r = b.run(['--out', 'n.html']);
  assert.equal(r.status, 1);
  assert.ok(!fs.existsSync(path.join(b.root, 'n.html')));
});

test('schedule: weekly, Mondays 02:00 in the zone given; --manual has no schedule', () => {
  const b = box('sched');
  const r = b.run(['schedule', '--json', '--tz', 'America/Los_Angeles', '--url', 'https://claude.ai/artifact/abc', '--folder', '~/work']);
  assert.equal(r.status, 0, r.stderr);
  const t = JSON.parse(r.stdout);
  assert.equal(t.cron, 'CRON_TZ=America/Los_Angeles 0 2 * * 1');
  assert.match(t.prompt, /https:\/\/claude\.ai\/artifact\/abc/);
  assert.match(t.prompt, new RegExp(`${b.home}/work`));
  assert.match(t.prompt, /steward skills audit --page/);
  assert.equal(JSON.parse(b.run(['schedule', '--json', '--manual']).stdout).cron, null);
});

test('the page template: blank data, no one\'s names or ids, and the refresh reads its config from the data', () => {
  const html = fs.readFileSync(SA.TEMPLATE, 'utf8');
  assert.deepEqual(SA.pageData(html), { meta: {}, skills: [], edges: [], overlaps: [] });
  for (const bad of [/trig_[A-Za-z0-9]/, /claude\.ai\/artifact\//, /Half Day/, /AI OS/, /blackmagic/]) assert.ok(!bad.test(html), `the template holds ${bad}`);
  assert.match(html, /TRIG=R\.trigger/);
  // a data blob that holds </script> can't end the block early
  const out = SA.writePage(html, { meta: { notes: ['</script><b>x'] }, skills: [], edges: [], overlaps: [] });
  assert.deepEqual(SA.pageData(out).meta.notes, ['</script><b>x']);
});

test('the skill: frontmatter rules, off by default, only a read-only command pre-approved', () => {
  const text = fs.readFileSync(path.join(REPO, 'skills', 'skill-audit', 'SKILL.md'), 'utf8');
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/)[1];
  const desc = JSON.parse(fm.match(/^description: (".*")$/m)[1]);
  assert.ok(desc.length <= 1024 && !/<[^>]+>/.test(desc));
  assert.ok(text.split('\n').length < 500);
  for (const bad of [/\/Users\//, /\/home\//, /trig_/, /Half Day/]) assert.ok(!bad.test(text), `SKILL.md holds ${bad}`);
  const S = require('../lib/skills.js');
  const base = { profiles: {}, skills: { pr_consolidation: false, project_files_cleanup: false, skill_audit: false } };
  assert.ok(!S.chosen(base).includes('skill-audit'));
  assert.ok(S.chosen({ ...base, skills: { ...base.skills, skill_audit: true } }).includes('skill-audit'));
  assert.match(fs.readFileSync(path.join(REPO, 'examples', 'steward.toml'), 'utf8'), /^skill_audit = false/m);
  const cmd = require('../lib/commands.js').COMMANDS.find(c => c.area === 'skills' && c.name === 'audit');
  assert.ok(cmd && !cmd.writes, 'steward skills audit is read-only');
});
