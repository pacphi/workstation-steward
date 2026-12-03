// normalize.js: one chat, as claude.ai's API or its data export gives it, reduced to what the catalog and the repo
// match need. The function is self-contained (no outer names), because the browser snippets embed its source and run
// it in the claude.ai tab: only this small record leaves the page, never the chat itself.

function normalize(conv) {
  const cut = (s, n) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  };
  // ids(text) — up to 15 names distinctive enough to find the same code in a repo: types, functions, file names,
  // long camelCase or kebab-case names. Common words are left out
  const COMMON = new Set(['String', 'Object', 'Integer', 'Boolean', 'Exception', 'Override', 'Component', 'Service', 'Configuration',
    'Autowired', 'Bean', 'Test', 'Main', 'App', 'Application', 'index.js', 'index.ts', 'package.json', 'README.md', 'main.py',
    'docker-compose.yml', 'pom.xml', 'build.gradle', 'application.yml', 'application.properties', 'Dockerfile', 'function', 'return']);
  const ids = text => {
    const t = String(text || '');
    const out = new Map();
    const add = (s, w) => { if (s && s.length >= 4 && !COMMON.has(s)) out.set(s, (out.get(s) || 0) + w); };
    for (const m of t.matchAll(/\b(?:class|interface|record|enum|struct|trait|object)\s+([A-Z][A-Za-z0-9_]{3,})/g)) add(m[1], 5);
    for (const m of t.matchAll(/\b(?:function|def|fn|func)\s+([A-Za-z_][A-Za-z0-9_]{3,})/g)) add(m[1], 4);
    for (const m of t.matchAll(/^\s*([a-z_][a-z0-9_]{3,})\s*\(\)\s*\{/gm)) add(m[1], 4);
    for (const m of t.matchAll(/\b([\w-]{3,}\.(?:java|kt|ts|tsx|js|mjs|py|sh|go|rs|rb|cs|tf|ya?ml|toml|gradle|sql|vue|svelte))\b/g)) add(m[1], 3);
    for (const m of t.matchAll(/\b([a-z]+(?:[A-Z][a-z0-9]+){2,})\b/g)) add(m[1], 2);
    for (const m of t.matchAll(/\b([a-z][a-z0-9]*[A-Z][A-Za-z0-9]*)\s*\(/g)) add(m[1], 2);
    for (const m of t.matchAll(/\b([A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+){2,})\b/g)) add(m[1], 2);
    for (const m of t.matchAll(/\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+){2,})\b/g)) add(m[1], 2);
    return [...out.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 15).map(e => e[0]);
  };
  const attr = (s, k) => { const m = String(s).match(new RegExp(`${k}="([^"]*)"`)); return m ? m[1] : ''; };

  const msgs = conv.chat_messages || [];
  const human = [], assistant = [], links = [], files = [], tools = {};
  const arts = new Map();   // identifier → {title, type, text}
  const art = (id, title, type, text) => {
    const k = id || title || `artifact-${arts.size + 1}`;
    const a = arts.get(k) || { title: '', type: '', text: '' };
    arts.set(k, { title: title || a.title, type: type || a.type, text: `${a.text}\n${text || ''}` });
  };
  for (const m of msgs) {
    const blocks = Array.isArray(m.content) && m.content.length ? m.content : [{ type: 'text', text: m.text || '' }];
    const texts = [];
    for (const b of blocks) {
      if (b.type === 'text' && b.text) {
        texts.push(b.text);
        for (const a of b.text.matchAll(/<antArtifact([^>]*)>([\s\S]*?)(?:<\/antArtifact>|$)/g)) art(attr(a[1], 'identifier'), attr(a[1], 'title'), attr(a[1], 'type'), a[2]);
      }
      if (b.type === 'tool_use') {
        tools[b.name] = (tools[b.name] || 0) + 1;
        const i = b.input || {};
        if (b.name === 'artifacts') art(i.id, i.title, i.type, `${i.content || ''}\n${i.new_str || ''}`);
        else if (i.path && /create_file|write|str_replace/i.test(b.name)) files.push(String(i.path));
      }
    }
    const text = texts.join('\n').replace(/<antArtifact[\s\S]*?(<\/antArtifact>|$)/g, ' ');
    if (m.sender === 'human') {
      if (text.trim()) human.push(cut(text, 300));
      for (const l of text.match(/https?:\/\/[^\s)\]>"'`]+/g) || []) links.push(l.replace(/[.,;:]+$/, ''));
    } else if (text.trim()) assistant.push(cut(text, 300));
  }
  const uniq = a => [...new Set(a)];
  const github = uniq(links.map(l => (l.match(/^https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)/) || [])[1]).filter(Boolean).map(r => r.replace(/\.git$/, '')));
  return {
    uuid: conv.uuid, name: conv.name || '', created_at: conv.created_at, archived: Boolean(conv.is_archived),
    msgs: msgs.length, human: human.slice(0, 3), assistant: assistant.slice(0, 1),
    artifacts: [...arts.entries()].map(([id, a]) => ({ id, title: a.title, type: a.type, ids: ids(a.text) })),
    files: uniq(files).slice(0, 10), tools, links: uniq(links).slice(0, 8), github,
  };
}

module.exports = { normalize };
