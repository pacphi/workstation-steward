#!/usr/bin/env node
// The skill library audit (D106): every SKILL.md Claude can load on this machine, written into a page you can
// publish as a claude.ai artifact (skills/skill-audit/page.html). The skill-audit skill runs it; it is off until
// [skills] skill_audit = true. Read-only: it reads Claude's own skill and plugin files (SKILL.md, plugin.json,
// settings.json, installed_plugins.json, the synced plugins' .meta.json) and writes only the page you name with --out.
// A refresh carries the hand-made judgements forward (verdicts, overlaps, link types, departments, recommendations);
// new skills get a keyword first pass marked "not yet reviewed", and usage it can't read stays "No data", never zero.
// What it reads, by where Claude keeps it (each is skipped quietly when it isn't on this machine):
//   1. the Claude desktop app's built-in skills   5. the desktop app's plugins
//   2. your account's skills, synced from claude.ai  6. Claude Code plugins you installed (installed version only)
//   3. your own skills (<claude_dir>/skills)          7. project skills in each checkout under [projects] roots
//   4. your account's plugins, synced from claude.ai
// Your own labels (which skills came from which vendor, your own marketplaces, plugin names, first-pass departments)
// come from the optional instance file skills/skill-audit.toml; without it every default holds.
// Usage: skill-audit.js [--page <current.html>] --out <new.html> [--trigger <id>] [--url <artifact url>] [--json]
//          --page   the page as published now (its data is carried forward); left out, a first audit from the blank page
//          --trigger, --url  the scheduled task "Refresh now" fires and the page's own link, kept in the page's data
//        skill-audit.js schedule [--url <artifact url>] [--folder <path>] [--tz <zone>] [--manual] [--json]
//          the scheduled task to set up: weekly on Mondays at 02:00 in your time zone, or --manual (Refresh now only)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TEMPLATE = path.join(__dirname, '..', 'skills', 'skill-audit', 'page.html');
const CONFIG_FILE = path.join('skills', 'skill-audit.toml');   // in the instance
const DATA_RX = /(<script type="application\/json" id="data">)([\s\S]*?)(<\/script>)/;
const PRUNE = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'archive', 'tmp']);
const PROJECT_DEPTH = 6;
// Other AI tools that load Agent Skills (a folder with a SKILL.md), and where each keeps them. The sources for every
// path are in docs/skill-audit.md. user: folders under home (codex_home is [paths] codex_home); deep: skills may sit in
// category folders (Hermes) or nested folders (Grok Build, from Cursor), so the scan looks a few levels down. Each is skipped quietly
// when it isn't on this machine.
const HOSTS = [
  { id: 'codex', label: 'Codex', vendor: 'OpenAI', user: ['{codex_home}/skills'], readers: ['Codex', 'Grok Build'], system: ['{codex_home}/skills/.system', '/etc/codex/skills'] },
  { id: 'gemini', label: 'Gemini CLI', vendor: 'Google', user: ['~/.gemini/skills'], extensions: '~/.gemini/extensions' },
  { id: 'copilot', label: 'GitHub Copilot', vendor: 'GitHub', user: ['~/.copilot/skills'] },
  // Grok Build is the Grok Build TUI and, since 2026-11-30, the desktop app that was Cursor: both sets of folders
  { id: 'grok', label: 'Grok Build', vendor: 'xAI', user: ['~/.grok/skills', '~/.cursor/skills'], deep: true },
  { id: 'hermes', label: 'Hermes Agent', vendor: 'Nous Research', user: ['~/.hermes/skills'], deep: true },
];
const CLAUDE = 'Claude';
// The shared user folder of the Agent Skills convention, and the tools that read it (Hermes only when its config lists it)
const SHARED_USER = '~/.agents/skills';
const SHARED_READERS = ['Codex', 'Gemini CLI', 'Grok Build'];
// Claude's own folders that other tools also read, for compatibility
const CLAUDE_READERS = [CLAUDE, 'GitHub Copilot', 'Grok Build'];
// A checkout's skill folders: [folder, id tag, the tools that load it, scan nested folders]
/** @type {[string, string, string[], boolean][]} */
const PROJECT_DIRS = [
  ['.claude/skills', '', CLAUDE_READERS, false],
  ['.agents/skills', 'agents', ['Codex', 'Gemini CLI', 'GitHub Copilot', 'Grok Build', 'Hermes Agent'], false],
  ['.codex/skills', 'codex', ['Codex', 'Grok Build'], false],
  ['.gemini/skills', 'gemini', ['Gemini CLI'], false],
  ['.github/skills', 'github', ['GitHub Copilot'], false],
  ['.cursor/skills', 'cursor', ['Grok Build'], true],
  ['.grok/skills', 'grok', ['Grok Build'], false],
  ['.hermes/skills', 'hermes', ['Hermes Agent'], true],
];
const ANTHROPIC_MARKETPLACES = ['claude-plugins-official', 'anthropic-agent-skills', 'claude-code-plugins', 'anthropics'];
const CONNECTOR_WORDS = ['Gmail', 'Outlook', 'Google Calendar', 'Google Drive', 'Google Docs', 'Google Sheets',
  'Slack', 'Notion', 'HubSpot', 'Salesforce', 'QuickBooks', 'Xero', 'Stripe', 'Square', 'PayPal',
  'Shopify', 'Canva', 'Figma', 'Jira', 'Linear', 'Asana', 'Zoom', 'Granola', 'Fireflies', 'Gong',
  'DocuSign', 'Gusto', 'Ramp', 'Expensify', 'Chrome', 'YouTube', 'Wispr'];
const INPUT_WORDS = { 'Uploaded files (CSV/XLSX/PDF)': /\b(upload|csv|xlsx|pdf)\b/, 'Transcripts / notes': /transcript|meeting notes/,
  Email: /\bemail|inbox\b/, 'CRM records': /\bcrm\b|hubspot|salesforce/, Calendar: /calendar/,
  'Ledger / payments': /quickbooks|xero|ledger|stripe/, 'Web / URLs': /\burl\b|website|web page|browse/,
  'Code / repo': /\brepo\b|codebase|git\b/ };
const OUTPUT_WORDS = { XLSX: /\.xlsx|spreadsheet/, DOCX: /\.docx|word doc/, PDF: /\bpdf\b/, 'PPTX / deck': /pptx|slide|deck/,
  'HTML artifact': /artifact|html/, Markdown: /markdown|\.md\b/, 'Code / files': /script|code/, 'Calendar events': /schedul|calendar event/,
  'CRM writes': /update the crm|log to (the )?crm|crm write/ };
// Names too common to count as a link on their own: they need ns: or a slash
const GENERIC = new Set(['docs', 'pdf', 'docx', 'xlsx', 'pptx', 'setup', 'start', 'update', 'learn', 'paint', 'forecast', 'debug',
  'standup', 'morning', 'documentation', 'architecture', 'brainstorm', 'restock', 'reactivate']);
// Display names of Anthropic's own plugins; skills/skill-audit.toml [plugin_names] adds to these or replaces them
const PLUGIN_NAMES = { engineering: 'Engineering', 'product-management': 'Product Management', productivity: 'Productivity',
  'cowork-plugin-management': 'Cowork Plugin Management', sales: 'Sales', finance: 'Finance', design: 'Design', 'small-business': 'Small Business' };

// labels(raw) — the optional skills/skill-audit.toml, checked, over the defaults. Unknown keys are errors, so a typo
// never silently drops a grouping.
//   shared_projects = 3                       a project skill in this many checkouts or more is "Third party"
//   own_marketplaces = ["my-marketplace"]     Claude Code marketplaces you publish: their plugins are "By you"
//   [vendors] "Acme Training" = ["acme-os"]   skills or plugins (by name) whose source is that vendor
//   [plugin_names] acme-os = "Acme OS"         the name the "By plugin" view shows for a plugin folder
//   [departments] acme-os = ["Productivity", "Acme upkeep"]   first-pass department and use case for new skills
//   tools = ["codex", "gemini"]               the other AI tools to read besides Claude (default: all of HOSTS; [] = Claude only)
/** @param {Record<string, any>} [raw] */
function labels(raw = {}) {
  const errors = [];
  const known = ['shared_projects', 'own_marketplaces', 'vendors', 'plugin_names', 'departments', 'tools'];
  for (const k of Object.keys(raw)) if (!known.includes(k)) errors.push(`unknown key ${k}`);
  const strList = (v, what) => Array.isArray(v) && v.every(x => typeof x === 'string') ? v : (errors.push(`${what}: expected a list of names`), []);
  const table = (v, what) => (v && typeof v === 'object' && !Array.isArray(v) ? v : (errors.push(`${what}: expected a table`), {}));
  const out = { sharedProjects: 3, own: new Set(), vendors: [], pluginNames: { ...PLUGIN_NAMES }, departments: {}, hosts: HOSTS, errors };
  if ('tools' in raw) {
    const ids = strList(raw.tools, 'tools');
    for (const id of ids) if (!HOSTS.some(h => h.id === id)) errors.push(`tools: unknown tool "${id}" (one of ${HOSTS.map(h => h.id).join(', ')})`);
    out.hosts = HOSTS.filter(h => ids.includes(h.id));
  }
  if ('shared_projects' in raw) {
    if (Number.isInteger(raw.shared_projects) && raw.shared_projects >= 1) out.sharedProjects = raw.shared_projects;
    else errors.push('shared_projects: expected a whole number of 1 or more');
  }
  if ('own_marketplaces' in raw) out.own = new Set(strList(raw.own_marketplaces, 'own_marketplaces'));
  if ('vendors' in raw) for (const [name, list] of Object.entries(table(raw.vendors, 'vendors'))) out.vendors.push([name, new Set(strList(list, `vendors.${name}`))]);
  if ('plugin_names' in raw) for (const [k, v] of Object.entries(table(raw.plugin_names, 'plugin_names'))) {
    if (typeof v === 'string') out.pluginNames[k] = v; else errors.push(`plugin_names.${k}: expected a name`);
  }
  if ('departments' in raw) for (const [k, v] of Object.entries(table(raw.departments, 'departments'))) {
    if (Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'string')) out.departments[k] = v;
    else errors.push(`departments.${k}: expected ["Department", "Use case"]`);
  }
  return out;
}

// ---- reading ----
const read = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const readJson = p => { const t = read(p); if (t === null) return null; try { return JSON.parse(t); } catch { return null; } };
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const lexical = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// ls(dir) — the names in dir, sorted, without dot entries (as a shell glob * sees them)
const ls = dir => { try { return fs.readdirSync(dir).filter(n => !n.startsWith('.')).sort(lexical); } catch { return []; } };
// glob(base, ...parts) — the paths under base matching parts, where a part is a name, '*' or a prefix ending in '*'
function glob(base, ...parts) {
  let paths = [base];
  for (const part of parts) {
    const next = [];
    for (const p of paths) {
      if (!part.includes('*')) { if (fs.existsSync(path.join(p, part))) next.push(path.join(p, part)); continue; }
      const pre = part.slice(0, part.indexOf('*')), post = part.slice(part.indexOf('*') + 1);
      for (const n of ls(p)) if (n.startsWith(pre) && n.endsWith(post) && n.length >= pre.length + post.length) next.push(path.join(p, n));
    }
    paths = next;
  }
  return paths;
}
// titleCase(s) — Python's str.title(): a letter after a non-letter is upper case, every other letter lower ("n8n" → "N8N")
const titleCase = s => s.toLowerCase().replace(/(^|[^a-z])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
const sha1 = t => crypto.createHash('sha1').update(t, 'utf8').digest('hex');
const chars = s => Array.from(s);

// front(text) — name and description from the frontmatter, folded onto one line, outer quotes dropped
function front(text) {
  const m = text.match(/^---\s*\n([\s\S]*?)\n---/);
  const fm = m ? m[1] : '';
  const out = {};
  for (const key of ['name', 'description']) {
    const mm = fm.match(new RegExp(`^${key}:\\s*([\\s\\S]*?)(?=^\\w[\\w-]*:|(?![\\s\\S]))`, 'm'));
    if (mm) {
      let v = mm[1].split(/\s+/).filter(Boolean).join(' ').trim();
      if (v.length > 1 && v[0] === v[v.length - 1] && `'"`.includes(v[0])) v = v.slice(1, -1);
      out[key] = v;
    }
  }
  return out;
}
function firstSentence(desc) {
  const m = desc.match(/^(.+?[.!?])(\s|$)/);
  const s = (m ? m[1] : desc).trim();
  const c = chars(s);
  return c.length <= 190 ? s : `${c.slice(0, 189).join('')}…`;
}
function triggers(desc) {
  const q = [...desc.matchAll(/["“]([^"”]{3,80})["”]/g)].map(m => m[1].trim().toLowerCase());
  if (q.length) return [...new Set(q)].slice(0, 8);
  const m = desc.match(/use (?:this skill )?(?:when|whenever) (.{10,160}?)[.;]/i);
  return m ? [`context: ${m[1]}`] : [];
}
function scanWords(text) {
  const low = text.toLowerCase();
  return [CONNECTOR_WORDS.filter(c => low.includes(c.toLowerCase())),
    Object.keys(INPUT_WORDS).filter(k => INPUT_WORDS[k].test(low)),
    Object.keys(OUTPUT_WORDS).filter(k => OUTPUT_WORDS[k].test(low))];
}
// skillFiles(folder) — SKILL.md one level under folder (following links), and the links that lead nowhere
function skillFiles(folder) {
  const out = [], broken = [];
  if (!isDir(folder)) return { out, broken };
  for (const e of fs.readdirSync(folder).sort(lexical)) {
    const d = path.join(folder, e);
    let link = false;
    try { link = fs.lstatSync(d).isSymbolicLink(); } catch { /* gone */ }
    if (link && !fs.existsSync(d)) { broken.push(d); continue; }
    if (isFile(path.join(d, 'SKILL.md'))) out.push(path.join(d, 'SKILL.md'));
  }
  return { out, broken };
}
// skillFilesDeep(folder, depth) — every SKILL.md under folder, at most depth folders down; a folder with a SKILL.md
// is one skill, so the scan doesn't look inside it
function skillFilesDeep(folder, depth = 3) {
  const out = [];
  const walk = (dir, d) => {
    let names = [];
    try { names = fs.readdirSync(dir).sort(lexical); } catch { return; }
    for (const n of names) {
      if (n.startsWith('.') && d > 0) continue;
      const sub = path.join(dir, n);
      if (!isDir(sub) || n === 'node_modules') continue;
      if (isFile(path.join(sub, 'SKILL.md'))) out.push(path.join(sub, 'SKILL.md'));
      else if (d + 1 < depth) walk(sub, d + 1);
    }
  };
  if (isDir(folder)) walk(folder, 0);
  return out;
}
function pluginLabel(dir, fallback) {
  for (const rel of ['.claude-plugin/plugin.json', 'plugin.json']) {
    const j = readJson(path.join(dir, rel));
    if (j && typeof j === 'object' && j.name) return j.name;
  }
  return fallback;
}
// installedPlugins(claudeDir) — [{name, mkt, path, scope, project}] from installed_plugins.json (v1 or v2), or null
function installedPlugins(claudeDir) {
  const j = readJson(path.join(claudeDir, 'plugins', 'installed_plugins.json'));
  if (!j || typeof j !== 'object') return null;
  const plugs = j.plugins && typeof j.plugins === 'object' ? j.plugins : j;
  const rows = [];
  for (const [key, val] of Object.entries(plugs)) {
    if (!key.includes('@')) continue;
    const at = key.indexOf('@');
    for (const v of Array.isArray(val) ? val : [val]) {
      if (v && typeof v === 'object' && v.installPath) rows.push({ name: key.slice(0, at), mkt: key.slice(at + 1), path: v.installPath, scope: v.scope || 'user', project: v.projectPath || '' });
    }
  }
  return rows;
}
// countFiles(dir) — files under dir, not following links into folders (os.walk's count)
function countFiles(dir) {
  let n = 0;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    if (e.isDirectory()) n += countFiles(path.join(dir, e.name));
    else if (e.isSymbolicLink()) { if (!isDir(path.join(dir, e.name))) n++; }
    else n++;
  }
  return n;
}
// projectSkillRoots(roots, exclude, tick) — [project, skills dir, PROJECT_DIRS row] for each skill folder of each live
// checkout (a .git folder, not a worktree's .git file), at most PROJECT_DEPTH folders down; backups, vendored and hidden
// folders are skipped
/** @param {string[]} roots @param {string[]} [exclude] @param {(dir: string) => void} [tick] */
function projectSkillRoots(roots, exclude = [], tick = () => {}) {
  const out = [];
  const skip = new Set(exclude.map(p => path.resolve(p)));
  const walk = (dir, depth) => {
    tick(dir);
    if (isDir(path.join(dir, '.git'))) for (const row of PROJECT_DIRS) if (isDir(path.join(dir, row[0]))) out.push([dir, path.join(dir, row[0]), row]);
    if (depth >= PROJECT_DEPTH) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => lexical(a.name, b.name))) {
      if (!e.isDirectory() || PRUNE.has(e.name) || e.name.startsWith('.') || e.name.toLowerCase().includes('backup')) continue;
      const d = path.join(dir, e.name);
      if (!skip.has(d)) walk(d, depth + 1);
    }
  };
  for (const r of roots) if (isDir(r)) walk(path.resolve(r), 0);
  return out;
}

// discover(where, L, tick) — every skill Claude can load here: { found, gaps, sources }
//   where: { home, claudeDir, codexHome, cowork, roots, exclude, system }  (system: the folder /etc paths sit under; tests)
function discover(where, L, tick = () => {}) {
  const { home, claudeDir, cowork, roots = [], exclude = [], system = '/' } = where;
  const codexHome = where.codexHome || path.join(home, '.codex');
  const short = p => (p === home || p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);
  const long = p => (p.startsWith('~/') ? path.join(home, p.slice(2)) : p);
  const place = p => (p.startsWith('{codex_home}') ? codexHome + p.slice(12) : p.startsWith('/') ? path.join(system, p) : long(p));
  const claudeShort = short(claudeDir);
  const found = new Map(), gaps = [], sources = [], pluginKind = {};
  const add = (sid, kw) => {
    if (found.has(sid)) { const s = found.get(sid); (s.alsoIn = s.alsoIn || []).push(kw.location); return; }
    found.set(sid, { id: sid, ...kw, enabled: kw.enabled ?? true });
  };
  const nameOf = p => path.basename(path.dirname(p));

  // 1. The desktop app's built-in skills
  const cw = glob(cowork, 'skills-plugin', '*', '*', 'skills');
  if (cw.length) sources.push('Claude desktop app (Cowork) built-in skills');
  for (const root of cw) for (const p of skillFiles(root).out) add(nameOf(p), { name: nameOf(p), ns: '', area: 'public', location: short(p), kind: 'cowork-builtin' });
  // 2. Your account's standalone skills, synced from claude.ai
  const synced = glob(claudeDir, 'skills', 'synced', '*');
  if (synced.length) sources.push("your account's standalone skills (synced to this machine)");
  for (const root of synced) for (const p of skillFiles(root).out) add(nameOf(p), { name: nameOf(p), ns: '', area: 'plugins', location: short(p), kind: 'account-skill' });
  // 3. Your own skills
  const own = skillFiles(path.join(claudeDir, 'skills'));
  sources.push(`your skills in ${claudeShort}/skills`);
  for (const b of own.broken) gaps.push(`Broken link, nothing to read: ${short(b)}.`);
  for (const p of own.out.filter(p => nameOf(p) !== 'synced')) add(nameOf(p), { name: nameOf(p), ns: '', area: 'user', location: short(p), kind: 'user-skill', tools: CLAUDE_READERS });
  // 4. Your account's plugins, synced from claude.ai
  const psynced = glob(claudeDir, 'plugins', 'synced', '*');
  if (psynced.length) sources.push("your account's plugins (synced to this machine)");
  for (const root of psynced) {
    for (const plug of ls(root).map(n => path.join(root, n)).filter(isDir)) {
      const ns = path.basename(plug).replace(/~.*$/, '');
      const meta = readJson(`${plug}.meta.json`);
      pluginKind[ns] = meta && typeof meta === 'object' ? meta.marketplace_kind || '' : '';
      for (const p of glob(plug, 'skills', '*', 'SKILL.md')) add(`${ns}:${nameOf(p)}`, { name: nameOf(p), ns, area: 'plugins', location: short(p), kind: 'account-plugin' });
      for (const p of glob(plug, 'commands', '*.md')) { const n = path.basename(p, '.md'); add(`${ns}:${n}`, { name: n, ns, area: 'plugins', location: short(p), kind: 'account-plugin' }); }
    }
  }
  // 5. The desktop app's plugins
  const cwp = glob(cowork, '*', '*', 'rpm', 'plugin_*').sort(lexical);
  if (cwp.length) sources.push('Claude desktop app (Cowork) plugins');
  for (const plug of cwp) {
    const ns = pluginLabel(plug, path.basename(plug));
    for (const p of glob(plug, 'skills', '*', 'SKILL.md')) {
      const name = nameOf(p);
      // a standalone skill the desktop app wraps in a plugin of its own name
      if (ns === name || (found.has(name) && found.get(name).ns === '')) add(name, { name, ns: '', area: 'plugins', location: short(p), kind: 'cowork-plugin' });
      else add(`${ns}:${name}`, { name, ns, area: 'plugins', location: short(p), kind: 'cowork-plugin' });
    }
  }
  // 6. Claude Code plugins you installed: the installed version only, enabled as settings.json says
  const settings = readJson(path.join(claudeDir, 'settings.json'));
  const enabledMap = settings && typeof settings === 'object' && settings.enabledPlugins ? settings.enabledPlugins : {};
  const inst = installedPlugins(claudeDir) || [];
  if (inst.length) sources.push('Claude Code plugins installed on this machine (installed version only)');
  else gaps.push(`Couldn't read ${claudeShort}/plugins/installed_plugins.json, so Claude Code plugins were not counted.`);
  const perPlugin = new Map();
  for (const r of inst) { const k = `${r.name}@${r.mkt}`; if (!perPlugin.has(k)) perPlugin.set(k, []); perPlugin.get(k).push(r); }
  for (const k of [...perPlugin.keys()].sort(lexical)) {
    const rows = perPlugin.get(k), { name, mkt } = rows[0];
    const where = (rows.find(r => r.scope === 'user') || rows[0]).path;
    const projects = [...new Set(rows.filter(r => r.scope !== 'user' && r.project).map(r => r.project))].sort(lexical);
    const live = projects.filter(isDir);
    if (!isDir(where)) { gaps.push(`Installed plugin ${name}@${mkt} points at a missing folder: ${short(where)}.`); continue; }
    const on = Boolean(enabledMap[`${name}@${mkt}`]) || (!rows.some(r => r.scope === 'user') && live.length > 0);
    for (const p of glob(where, 'skills', '*', 'SKILL.md')) {
      const sk = nameOf(p);
      let sid = `${name}:${sk}`;
      if (found.has(sid) && found.get(sid).kind !== 'cc-plugin') sid = `${name}@${mkt}:${sk}`;
      add(sid, { name: sk, ns: name, area: 'cc-plugin', location: short(p), enabled: on, kind: 'cc-plugin', marketplace: mkt, projects: projects.length ? live.length : null });
      if (projects.length && live.length < projects.length) found.get(sid).staleProjects = projects.length - live.length;
    }
  }
  // 7. Other AI tools' own skills: Codex, Gemini CLI, GitHub Copilot, Grok Build, Hermes Agent, and the shared folder
  for (const h of L.hosts) {
    const shown = new Set();
    for (const dir of h.user.map(place)) {
      const files = (h.deep ? skillFilesDeep(dir) : skillFiles(dir).out);
      if (files.length) shown.add(`${h.label} skills in ${short(dir)}`);
      for (const p of files) add(`${h.id}:${nameOf(p)}`, { name: nameOf(p), ns: h.id, area: 'tool', location: short(p), kind: 'tool-skill', tools: h.readers || [h.label], host: h.label });
    }
    for (const dir of (h.system || []).map(place)) {
      const files = skillFiles(dir).out;
      if (files.length) shown.add(`${h.label} built-in skills in ${short(dir)}`);
      for (const p of files) add(`${h.id}:${nameOf(p)}`, { name: nameOf(p), ns: h.id, area: 'tool', location: short(p), kind: 'tool-builtin', tools: [h.label], host: h.label, vendor: h.vendor });
    }
    if (h.extensions) {
      const extRoot = place(h.extensions);
      for (const ext of ls(extRoot).map(n => path.join(extRoot, n)).filter(isDir)) {
        const files = skillFilesDeep(path.join(ext, 'skills'), 1);
        if (files.length) shown.add(`${h.label} extension skills in ${short(extRoot)}`);
        for (const p of files) add(`${h.id}/${path.basename(ext)}:${nameOf(p)}`, { name: nameOf(p), ns: path.basename(ext), area: 'tool', location: short(p), kind: 'tool-extension', tools: [h.label], host: h.label });
      }
    }
    sources.push(...shown);
  }
  if (L.hosts.length) {
    const shared = long(SHARED_USER);
    const files = skillFiles(shared).out;
    if (files.length) {
      const hermes = read(path.join(home, '.hermes', 'config.yaml')) || '';
      const readers = L.hosts.filter(h => SHARED_READERS.includes(h.label) || (h.id === 'hermes' && hermes.includes('.agents/skills'))).map(h => h.label);
      sources.push(`shared skills in ${SHARED_USER}`);
      for (const p of files) add(`agents:${nameOf(p)}`, { name: nameOf(p), ns: 'agents', area: 'tool', location: short(p), kind: 'shared-skill', tools: readers, host: 'Shared (.agents)' });
    }
  }
  // 8. Project skills: each one once per folder kind, with how many live checkouts carry it
  const proots = projectSkillRoots(roots, exclude, tick).filter(([, , row]) => row[1] === '' || L.hosts.length);
  sources.push(`project skills under ${roots.map(short).join(', ') || '(no project roots)'} (${new Set(proots.map(r => r[0])).size} checkouts)`);
  const groups = new Map();
  for (const [proj, dir, row] of proots) for (const p of (row[3] ? skillFilesDeep(dir) : skillFiles(dir).out)) {
    const sid = row[1] ? `project:${row[1]}:${nameOf(p)}` : `project:${nameOf(p)}`;
    if (!groups.has(sid)) groups.set(sid, { name: nameOf(p), row, hits: [] });
    groups.get(sid).hits.push([proj, p]);
  }
  for (const sid of [...groups.keys()].sort(lexical)) {
    const { name, row, hits } = groups.get(sid), texts = new Map();
    for (const [proj, p] of hits) { const h = sha1(read(p) || ''); if (!texts.has(h)) texts.set(h, []); texts.get(h).push([proj, p]); }
    let best = null;
    for (const v of texts.values()) if (!best || v.length > best.length) best = v;
    const extra = row[1] ? { tools: row[2], host: row[1] === 'agents' ? 'Shared (.agents)' : row[2][0] } : { tools: row[2] };
    add(sid, { name, ns: 'project', area: 'project', location: short(best[0][1]), kind: 'project-skill',
      projects: hits.length, variants: texts.size, projectList: [...new Set(hits.map(h => short(h[0])))].sort(lexical).slice(0, 50), ...extra });
  }
  // Read each skill once and fill in what comes from its text
  for (const s of found.values()) {
    const file = long(s.location);
    const text = read(file);
    if (text === null) { gaps.push(`Couldn't read ${s.location}.`); s.text = ''; continue; }
    s.text = text;
    s.files = file.endsWith('SKILL.md') ? countFiles(path.dirname(file)) - 1 : 0;
    s.size = chars(text).length;
    s.sha = sha1(text).slice(0, 12);
    const desc = front(text).description || '';
    s.purpose = desc ? firstSentence(desc) : firstSentence(text.replace(/^---[\s\S]*?---/, '').trim().split('\n')[0] || s.name);
    s.triggers = triggers(desc);
    s.argHint = text.slice(0, 600).includes('argument-hint');
    s.uploaded = pluginKind[s.ns] === 'account_uploads';
    s.host = s.host || CLAUDE;
    s.tools = s.tools || [CLAUDE];
    const vendorOfTool = s.vendor;
    delete s.vendor;
    s.plugin = ['project-skill', 'tool-skill', 'tool-builtin', 'shared-skill'].includes(s.kind) ? '' : s.ns ? L.pluginNames[s.ns] || titleCase(s.ns.replace(/-/g, ' ')) : '';
    const key = s.ns || s.name;
    const vendor = L.vendors.find(([, set]) => set.has(key) || set.has(s.name));
    if (vendor) s.origin = vendor[0];
    else if (s.kind === 'cowork-builtin' || (['account-plugin', 'cowork-plugin'].includes(s.kind) && !s.uploaded)) s.origin = 'Anthropic';
    else if (s.kind === 'tool-builtin') s.origin = vendorOfTool;
    else if (s.kind === 'tool-extension') s.origin = 'Third party';
    else if (s.kind === 'cc-plugin') s.origin = ANTHROPIC_MARKETPLACES.includes(s.marketplace) ? 'Anthropic' : L.own.has(s.marketplace) ? 'By you' : 'Third party';
    else if (s.kind === 'project-skill') s.origin = (s.projects || 0) >= L.sharedProjects ? 'Third party' : 'By you';
    else s.origin = 'By you';
  }
  return { found, gaps, sources };
}

const escRx = s => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
// mentionEdges(skills, ids, tick) — links found in skill text: /name, `name`, ns:name or "name skill"; a generic name needs ns: or a slash.
// tick(id) is called before each skill is read, for the progress line.
/** @param {Map<string, any>} skills @param {string[]} ids @param {(id: string) => void} [tick] */
function mentionEdges(skills, ids, tick = () => {}) {
  const cache = new Map();
  const patterns = name => {
    if (!cache.has(name)) {
      const e = escRx(name);
      const pats = [new RegExp(`(?<![\\w-])/${e}\\b`), new RegExp(`\\b[\\w-]+:${e}\\b`)];
      if (!GENERIC.has(name)) pats.push(new RegExp(`\`${e}\``), new RegExp(`\\b${e} skill\\b`));
      cache.set(name, pats);
    }
    return cache.get(name);
  };
  const byName = new Map();
  for (const s of skills.values()) { if (!byName.has(s.name)) byName.set(s.name, []); byName.get(s.name).push(s.id); }
  const edges = [];
  for (const sid of ids) {
    tick(sid);
    const s = skills.get(sid), text = s.text || '';
    for (const [name, targets] of byName) {
      if (name === s.name) continue;
      if (!text.includes(name)) continue;   // every pattern holds the name: most pairs stop here
      let m = null;
      for (const rx of patterns(name)) { m = rx.exec(text); if (m) break; }
      if (!m) continue;
      const same = targets.filter(t => skills.get(t).ns === s.ns);
      const ev = text.slice(Math.max(0, m.index - 90), m.index + m[0].length + 90).split(/\s+/).filter(Boolean).join(' ');
      edges.push({ source: sid, target: (same.length ? same : targets)[0], type: 'mentions', mentions: 1, evidence: ev });
    }
  }
  return edges;
}

// machineIdentity() — what the audit calls this machine. The hostname isn't stable: a router's DHCP can rename a Mac
// from "blackmagic" to "mac.lan", so the name is the one the owner set (macOS ComputerName; on Linux the pretty or
// static hostname), and every other name the machine answers to (LocalHostName, the short hostname) is an alias, so an
// earlier audit that recorded any of them still counts as the same machine. opts are for tests.
function machineIdentity({ platform = process.platform, run = defaultRun, hostname = os.hostname(), readFile = f => fs.readFileSync(f, 'utf8') } = {}) {
  const short = n => String(n || '').trim().split('.')[0];
  const first = (...cmds) => { for (const [c, ...a] of cmds) { const out = String(run(c, a) || '').trim(); if (out) return out; } return ''; };
  let name = '', extra = [];
  if (platform === 'darwin') {
    name = first(['scutil', '--get', 'ComputerName']);
    extra = [first(['scutil', '--get', 'LocalHostName'])];
  } else if (platform === 'linux') {
    name = first(['hostnamectl', '--pretty'], ['hostnamectl', '--static']);
    if (!name) { try { name = readFile('/etc/hostname').trim(); } catch { /* not there */ } }
  }
  const host = short(hostname);
  if (!name) name = host || 'this machine';
  const seen = new Set([name.toLowerCase()]);
  const aliases = [];
  for (const a of [...extra, host, short(name)]) if (a && !seen.has(a.toLowerCase())) { seen.add(a.toLowerCase()); aliases.push(a); }
  return { name, aliases };
}
function defaultRun(cmd, args) {
  try { return require('child_process').execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }); } catch { return ''; }
}
// sameMachine(meta, id) — did the audit in meta read the machine id names? Older audits recorded only meta.machine
// (the hostname, or the name before a rename), so any of this machine's names matches it.
function sameMachine(meta, id) {
  const mine = new Set([id.name, ...id.aliases].map(n => n.toLowerCase()));
  return [meta.machine, ...(meta.machineAliases || [])].filter(Boolean).some(n => mine.has(String(n).toLowerCase()));
}

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const NO_USAGE = () => ({ count: null, countLabel: 'No data', last: null, mode: 'No data', weeks: {}, sessions: [], tier: 'No data' });

// refresh(old, scan, opts) — the page's new data from its old data and a fresh scan. opts: { L, machine, today, refresh }
function refresh(old, { found, gaps, sources }, { L, machine: machineArg, today, refreshInfo, tick = () => {} }) {
  old = { skills: [], edges: [], overlaps: [], meta: {}, ...old };
  const id = typeof machineArg === 'string' ? { name: machineArg, aliases: [] } : machineArg;
  const machine = id.name;
  const first = old.skills.length === 0;
  const oldS = new Map(old.skills.map(s => [s.id, s]));
  const meta = old.meta || {};
  const added = [], removed = [], changed = [], enOn = [], enOff = [];
  const skills = [];
  const ids = [...found.keys()].sort(lexical);
  for (const sid of ids) {
    const f = found.get(sid);
    // a skill that moved between areas keeps its history
    const o = oldS.get(sid) || old.skills.find(x => x.name === f.name && x.ns === f.ns)
      || old.skills.find(x => x.name === f.name && ['', f.name].includes(f.ns) && ['', f.name].includes(x.ns));
    const s = o ? { ...o } : {};
    for (const k of ['id', 'name', 'ns', 'area', 'location', 'enabled']) if (k in f) s[k] = f[k];
    for (const k of ['purpose', 'triggers', 'size', 'files', 'argHint', 'sha', 'uploaded', 'plugin', 'origin',
      'kind', 'marketplace', 'projects', 'variants', 'projectList', 'alsoIn', 'staleProjects', 'host', 'tools']) {
      if (k in f) s[k] = f[k];
      else if (['alsoIn', 'staleProjects', 'projectList', 'variants'].includes(k)) delete s[k];
    }
    if (!o) {
      const [connectors, inputs, outputs] = scanWords(f.text || '');
      let [dept, usecase] = L.departments[f.ns || f.name] || ['Unsorted', first ? 'Not yet sorted' : 'New since last audit'];
      if (dept === 'Unsorted' && f.kind === 'project-skill') [dept, usecase] = (f.projects || 0) >= L.sharedProjects ? ['Engineering', 'Shared project tooling'] : ['Engineering', "One project's own skills"];
      else if (dept === 'Unsorted' && f.kind === 'cc-plugin') [dept, usecase] = ['Engineering', 'Claude Code plugins'];
      else if (dept === 'Unsorted' && f.host && f.host !== CLAUDE) [dept, usecase] = ['Other AI tools', f.host];
      Object.assign(s, { connectors, inputs, outputs, dept, usecase, usage: NO_USAGE(), inbound: 0, outbound: 0, mergeInto: null,
        verdict: 'Keep', brandGap: null, firstSeen: today,
        reason: first ? 'Not yet reviewed, so Keep is a placeholder.' : 'New since the last audit; not yet reviewed, so Keep is a placeholder.',
        status: first ? '' : 'new' });
      if (!first) added.push(sid);
    } else {
      const was = (o.sha && o.sha !== f.sha) || (!o.sha && Math.abs((o.size || 0) - (f.size || 0)) > 40) ? 'changed' : '';
      s.status = was;
      if (was) changed.push(sid);
      if (o.enabled !== f.enabled) {
        (f.enabled ? enOn : enOff).push(sid);
        if (f.enabled && String(s.reason || '').startsWith('Not enabled')) s.reason = 'Now enabled in your account; distinct job in its file text; usage unverified.';
        if (!f.enabled) s.reason = 'Not enabled in this account; nothing to act on unless you switch it on.';
      }
    }
    skills.push(s);
  }
  const foundList = [...found.values()];
  for (const [sid, o] of oldS) {
    if (!found.has(sid) && !foundList.some(x => x.name === o.name && (x.ns === o.ns || ['', o.name].includes(x.ns) && ['', o.name].includes(o.ns)))) {
      removed.push({ id: sid, label: o.ns ? `${o.ns}:${o.name}` : o.name, verdict: o.verdict, purpose: o.purpose || '' });
    }
  }
  const idSet = new Set(skills.map(s => s.id));
  // carried links: a skill whose text changed keeps a link only while the target's name is still in its text
  let edges = old.edges.filter(e => idSet.has(e.source) && (idSet.has(e.target) || e.dangling))
    .filter(e => !(changed.includes(e.source) && !e.dangling && !(found.get(e.source).text || '').includes(e.target.split(':').pop())));
  const seen = new Set(edges.map(e => `${e.source}\0${e.target}`));
  const check = new Set([...added, ...changed, ...(first ? ids : [])]);
  const newEdges = mentionEdges(found, [...check].sort(lexical), tick).filter(e => !seen.has(`${e.source}\0${e.target}`));
  // older skills that now mention a new one
  const addedSet = new Set(added);
  for (const e of mentionEdges(found, ids.filter(i => !check.has(i)), tick)) if (addedSet.has(e.target) && !seen.has(`${e.source}\0${e.target}`)) newEdges.push(e);
  edges = edges.concat(newEdges);
  for (const s of skills) {
    s.inbound = edges.filter(e => e.target === s.id).length;
    s.outbound = edges.filter(e => e.source === s.id).length;
  }
  const overlaps = [];
  for (const ov0 of old.overlaps) {
    const gone = ov0.skills.filter(x => !idSet.has(x));
    const ov = { ...ov0, skills: ov0.skills.filter(x => idSet.has(x)) };
    if (gone.length) ov.gone = gone;
    if (ov.skills.length >= 1) overlaps.push(ov);
  }
  const machineNote = !first && meta.machine && !sameMachine(meta, id)
    ? `This audit read ${machine}; the last one read ${meta.machine}, so skills only there show as removed.` : null;
  const history = [...(meta.history || [])];
  const row = { date: today, skills: skills.length, added: added.length, removed: removed.length, changed: changed.length, machine };
  if (first) row.note = 'First audit';
  if (machineNote) row.note = machineNote;
  history.push(row);
  const ns = new Set(skills.map(s => s.ns));
  const removedPlugins = [...new Set(removed.filter(r => r.id.includes(':')).map(r => r.id.split(':')[0]))].filter(p => !ns.has(p)).sort(lexical);
  const notes = machineNote ? [machineNote] : [...(meta.notes || [])];
  const newMeta = { machine, machineAliases: id.aliases, notes, auditedAt: today, firstAudit: meta.firstAudit || today, previousAudit: meta.auditedAt || null,
    usageWindow: meta.usageWindow || null, sources, gaps,
    changes: { added, removed, changed, enabledOn: enOn, enabledOff: enOff, newLinks: newEdges.length, removedPlugins: removedPlugins.map(p => L.pluginNames[p] || p) },
    history: history.slice(-20) };
  for (const k of ['usageNote', 'refresh']) if (meta[k] !== undefined) newMeta[k] = meta[k];
  if (refreshInfo && Object.keys(refreshInfo).length) newMeta.refresh = { ...(meta.refresh || {}), ...refreshInfo };
  for (const s of skills) delete s.text;
  const data = { meta: newMeta, skills, edges, overlaps };
  if (old.recs) data.recs = old.recs;
  return { data, summary: { machine, skills: skills.length, added, removed: removed.map(r => r.id), changed, enabledOn: enOn, enabledOff: enOff, newLinks: newEdges.length, gaps } };
}

// pageData(html) — the audit data inside a page, or null
function pageData(html) {
  const m = html.match(DATA_RX);
  if (!m) return null;
  return JSON.parse(m[2]);
}
// writePage(template, data) — the template with its data block replaced (</ escaped so the JSON can't close the script)
function writePage(template, data) {
  const m = template.match(DATA_RX);
  if (!m) throw new Error('the page template has no audit data block');
  const blob = JSON.stringify(data).replace(/<\//g, '<\\/');
  return template.slice(0, m.index + m[1].length) + blob + template.slice(m.index + m[1].length + m[2].length);
}

// ---- the scheduled task ----
const TASK_NAME = 'Skill library audit refresh';
// schedule({ url, folder, tz, manual }) — the scheduled task to create: name, cron (or none) and its instructions
function schedule({ url, folder, tz, manual }) {
  const page = url || '<the link to your Skill library audit artifact>';
  const where = folder || '<a folder on this machine that Claude may use>';
  const cron = manual ? null : `CRON_TZ=${tz} 0 2 * * 1`;
  const prompt = [
    `Refresh the "Skill library audit" artifact (${page}) from the skills on the machine it audits.`,
    'The audit must read that machine, never a cloud container: do not run the audit in a cloud container.',
    '',
    '1. Get onto the machine. If this session already runs there, carry on. Otherwise start a Remote Control session there',
    `   (start_remote_control) in ${where}. If the machine is asleep or offline, or the session can't start, say in one line`,
    '   that the computer needs to be awake with the Claude app open, and stop.',
    '2. On the machine (the skill-audit skill in the steward plugin has these steps too):',
    '   a. Read the artifact above with the Artifact tool (action read). Copy the file it saves the full page to into',
    '      ~/.local/state/workstation-steward/skill-audit/page.html (make the folder if needed).',
    '   b. Run exactly: steward skills audit --page ~/.local/state/workstation-steward/skill-audit/page.html',
    '      --out ~/.local/state/workstation-steward/skill-audit/new.html',
    '      It prints a JSON summary. Do not work around a permission refusal; report it.',
    '   c. If it exits with an error, or reports 0 skills, do not publish; report the error.',
    '   d. Otherwise publish ~/.local/state/workstation-steward/skill-audit/new.html to the same artifact (Artifact tool,',
    '      action publish, url above). Omit capabilities and icon so the page keeps them.',
    '   e. Reply with: skills counted, how many added, removed and changed, the gaps list, and whether it published.',
    '3. If you started a Remote Control session, stop it when it reports back, then finish with that reply.',
  ].join('\n');
  return { name: TASK_NAME, cron, manual: Boolean(manual), timeZone: tz, prompt };
}

// ---- the command ----
function args(argv) {
  const o = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { if (i + 1 >= argv.length) throw new Error(`${a} needs a value`); return argv[++i]; };
    if (a === '--page') o.page = val();
    else if (a === '--out') o.out = val();
    else if (a === '--trigger') o.trigger = val();
    else if (a === '--url') o.url = val();
    else if (a === '--folder') o.folder = val();
    else if (a === '--tz') o.tz = val();
    else if (a === '--manual') o.manual = true;
    else if (a === '--json') o.json = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}
// readLabels(C) — skills/skill-audit.toml from the instance, checked; missing is fine, a broken one is an error
function readLabels(C) {
  const f = C.instance(CONFIG_FILE);
  if (!fs.existsSync(f)) return { ...labels({}), file: null };
  let raw;
  try { raw = JSON.parse(require('child_process').execFileSync('yq', ['-p', 'toml', '-o', 'json', '.', f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) || {}; }
  catch (e) { return { ...labels({}), file: f, errors: [`${C.tilde(f)}: ${String(e.stderr || e.message).trim()}`] }; }
  const L = labels(raw);
  L.errors = L.errors.map(e => `${C.tilde(f)}: ${e}`);
  return { ...L, file: f };
}

function main(argv) {
  const die = (msg, code = 2) => { console.error(`steward skills audit: ${msg}`); process.exit(code); };
  const sub = argv[0] === 'schedule' ? argv.shift() : null;
  let o;
  try { o = args(argv); } catch (e) { die(e.message); }
  const C = require('./config.js');
  if (sub === 'schedule') {
    const tz = o.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const t = schedule({ url: o.url, folder: o.folder && C.userPath(o.folder), tz, manual: o.manual });
    if (o.json) { console.log(JSON.stringify(t, null, 1)); return; }
    console.log(`Scheduled task for claude.ai (Scheduled tasks → New):\n  Name:     ${t.name}\n  Schedule: ${t.manual ? 'Manual (only "Refresh now" or you start it)' : `every Monday at 02:00, ${t.timeZone} (cron: ${t.cron})`}`);
    console.log('  Runs in:  a new session each time; no connectors needed\n\nInstructions:\n');
    console.log(t.prompt);
    console.log('\nThen put the task\'s id (trig_…) into the page: steward skills audit --page <page> --out <new> --trigger <id> --url <link>, and publish.');
    return;
  }
  if (!o.out) die('usage: steward skills audit [--page <current.html>] --out <new.html> [--trigger <id>] [--url <link>] [--json]');
  const { values } = C.load();
  const L = readLabels(C);
  if (L.errors.length) die(L.errors.join('\n'), 2);
  let old = {};
  const template = read(TEMPLATE);
  if (template === null) die(`the page template is missing: ${TEMPLATE}`);
  if (o.page) {
    const html = read(C.userPath(o.page));
    if (html === null) die(`can't read ${o.page}`);
    try { old = pageData(html); } catch (e) { die(`${o.page}: the audit data doesn't parse (${e.message})`); }
    if (!old) die(`${o.page} has no audit data block (<script type="application/json" id="data">)`);
  }
  const { progress } = require('./progress.js');
  const pg = progress(2);
  const st = pg.stage('read the skills Claude can load');
  let last = 0;
  const tick = dir => { const now = Date.now(); if (now - last > 250) { last = now; st.detail(C.tilde(dir)); } };
  const home = C.HOME;
  const scan = discover({ home, claudeDir: values.paths.claude_dir, cowork: path.join(home, 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions'),
    codexHome: values.paths.codex_home, roots: values.projects.roots }, L, tick);
  st.done(`${scan.found.size} skills`);
  if (!scan.found.size) { console.error(`steward skills audit: no SKILL.md files readable on this machine; nothing written. ${scan.gaps.join(' ')}`); process.exit(1); }
  const st2 = pg.stage('compare with the last audit and write the page');
  const refreshInfo = {};
  if (o.trigger) refreshInfo.trigger = o.trigger;
  if (o.url) refreshInfo.url = o.url;
  const tick2 = id => { const now = Date.now(); if (now - last > 250) { last = now; st2.detail(`links from ${id}`); } };
  const { data, summary } = refresh(old, scan, { L, machine: machineIdentity(), today: localDate(), refreshInfo, tick: tick2 });
  const out = C.userPath(o.out);
  const tmp = `${out}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, writePage(template, data));
  fs.renameSync(tmp, out);
  st2.done(C.tilde(out));
  console.log(JSON.stringify(summary, null, 1));
}

module.exports = { titleCase, HOSTS, PROJECT_DIRS, labels, front, firstSentence, triggers, scanWords, discover, mentionEdges, machineIdentity, sameMachine, refresh, pageData, writePage, schedule, projectSkillRoots, TEMPLATE, TASK_NAME };
if (require.main === module) main(process.argv.slice(2));
