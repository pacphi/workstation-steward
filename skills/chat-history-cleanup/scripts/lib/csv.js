// csv.js: read and write the catalog, a CSV file (RFC 4180) with a UTF-8 byte order mark so spreadsheet apps open it
// as UTF-8. No dependencies.
const fs = require('fs');

// parse(text) — rows of fields. Quoted fields may hold commas, quotes ("") and line breaks
function parse(text) {
  const s = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', i = 0, quoted = false;
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"' && field === '') { quoted = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r' && s[i + 1] === '\n') i++;
    if (c === '\n' || c === '\r') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// cell(v) — one field, quoted when it holds a comma, a quote, a line break or edge spaces
const cell = v => {
  const t = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]|^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const format = rows => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

const read = file => parse(fs.readFileSync(file, 'utf8'));
// write(file, rows) — through a temporary file and a rename, so a failed write never leaves half a catalog
function write(file, rows) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, '﻿' + format(rows));
  fs.renameSync(tmp, file);
}

module.exports = { parse, format, read, write };
