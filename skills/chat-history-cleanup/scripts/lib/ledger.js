// ledger.js: the catalog, one CSV the user owns, named for the last date it covers:
// claude-chats-through-YYYY-MM-DD.csv. It is the record of every decision: rows are added, an Action is set only for
// an action that was verified, and notes are appended under a dated "Update" heading. Nothing in a row is ever
// replaced, the chat link least of all. When a run covers a later date, the file is renamed to that date.
const fs = require('fs');
const path = require('path');
const CSV = require('./csv.js');
const { COLUMNS, uuidOf } = require('./catalog.js');
const { done } = require('./plan.js');

const PREFIX = 'claude-chats-through-';
const FILE_RE = /^claude-chats-through-(\d{4}-\d{2}-\d{2})\.csv$/;
const fileFor = (dir, through) => path.join(dir, `${PREFIX}${through}.csv`);

// newest(dir) — the catalog in dir with the latest through-date: {file, through}, or null
function newest(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return null; }
  const hits = names.map(n => [n, n.match(FILE_RE)]).filter(x => x[1]).sort((a, b) => (a[1][1] < b[1][1] ? 1 : -1));
  return hits.length ? { file: path.join(dir, hits[0][0]), through: hits[0][1][1], others: hits.slice(1).map(h => h[0]) } : null;
}

// load(file) — {header, rows}: rows as objects by column. A catalog from before the Action column gets it, empty
function load(file) {
  const [header, ...body] = CSV.read(file);
  if (!header || !header.includes('Chat link')) throw new Error(`${file}: not a chat catalog (no "Chat link" column)`);
  const cols = header.includes('Action') ? header : [...header, 'Action'];
  return { header: cols, rows: body.filter(r => r.some(c => c !== '')).map(r => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? '']))) };
}
const save = (file, { header, rows }) => CSV.write(file, [header, ...rows.map(r => header.map(c => r[c] ?? ''))]);

const known = file => new Set(load(file).rows.map(r => uuidOf(r['Chat link'])).filter(Boolean));

// add(dir, rows, through) — the new rows on top (newest first, as given), the file renamed to the new through-date.
// The old file is renamed, never deleted (some connected folders refuse deletes), then written
function add(dir, rows, through) {
  const cur = newest(dir);
  if (cur && through < cur.through) throw new Error(`the catalog already covers ${cur.through}; ${through} is earlier`);
  const target = fileFor(dir, through);
  const data = cur ? load(cur.file) : { header: COLUMNS, rows: [] };
  const have = new Set(data.rows.map(r => uuidOf(r['Chat link'])));
  const fresh = rows.filter(r => !have.has(r.uuid)).map(r => Object.fromEntries(data.header.map(c => [c, r[c] ?? ''])));
  if (cur && cur.file !== target) fs.renameSync(cur.file, target);
  save(target, { header: data.header, rows: [...fresh, ...data.rows] });
  return { file: target, added: fresh.length, renamedFrom: cur && cur.file !== target ? cur.file : null };
}

const find = (data, uuid) => data.rows.find(r => uuidOf(r['Chat link']) === uuid);
const stampText = (d = new Date()) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

// record(file, results) — each verified result's Action (plan.js done()); unverified ones are left as they were
function record(file, results) {
  const data = load(file);
  const out = { updated: [], unverified: [], missing: [] };
  for (const x of results) {
    const r = find(data, x.uuid);
    if (!r) { out.missing.push(x.uuid); continue; }
    if (!x.verified) { out.unverified.push(x.uuid); continue; }
    r.Action = done(x.action, r.Action);
    out.updated.push(x.uuid);
  }
  save(file, data);
  return out;
}

// note(file, uuid, text, when) — " Update (Mon D, YYYY): text" appended to the row's summary
function note(file, uuid, text, when = new Date()) {
  const data = load(file);
  const r = find(data, uuid);
  if (!r) throw new Error(`no row for chat ${uuid} in ${file}`);
  const col = 'Summary (requests and responses)';
  r[col] = `${r[col]}${r[col] ? ' ' : ''}Update (${stampText(when)}): ${String(text).trim()}`;
  save(file, data);
}

// due(through, now) — the yearly review is due once the catalog stops short of the last day of last year
const due = (through, now = new Date()) => !through || through < `${now.getFullYear() - 1}-12-31`;

function status(dir, now = new Date()) {
  const cur = newest(dir);
  if (!cur) return { file: null, through: null, due: true, counts: {}, pending: 0 };
  const { rows } = load(cur.file);
  const counts = {};
  for (const r of rows) counts[r.Action || '(none)'] = (counts[r.Action || '(none)'] || 0) + 1;
  return { file: cur.file, through: cur.through, due: due(cur.through, now), rows: rows.length, counts,
    pending: rows.filter(r => /^Proposed:/.test(r.Action)).length, others: cur.others };
}

module.exports = { PREFIX, FILE_RE, fileFor, newest, load, save, known, add, record, note, due, status, stampText };
