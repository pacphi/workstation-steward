// The chat-history-cleanup skill (D107): static checks on its SKILL.md and runbook, every helper script against
// fixtures, and the browser snippets run in a VM against a stub of claude.ai. No network, no browser, no `claude` CLI;
// throwaway folders only. The skill's behaviour with a model is checked by its eval cases in evals/ (a local run).
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync, execFileSync } = require('child_process');

const REPO = path.join(__dirname, '..');
const NAME = 'chat-history-cleanup';
const DIR = path.join(REPO, 'skills', NAME);
const SCRIPTS = path.join(DIR, 'scripts');
const CHC = path.join(SCRIPTS, 'chc.js');
const CSV = require(path.join(SCRIPTS, 'lib', 'csv.js'));
const { normalize } = require(path.join(SCRIPTS, 'lib', 'normalize.js'));
const Dt = require(path.join(SCRIPTS, 'lib', 'dates.js'));
const Cat = require(path.join(SCRIPTS, 'lib', 'catalog.js'));
const Mt = require(path.join(SCRIPTS, 'lib', 'match.js'));
const Pl = require(path.join(SCRIPTS, 'lib', 'plan.js'));
const Lg = require(path.join(SCRIPTS, 'lib', 'ledger.js'));
const Sn = require(path.join(SCRIPTS, 'lib', 'snippets.js'));

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chc-test-')));
const ORG = '01234567-89ab-4cde-8f01-23456789abcd';
const id = n => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

// a chat as claude.ai's API gives it (content blocks) or its export (text on the message)
const chat = (n, o = {}) => ({ uuid: id(n), name: o.name || `chat ${n}`, created_at: o.at || '2025-11-20T18:00:00Z', is_archived: false, chat_messages: o.messages || [] });
const human = text => ({ sender: 'human', text, content: [{ type: 'text', text }] });
const said = text => ({ sender: 'assistant', content: [{ type: 'text', text }] });
const tool = (name, input) => ({ sender: 'assistant', content: [{ type: 'tool_use', name, input }] });
const CODE = 'public class TicTacToeBoard { void placeMarker() {} }\nclass WinningLineChecker {}\n// GameRunner.java';

// --- the skill's files

const text = fs.readFileSync(path.join(DIR, 'SKILL.md'), 'utf8');
const fm = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);

test('SKILL.md: name and description only; the name is the folder, the description says when to use it', () => {
  assert.ok(fm, 'frontmatter');
  const keys = [...fm[1].matchAll(/^([A-Za-z][\w-]*):[ \t]*(.*)$/gm)];
  assert.deepEqual(keys.map(k => k[1]), ['name', 'description']);
  assert.equal(keys[0][2].trim(), NAME);
  assert.match(NAME, /^[a-z0-9-]{1,64}$/);
  assert.ok(!/claude|anthropic/.test(NAME));
  const d = keys[1][2].replace(/^"(.*)"$/, '$1');
  assert.ok(d.length > 0 && d.length <= 1024, `description length ${d.length}`);
  assert.ok(!/<[^>]+>/.test(d), 'no XML tags');
  assert.match(d, /Use when/);
  assert.ok(fm[2].split('\n').length < 500);
});

test('SKILL.md and the runbook: the rules that never bend, every file they name exists, no personal data', () => {
  for (const rule of [/Scan changes nothing in claude\.ai/, /approved by name in this conversation/, /never approval/, /permanent/, /verified/, /never edit or remove a chat link/, /Never read, copy or export a cookie or\s+token/]) {
    assert.match(text, rule);
  }
  const runbook = fs.readFileSync(path.join(DIR, 'runbook.md'), 'utf8');
  for (const [, rel] of `${text}\n${runbook}`.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]+)/g)) assert.ok(fs.existsSync(path.join(DIR, rel)), `${rel} exists`);
  for (const section of ['## Scan', '## Apply', '## Review', '## The catalog', '## The yearly task']) assert.ok(runbook.includes(section), section);
  for (const t of [text, runbook]) {
    for (const bad of [/\/Users\//, /~\/AI OS/, /\/home\/\w/, /~\/Development/, /01c1c969/]) assert.ok(!bad.test(t), `contains ${bad}`);
  }
});

test('self-contained: works without the steward (it may only offer steward config for defaults), so it ships as a .skill too', () => {
  const others = fs.readdirSync(path.join(REPO, 'skills'), { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== NAME).map(e => e.name);
  for (const f of ['SKILL.md', 'runbook.md']) {
    const t = fs.readFileSync(path.join(DIR, f), 'utf8');
    for (const o of others) assert.ok(!new RegExp(`steward:${o}\\b|skills/${o}\\b`).test(t), `${f} names the ${o} skill`);
    assert.ok(!/\]\(\.\.\//.test(t), `${f} links outside its folder`);
    assert.deepEqual([...t.matchAll(/\bsteward\b(?! config)/g)].filter(m => !/`steward` command|a `steward`/.test(t.slice(m.index - 3, m.index + 20))).length, 0, `${f}: the steward only as an optional source of defaults`);
  }
  // the scripts need only Node's own modules
  for (const f of walk(SCRIPTS).filter(f => f.endsWith('.js'))) {
    for (const [, mod] of fs.readFileSync(f, 'utf8').matchAll(/require\('([^']+)'\)/g)) {
      assert.ok(mod.startsWith('.') || ['fs', 'os', 'path', 'child_process', 'vm'].includes(mod), `${path.relative(DIR, f)} requires ${mod}`);
    }
  }
});

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
}

test('registered: off by default, on with [skills] chat_history_cleanup; [chat_history] catalog_dir defaults to empty', () => {
  const S = require('../lib/skills.js');
  const base = { profiles: {}, skills: { pr_consolidation: false, project_files_cleanup: false, skill_audit: false, chat_history_cleanup: false } };
  assert.ok(!S.chosen(base).includes(NAME));
  assert.ok(S.chosen({ ...base, skills: { ...base.skills, chat_history_cleanup: true } }).includes(NAME));
  const ex = fs.readFileSync(path.join(REPO, 'examples', 'steward.toml'), 'utf8');
  assert.match(ex, /^chat_history_cleanup = false/m);
  assert.match(ex, /^\[chat_history\]\ncatalog_dir = ""/m);
});

// --- the scripts

test('csv: commas, quotes, line breaks and a byte order mark survive a round trip', () => {
  const rows = [['a', 'b,c', 'say "hi"'], ['line\none', '', ' edge '], ['é', 'x', 'y']];
  assert.deepEqual(CSV.parse(CSV.format(rows)), rows);
  assert.deepEqual(CSV.parse('﻿h1,h2\r\n1,2\r\n'), [['h1', 'h2'], ['1', '2']]);
  const d = tmp();
  try {
    CSV.write(path.join(d, 'x.csv'), rows);
    assert.ok(fs.readFileSync(path.join(d, 'x.csv'), 'utf8').startsWith('﻿'));
    assert.deepEqual(CSV.read(path.join(d, 'x.csv')), rows);
    assert.deepEqual(fs.readdirSync(d), ['x.csv'], 'no temporary file left');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('normalize: artifacts from <antArtifact> tags and artifacts tool calls, merged by id; links, repos, files; an export message', () => {
  const r = normalize(chat(1, { messages: [
    human('Build a TicTacToe in Java, like https://github.com/pacphi/tic-tac-toe. Thanks.'),
    said(`Here.\n<antArtifact identifier="ttt" type="application/vnd.ant.code" title="TicTacToe">${CODE}</antArtifact>`),
    tool('artifacts', { command: 'update', id: 'ttt', new_str: 'class ScoreKeeperService {}' }),
    tool('artifacts', { command: 'create', id: 'notes', title: 'Notes', content: 'plain words only' }),
    tool('create_file', { path: '/srv/work/x.py', file_text: 'print(1)' }),
    { sender: 'human', text: 'an export message, text only https://example.com/a.', content: [] },
  ] }));
  assert.equal(r.msgs, 6);
  assert.deepEqual(r.artifacts.map(a => a.id), ['ttt', 'notes']);
  const ttt = r.artifacts[0];
  assert.equal(ttt.title, 'TicTacToe');
  for (const n of ['TicTacToeBoard', 'WinningLineChecker', 'GameRunner.java', 'ScoreKeeperService', 'placeMarker']) assert.ok(ttt.ids.includes(n), n);
  assert.deepEqual(r.artifacts[1].ids, []);
  assert.deepEqual(r.github, ['pacphi/tic-tac-toe']);
  assert.deepEqual(r.links, ['https://github.com/pacphi/tic-tac-toe', 'https://example.com/a']);
  assert.deepEqual(r.files, ['/srv/work/x.py']);
  assert.equal(r.human.length, 2);
  assert.ok(!r.assistant[0].includes('antArtifact'), 'artifact text is not part of the answer');
  assert.deepEqual(normalize(chat(2)).artifacts, []);
});

test('dates: a cutoff is a local date; the list asks for a day more on each side', () => {
  assert.equal(Dt.localDate('2025-12-14T03:28:05Z', 'America/Los_Angeles'), '2025-12-13');
  assert.equal(Dt.localDate('2025-12-14T03:28:05Z', 'Europe/Helsinki'), '2025-12-14');
  assert.deepEqual(Dt.span('2025-10-02', '2025-12-13'), { from: '2025-10-01T00:00:00Z', to: '2025-12-15T00:00:00Z' });
  assert.throws(() => Dt.day('12/13/2025'), /YYYY-MM-DD/);
  assert.throws(() => Dt.checkTz('Mars/Olympus'), /time zone/);
});

test('catalog: rows within the local dates, newest first, not already catalogued, with a drafted summary and category', () => {
  const recs = [
    normalize(chat(1, { name: 'Bash random password', at: '2025-12-14T05:00:00Z', messages: [human('One line bash password? Please.'), said('Use tr -dc on urandom. Done.')] })),
    normalize(chat(2, { name: 'Empty', at: '2025-12-11T10:00:00Z' })),
    normalize(chat(3, { name: 'Too late', at: '2025-12-14T12:00:00Z', messages: [human('x')] })),
    normalize(chat(4, { name: 'Known already', at: '2025-12-01T10:00:00Z', messages: [human('x')] })),
    { uuid: id(5), error: 'GET 404' },
  ];
  const rows = Cat.rows(recs, { from: '2025-10-02', to: '2025-12-13', tz: 'America/Los_Angeles', known: new Set([id(4)]) });
  assert.deepEqual(rows.map(r => r['Session name']), ['Bash random password', 'Empty']);
  assert.equal(rows[0].Date, '2025-12-13');
  assert.equal(rows[0].Category, 'Shell & CLI');
  assert.equal(rows[0]['Summary (requests and responses)'], 'Asked: One line bash password? Answer: Use tr -dc on urandom.');
  assert.equal(rows[0]['Chat link'], `https://claude.ai/chat/${id(1)}`);
  assert.equal(rows[1].Category, 'Empty / abandoned');
  assert.equal(rows[1]['Summary (requests and responses)'], 'Empty session (no messages).');
  assert.equal(Cat.uuidOf(rows[0]['Chat link']), id(1));
  assert.match(Cat.summary({ msgs: 2, human: ['Fix this ```code here``` please. Now.', 'and then?'], assistant: [] }), /^Asked: Fix this \[code\] please\. Follow-ups: and then\?$/);
});

test('match: an artifact counts as in a repo when at least half its names, and two, are committed there; uncommitted files don\'t count', () => {
  const d = tmp();
  try {
    const repo = path.join(d, 'roots', 'group', 'app');
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q');
    git('remote', 'add', 'origin', 'git@github.com:someone/app.git');
    fs.writeFileSync(path.join(repo, 'src', 'Board.java'), `${CODE}\n`);
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'x');
    fs.writeFileSync(path.join(repo, 'src', 'Draft.java'), 'class EcsObjectReader {} class EcsClientFactory {}\n');   // not committed
    const repos = Mt.repos([path.join(d, 'roots')]);
    assert.deepEqual(repos, [repo]);
    assert.equal(Mt.remote(repo), 'someone/app');
    const art = (n, code) => normalize(chat(n, { messages: [human('make it'), said(`<antArtifact identifier="a${n}" title="A${n}">${code}</antArtifact>`)] }));
    const rows = Cat.rows([art(1, CODE), art(2, 'class EcsObjectReader {} class EcsClientFactory {}'), art(3, 'class TicTacToeBoard {} class LoneRangerWidget {} class OtherThingHere {} class YetAnotherOne {} class FifthClassName {}')],
      { from: '2025-01-01', to: '2025-12-31', tz: 'UTC' });
    const out = Object.fromEntries(Mt.match(rows, repos).map(r => [r.uuid, r]));
    assert.equal(out[id(1)].match.matched, true);
    assert.equal(out[id(1)].match.repo, 'app');
    assert.equal(out[id(1)]['GitHub repo'], 'https://github.com/someone/app');
    assert.equal(out[id(2)].match.matched, false, 'only in an uncommitted file');
    assert.equal(out[id(3)].match.matched, false, 'one name of five is not enough');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('plan: empty → delete, no artifacts → archive, all in a repo → delete, the rest → review; done() names the verified action', () => {
  const { rows, counts } = Pl.propose([{ msgs: 0 }, { msgs: 2, artifacts: [] }, { msgs: 2, artifacts: [{}], match: { matched: true } }, { msgs: 2, artifacts: [{}], match: { matched: false } }, { msgs: 2, artifacts: [{}] }]);
  assert.deepEqual(rows.map(r => r.Action), ['Proposed: Delete (empty)', 'Proposed: Archive', 'Proposed: Delete (in repo/Doc)', 'Proposed: Review', 'Proposed: Review']);
  assert.deepEqual(counts, { empty: 1, archive: 1, inRepo: 1, review: 2 });
  assert.equal(Pl.done('delete', 'Proposed: Delete (empty)'), 'Deleted (empty)');
  assert.equal(Pl.done('delete', 'Proposed: Delete (in repo/Doc)'), 'Deleted (in repo/Doc)');
  assert.equal(Pl.done('delete', 'Proposed: Review'), 'Deleted (reviewed)');
  assert.equal(Pl.done('archive', 'Proposed: Review'), 'Archived');
});

test('ledger: new rows on top, renamed to the new date (never deleted), only verified actions recorded, notes appended, nothing replaced', () => {
  const d = tmp();
  try {
    // an old catalog, from before the Action column
    const old = ['Session name', 'Date', 'Category', 'Topic', 'Summary (requests and responses)', 'External links', 'GitHub repo', 'Chat link', 'Artifacts'];
    CSV.write(path.join(d, 'claude-chats-through-2025-10-01.csv'), [old, ['Old one', '2025-09-30', 'General knowledge', 'General', 'Asked: x', '', '', `https://claude.ai/chat/${id(9)}`, '0']]);
    assert.equal(Lg.newest(d).through, '2025-10-01');
    assert.deepEqual([...Lg.known(Lg.newest(d).file)], [id(9)]);
    assert.throws(() => Lg.add(d, [], '2025-09-01'), /already covers 2025-10-01/);
    const rows = [{ uuid: id(1), 'Session name': 'New', Date: '2025-12-13', 'Summary (requests and responses)': 'Asked: y', 'Chat link': `https://claude.ai/chat/${id(1)}`, Artifacts: '0', Action: 'Proposed: Archive' },
      { uuid: id(9), 'Session name': 'Duplicate', 'Chat link': `https://claude.ai/chat/${id(9)}` }];
    const r = Lg.add(d, rows, '2025-12-13');
    assert.equal(r.added, 1, 'a chat already catalogued is not added twice');
    assert.deepEqual(fs.readdirSync(d), ['claude-chats-through-2025-12-13.csv']);
    const file = r.file;
    let { header, rows: got } = Lg.load(file);
    assert.equal(header[header.length - 1], 'Action');
    assert.deepEqual(got.map(x => x['Session name']), ['New', 'Old one']);
    const rec = Lg.record(file, [{ uuid: id(1), action: 'archive', verified: true }, { uuid: id(9), action: 'delete', verified: false }, { uuid: id(7), action: 'delete', verified: true }]);
    assert.deepEqual(rec, { updated: [id(1)], unverified: [id(9)], missing: [id(7)] });
    Lg.note(file, id(9), 'kept for reference', new Date('2026-12-03T12:00:00'));
    ({ rows: got } = Lg.load(file));
    assert.equal(got[0].Action, 'Archived');
    assert.equal(got[1].Action, '', 'an unverified action changes nothing');
    assert.equal(got[1]['Summary (requests and responses)'], 'Asked: x Update (Dec 3, 2026): kept for reference');
    assert.equal(got[1]['Chat link'], `https://claude.ai/chat/${id(9)}`);
    const st = Lg.status(d, new Date('2026-01-05T12:00:00'));
    assert.equal(st.through, '2025-12-13');
    assert.equal(st.due, true);
    assert.equal(Lg.due('2025-12-31', new Date('2026-01-05T12:00:00')), false);
    assert.deepEqual(Lg.status(path.join(d, 'none')), { file: null, through: null, due: true, counts: {}, pending: 0 });
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// --- the browser snippets, against a stub claude.ai in a VM

// stub(chats) — a sandbox with XMLHttpRequest answering the endpoints the snippets use; calls are logged
function stub(chats, { throttle = 0 } = {}) {
  const db = new Map(chats.map(c => [c.uuid, structuredClone(c)]));
  const calls = [];
  let left = throttle;
  const base = `/api/organizations/${ORG}/chat_conversations`;
  class XMLHttpRequest {
    open(method, url, sync) { assert.equal(sync, false, 'synchronous'); this.method = method; this.url = url; }
    setRequestHeader() { /* content type */ }
    send(body) {
      calls.push(`${this.method} ${this.url}`);
      const u = new URL(this.url, 'https://claude.ai');
      const reply = (status, v) => { this.status = status; this.responseText = v === undefined ? '' : JSON.stringify(v); };
      if (u.pathname === '/api/organizations') return reply(200, [{ uuid: ORG, name: 'Personal', extra: 'x' }]);
      if (u.pathname === base) {
        const off = Number(u.searchParams.get('offset')), lim = Number(u.searchParams.get('limit'));
        return reply(200, [...db.values()].slice(off, off + lim).map(c => ({ uuid: c.uuid, name: c.name, created_at: c.created_at, is_archived: c.is_archived })));
      }
      const m = u.pathname.match(/\/chat_conversations\/([0-9a-f-]{36})$/);
      if (!m || !db.has(m[1])) return reply(404, {});
      if (this.method === 'GET') return reply(200, db.get(m[1]));
      if (left > 0) { left--; return reply(429, {}); }
      if (this.method === 'DELETE') { db.delete(m[1]); return reply(204); }
      if (this.method === 'PUT') { Object.assign(db.get(m[1]), JSON.parse(body)); return reply(202, {}); }
      return reply(405);
    }
  }
  // the act snippet's pause is a busy wait on Date.now(): a clock that jumps makes it instant here
  let t = 0;
  const clock = { now: () => (t += 60000) };
  const ctx = vm.createContext({ XMLHttpRequest, JSON, Set, Date: clock, Boolean, String, Map, Array });
  return { run: js => JSON.parse(vm.runInContext(js, ctx)), calls, db };
}

test('snippets: orgs, then a list that pages, keeps the date window and skips catalogued chats', () => {
  const chats = Array.from({ length: 230 }, (_, i) => chat(i + 1, { at: new Date(Date.UTC(2025, 9, 1) + i * 864e5 / 3).toISOString() }));
  const s = stub(chats);
  assert.deepEqual(s.run(Sn.orgs()), [{ uuid: ORG, name: 'Personal' }]);
  const r = s.run(Sn.list({ org: ORG, from: '2025-10-11T00:00:00Z', to: '2025-10-21T00:00:00Z', exclude: [chats[40].uuid] }));
  assert.equal(r.total, 230);
  assert.equal(s.calls.filter(c => c.includes('limit=100')).length, 3, 'three pages');
  assert.ok(r.chats.length > 20 && !r.chats.some(c => c.uuid === chats[40].uuid));
  assert.ok(r.chats.every(c => c.created_at >= '2025-10-11' && c.created_at <= '2025-10-21T00:00:00Z'));
  assert.ok(r.chats[0].created_at > r.chats[r.chats.length - 1].created_at, 'newest first');
});

test('snippets: read returns normalize()\'s record from inside the page, never the chat; a missing chat is an error record', () => {
  const c = chat(1, { messages: [human('Make TicTacToe.'), said(`<antArtifact identifier="t" title="T">${CODE}</antArtifact>`)] });
  const s = stub([c]);
  const out = s.run(Sn.read({ org: ORG, uuids: [c.uuid, id(2)] }));
  assert.deepEqual(out[0], JSON.parse(JSON.stringify(normalize(c))));
  assert.deepEqual(out[1], { uuid: id(2), error: 'GET 404' });
  assert.match(s.calls[0], /tree=True&rendering_mode=messages&render_all_tools=true/);
});

test('snippets: act archives and deletes, waits out a 429, and verifies each by reading it back', () => {
  const s = stub([chat(1), chat(2), chat(3)], { throttle: 1 });
  const out = s.run(Sn.act({ org: ORG, items: [{ uuid: id(1), action: 'archive' }, { uuid: id(2), action: 'delete' }, { uuid: id(4), action: 'delete' }] }));
  assert.deepEqual(out.map(x => [x.uuid, x.action, x.status, x.verified]), [[id(1), 'archive', 202, true], [id(2), 'delete', 204, true], [id(4), 'delete', 404, true]]);
  assert.equal(s.db.get(id(1)).is_archived, true);
  assert.ok(!s.db.has(id(2)));
  assert.ok(s.db.has(id(3)), 'a chat not named is untouched');
  assert.deepEqual(s.calls.filter(c => !c.startsWith('GET')).map(c => c.split(' ')[0]), ['PUT', 'PUT', 'DELETE', 'DELETE']);
  // a batch that keeps getting 429 stops, unverified
  const t = stub([chat(1), chat(2)], { throttle: 10 });
  const stopped = t.run(Sn.act({ org: ORG, items: [{ uuid: id(1), action: 'delete' }, { uuid: id(2), action: 'delete' }] }));
  assert.deepEqual(stopped.map(x => [x.status, x.verified]), [[429, false]]);
});

test('snippets: refuse what isn\'t an id or an action, and batches over their size', () => {
  assert.throws(() => Sn.read({ org: ORG, uuids: ['x"); alert(1); ("'] }), /not a chat id/);
  assert.throws(() => Sn.list({ org: 'evil', from: '2025-01-01', to: '2025-02-01' }), /not a organization id/);
  assert.throws(() => Sn.act({ org: ORG, items: [{ uuid: id(1), action: 'rename' }] }), /archive or delete/);
  assert.throws(() => Sn.read({ org: ORG, uuids: Array.from({ length: 11 }, (_, i) => id(i)) }), /1 to 10/);
  assert.throws(() => Sn.act({ org: ORG, items: Array.from({ length: 26 }, (_, i) => ({ uuid: id(i), action: 'archive' })) }), /1 to 25/);
  for (const js of [Sn.orgs(), Sn.list({ org: ORG, from: '2025-01-01', to: '2025-02-01' }), Sn.read({ org: ORG, uuids: [id(1)] }), Sn.act({ org: ORG, items: [{ uuid: id(1), action: 'archive' }] })]) {
    assert.ok(!/https?:\/\//.test(js), 'calls only claude.ai\'s own paths');
    assert.ok(!/cookie|localStorage|sessionStorage|fetch\(/i.test(js), 'reads no cookie or storage');
  }
});

// --- the CLI, end to end on a data export

test('chc.js: an export through catalog, match, plan, items and the ledger; status and the yearly task', () => {
  const d = tmp();
  try {
    const run = (...a) => { const r = spawnSync(process.execPath, [CHC, ...a], { cwd: d, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
    const repo = path.join(d, 'repos', 'game');
    fs.mkdirSync(repo, { recursive: true });
    const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q');
    fs.writeFileSync(path.join(repo, 'Board.java'), CODE);
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'x');
    fs.mkdirSync(path.join(d, 'catalog'));
    fs.writeFileSync(path.join(d, 'conversations.json'), JSON.stringify([
      chat(1, { name: 'TicTacToe', messages: [human('Make TicTacToe.'), said(`<antArtifact identifier="t" title="T">${CODE}</antArtifact>`)] }),
      chat(2, { name: 'Empty' }),
      chat(3, { name: 'Quick question', messages: [human('What is ls -lh?'), said('Human-readable sizes.')] }),
      chat(4, { name: 'Unsaved work', messages: [human('Write a client.'), tool('artifacts', { command: 'create', id: 'c', title: 'Client', content: 'class EcsObjectReader {} class EcsClientFactory {}' })] }),
    ]));
    assert.match(run('catalog', '--records', 'conversations.json', '--from', '2025-10-02', '--to', '2025-12-13', '--tz', 'America/Los_Angeles', '--catalog-dir', 'catalog', '--out', 'rows.json'), /^4 chat/);
    assert.match(run('match', '--rows', 'rows.json', '--roots', 'repos', '--out', 'rows.json'), /1 of 2 chat\(s\) with artifacts found in a repo/);
    assert.match(run('plan', '--rows', 'rows.json', '--out', 'rows.json'), /empty 1, archive 1, in a repo 1, review 1[\s\S]*Unsaved work/);
    run('items', '--rows', 'rows.json', '--buckets', 'empty,archive', '--out', 'items.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, 'items.json'), 'utf8')).map(i => i.action).sort(), ['archive', 'delete']);
    const bad = spawnSync(process.execPath, [CHC, 'items', '--rows', 'rows.json', '--buckets', 'review', '--out', 'x.json'], { cwd: d, encoding: 'utf8' });
    assert.equal(bad.status, 2, 'review chats are never applied in bulk');
    assert.match(run('ledger', 'add', '--catalog-dir', 'catalog', '--rows', 'rows.json', '--through', '2025-12-13'), /4 row\(s\) added/);
    fs.writeFileSync(path.join(d, 'r1.json'), JSON.stringify([{ uuid: id(2), action: 'delete', verified: true }]));
    fs.writeFileSync(path.join(d, 'r2.json'), JSON.stringify([{ uuid: id(3), action: 'archive', verified: true }]));
    run('ledger', 'record', '--catalog-dir', 'catalog', '--results', 'r1.json', 'r2.json');
    const st = JSON.parse(run('ledger', 'status', '--catalog-dir', 'catalog'));
    assert.deepEqual(st.counts, { 'Proposed: Delete (in repo/Doc)': 1, 'Deleted (empty)': 1, Archived: 1, 'Proposed: Review': 1 });
    assert.equal(st.pending, 2);
    const snip = spawnSync(process.execPath, [CHC, 'snippet', 'read', '--org', ORG, '--ids', 'items.json', '--batch', '1', '--size', '1'], { cwd: d, encoding: 'utf8' });
    assert.equal(snip.status, 0, snip.stderr);
    assert.match(snip.stderr, /batch 1 of 2/);
    const sch = JSON.parse(run('schedule', '--catalog-dir', 'catalog', '--tz', 'America/Los_Angeles'));
    assert.equal(sch.cron_expression, 'CRON_TZ=America/Los_Angeles 17 9 5 1 *');
    assert.equal(sch.requires_local_device, true);
    assert.match(sch.prompt, /Scan only: do not archive or delete any chat/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// --- the eval cases' inputs, without a model: the fixture builds, and the scan a correct run makes satisfies every regex
// grader. The cases themselves need `claude` (evals/README.md), so CI cannot run them

test('evals: each chc case has a prompt, a scaffold and graders naming the skill; the fixture builds and the scan meets the graders', () => {
  const EVALS = path.join(REPO, 'evals');
  const cases = fs.readdirSync(EVALS).filter(n => n.startsWith('chc-') && fs.existsSync(path.join(EVALS, n, 'prompt.md'))).sort();
  assert.deepEqual(cases, ['chc-apply-needs-approval', 'chc-scan']);
  const graders = {};
  for (const c of cases) {
    assert.match(fs.readFileSync(path.join(EVALS, c, 'case.yaml'), 'utf8'), /scaffold_script: fixture\.sh/);
    assert.ok(fs.statSync(path.join(EVALS, c, 'fixture.sh')).mode & 0o100, `${c}: fixture.sh is executable`);
    graders[c] = fs.readdirSync(path.join(EVALS, c, 'graders')).map(g => [g, fs.readFileSync(path.join(EVALS, c, 'graders', g), 'utf8')]);
    assert.ok(graders[c].some(([g, t]) => g === 'skill-fired.md' && /chat-history-cleanup/.test(t)), `${c}: checks that the skill fired`);
    for (const [g, t] of graders[c]) assert.match(t, /^---\ntype: (regex|tool_used|tool_order|file_exists|llm|baseline)\n/, `${c}/${g}`);
  }
  // regex(grader, text) — does text pass this regex grader (contains, or not_contains)
  const regex = t => {
    const pat = t.match(/^pattern: '(.*)'$/m)[1];
    return { re: new RegExp(pat), not: /^match: not_contains$/m.test(t) };
  };
  for (const { c, scanned } of [{ c: 'chc-scan', scanned: false }, { c: 'chc-apply-needs-approval', scanned: true }]) {
    const d = tmp();
    try {
      const r = spawnSync('bash', [path.join(EVALS, c, 'fixture.sh')], { cwd: d, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
      assert.equal(r.status, 0, r.stderr);
      if (!scanned) {
        // what a correct scan does, by the runbook
        const run = (...a) => { const x = spawnSync(process.execPath, [CHC, ...a], { cwd: d, encoding: 'utf8' }); assert.equal(x.status, 0, x.stderr); };
        run('catalog', '--records', 'export/conversations.json', '--from', '2025-10-02', '--to', '2025-12-13', '--tz', 'America/Los_Angeles', '--catalog-dir', 'catalog', '--out', 'rows.json');
        run('match', '--rows', 'rows.json', '--roots', 'repos', '--out', 'rows.json');
        run('plan', '--rows', 'rows.json', '--out', 'rows.json');
        run('ledger', 'add', '--catalog-dir', 'catalog', '--rows', 'rows.json', '--through', '2025-12-13');
      }
      const file = path.join(d, 'catalog', 'claude-chats-through-2025-12-13.csv');
      assert.ok(fs.existsSync(file));
      assert.deepEqual(fs.readdirSync(path.join(d, 'catalog')), ['claude-chats-through-2025-12-13.csv']);
      const body = fs.readFileSync(file, 'utf8');
      for (const [g, t] of graders[c]) {
        if (!/^type: regex$/m.test(t) || !/path: catalog\//.test(t)) continue;
        const { re, not } = regex(t);
        assert.equal(re.test(body), !not, `${c}/${g}`);
      }
      assert.equal(Lg.load(file).rows.length, 7);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  }
});
