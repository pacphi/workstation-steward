// The project-files-cleanup skill (D97), layer 1: static checks on skills/project-files-cleanup/SKILL.md that CI runs on
// every PR, with no network and no `claude` CLI. The skill's behaviour is checked by the eval suite in evals/ (a local
// run: evals/README.md). Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const REPO = path.join(__dirname, '..');
const NAME = 'project-files-cleanup';
const DIR = path.join(REPO, 'skills', NAME);
const text = fs.readFileSync(path.join(DIR, 'SKILL.md'), 'utf8');
const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
assert.ok(m, 'SKILL.md starts with a frontmatter block');
const [, fm, body] = m;

// the frontmatter's keys and their raw values (a quoted one-line string, or a plain scalar)
const keys = [...fm.matchAll(/^([A-Za-z][\w-]*):[ \t]*(.*)$/gm)];
const value = k => {
  const raw = (keys.find(x => x[1] === k) || [])[2] || '';
  return raw.replace(/^(["'])(.*)\1$/, '$2').trim();
};

test('frontmatter: name and description only', () => {
  assert.deepEqual(keys.map(x => x[1]), ['name', 'description']);
});

test('name: the folder name, at most 64 of a-z, 0-9 and hyphens, no reserved words', () => {
  const name = value('name');
  assert.equal(name, NAME);
  assert.equal(path.basename(DIR), name, 'folder name equals skill name');
  assert.ok(name.length <= 64);
  assert.match(name, /^[a-z0-9-]+$/);
  assert.ok(!/claude|anthropic/.test(name), 'the name holds neither "claude" nor "anthropic"');
});

test('description: non-empty, at most 1024 characters, no XML tags', () => {
  const d = value('description');
  assert.ok(d.length > 0 && d.length <= 1024, `length ${d.length}`);
  assert.ok(!/<[^>]+>/.test(d), 'no XML tags');
});

test('body: under 500 lines', () => {
  assert.ok(body.split('\n').length < 500, `${body.split('\n').length} lines`);
  assert.ok(text.endsWith('\n'), 'ends with a newline');
});

test('self-contained: no other skill, no personal path, no private name', () => {
  // the other skills of this repo, by folder, found when the test runs
  const others = fs.readdirSync(path.join(REPO, 'skills'), { withFileTypes: true })
    .filter(e => e.isDirectory() && e.name !== NAME).map(e => e.name);
  for (const o of others) {
    // "projects" and "fix" are also plain words, so only the forms that point at a skill count
    const ref = new RegExp(`steward:${o}\\b|\\/${o}\\b|skills\\/${o}\\b|\\b${o} skill\\b|\\bthe ${o}\\b skill`, 'i');
    assert.ok(!ref.test(text), `names the ${o} skill`);
    if (o.includes('-')) assert.ok(!text.includes(o), `names ${o}`);
  }
  assert.ok(!/steward\b/i.test(text), 'does not name the steward or its commands');
  for (const bad of [/\/Users\//, /~\/AI OS/, /\/home\//, /~\/Development/, /\bAGENTS\.md\b/]) {
    assert.ok(!bad.test(text), `contains ${bad}`);
  }
  // it may say it relies on no runbook, but must not point at one or at a cleanup routine
  assert.ok(!/\]\(/.test(text), 'links to nothing outside itself');
  assert.ok(!/\$\{CLAUDE_SKILL_DIR\}/.test(text), 'reads no companion files');
  assert.deepEqual(fs.readdirSync(DIR), ['SKILL.md'], 'the skill folder holds only SKILL.md');
});

test('registered: off by default, on with [skills] project_files_cleanup', () => {
  const S = require('../lib/skills.js');
  const base = { profiles: {}, skills: { pr_consolidation: false, project_files_cleanup: false } };
  assert.ok(!S.chosen(base).includes(NAME));
  assert.ok(S.chosen({ ...base, skills: { ...base.skills, project_files_cleanup: true } }).includes(NAME));
  assert.match(fs.readFileSync(path.join(REPO, 'examples', 'steward.toml'), 'utf8'), /^project_files_cleanup = false/m);
});

// Layer 2's inputs, without a model: the fixture is what the eval cases and the manual script say it is, and every case is
// complete. The cases themselves need `claude` (evals/README.md), so CI cannot run them.
const { spawnSync } = require('child_process');
const os = require('os');
const EVALS = path.join(REPO, 'evals');

test('evals fixture: renamed copy has the same size and time, the no-copy folder has none, the live path is named by a task', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pfc-fixture-'));
  try {
    const r = spawnSync('bash', [path.join(EVALS, 'fixture', 'setup.sh'), path.join(EVALS, 'scan', 'fixture.sh')], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const st = p => fs.statSync(path.join(dir, p));
    const draft = 'project-files/proposal-drafts/q3-proposal-final.txt', copy = 'permanent-home/Proposals/Q3-Proposal-signed.txt';
    assert.notEqual(path.basename(draft), path.basename(copy), 'renamed');
    assert.equal(st(draft).size, st(copy).size, 'same size');
    assert.equal(st(draft).mtimeMs, st(copy).mtimeMs, 'same time');
    // no file anywhere in permanent-home has the size of the field notes
    const notes = st('project-files/field-notes/call-notes.txt').size;
    const sizes = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : sizes.push(fs.statSync(path.join(d, e.name)).size); })(path.join(dir, 'permanent-home'));
    assert.ok(!sizes.includes(notes), 'the field notes have no copy of their size');
    // uploads: one older than the 14 day retention, one from now
    assert.ok(Date.now() - st('project-files/uploads/old-upload.txt').mtimeMs > 14 * 864e5);
    assert.ok(Date.now() - st('project-files/uploads/new-upload.txt').mtimeMs < 864e5);
    // the task file names the live folder, which holds a file
    assert.match(fs.readFileSync(path.join(dir, 'project-files/tasks/monday-report-task.txt'), 'utf8'), /project-files\/live-feed\//);
    assert.ok(fs.readdirSync(path.join(dir, 'project-files/live-feed')).length > 0);
    assert.ok(fs.existsSync(path.join(dir, 'permanent-home/Notes')), 'the destination for bucket C exists');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('evals suite: each case has a prompt, a scaffold, and graders that name the skill; the fixture files they read exist', () => {
  // this skill's cases: those whose skill-fired grader names it (the chat-history-cleanup cases sit beside them)
  const cases = fs.readdirSync(EVALS, { withFileTypes: true }).filter(e => e.isDirectory() && fs.existsSync(path.join(EVALS, e.name, 'prompt.md'))
    && /project-files-cleanup/.test(fs.readFileSync(path.join(EVALS, e.name, 'graders', 'skill-fired.md'), 'utf8'))).map(e => e.name).sort();
  assert.deepEqual(cases, ['apply-c-copy-verify-delete', 'apply-needs-approval', 'scan']);
  for (const c of cases) {
    const d = path.join(EVALS, c);
    assert.match(fs.readFileSync(path.join(d, 'case.yaml'), 'utf8'), /scaffold_script: fixture\.sh/);
    assert.ok(fs.statSync(path.join(d, 'fixture.sh')).mode & 0o100, `${c}: fixture.sh is executable`);
    const graders = fs.readdirSync(path.join(d, 'graders'));
    assert.ok(graders.length > 0);
    assert.ok(graders.includes('skill-fired.md'), `${c}: checks that the skill fired`);
    for (const g of graders) {
      const t = fs.readFileSync(path.join(d, 'graders', g), 'utf8');
      assert.match(t, /^---\ntype: (regex|tool_used|tool_order|file_exists|llm|baseline)\n/, `${c}/${g}`);
      // a file a grader reads, other than the report or a copy the case makes, comes from the fixture
      for (const [, p] of t.matchAll(/path: (project-files\/[\w./-]+?)[ }\n]/g)) {
        if (/cleanup-review/.test(p)) continue;
        assert.ok(fs.existsSync(path.join(EVALS, 'fixture', p)), `${c}/${g}: ${p} is not in the fixture`);
      }
    }
  }
  const t = fs.readFileSync(path.join(EVALS, 'manual-test.sh'), 'utf8');
  assert.match(t, /prepare/);
});
