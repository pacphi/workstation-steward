// catalog.js: chat records (normalize.js) → catalog rows. Each row is drafted from the chat itself: its name, its local
// date, a category and topic by keywords, "Asked: … Answer: …" from the first messages, the links the user pasted, a
// GitHub repo the chat named, the chat's link and its artifact count. The agent reads the drafts and may improve them.
const { localDate } = require('./dates.js');

const COLUMNS = ['Session name', 'Date', 'Category', 'Topic', 'Summary (requests and responses)', 'External links', 'GitHub repo', 'Chat link', 'Artifacts', 'Action'];
const CHAT = 'https://claude.ai/chat/';

// RULES — [category, pattern, [topic, pattern]…], first match wins; tested on the chat's name, then its first message
const RULES = [
  ['Java & Spring', /\b(spring|java|jvm|maven|gradle|jackson|webflux|liquibase|kotlin|junit)\b/i, [['Spring AI', /spring ai/i], ['Build (Maven/Gradle)', /maven|gradle|pom\.xml/i], ['Spring Boot', /spring/i], ['Java', /./]]],
  ['Cloud Foundry & Tanzu', /\b(cloud foundry|tanzu|korifi|uaa|cf push|credhub|bosh)\b/i, [['Korifi / UAA', /korifi|uaa/i], ['Cloud Foundry', /./]]],
  ['AI / LLM', /\b(llms?|ai|claude|gpt|openai|ollama|mcp|agents?|agentic|embeddings?|rag|prompts?|onnx|model)\b/i, [['MCP', /\bmcp\b/i], ['LLMs & AI tools', /./]]],
  ['Git & GitHub', /\b(git|github|branch(es)?|commits?|rebase|pull request)\b/i, [['GitHub Actions', /github actions|workflow/i], ['Git / GitHub', /./]]],
  ['DevOps & CI/CD', /\b(ci|cd|ci\/cd|pipeline|deploy(ment)?|fly\.io|flyctl|renovate|release)\b/i, [['GitHub Actions', /github actions|workflow/i], ['Deployment', /./]]],
  ['Infrastructure & Cloud', /\b(docker|kubernetes|k8s|helm|terraform|aws|gcp|azure|droplet|linux|ubuntu|debian|apt|dns|vm|ssh|nginx)\b/i, [['Docker / Kubernetes', /docker|kubernetes|k8s|helm/i], ['Terraform / IaC', /terraform/i], ['Cloud, Linux & network', /./]]],
  ['Frontend', /\b(react|vite|css|html|frontend|typescript|tsx|vue|svelte|vaadin|tailwind)\b/i, [['React / web UI', /./]]],
  ['Shell & CLI', /\b(bash|shell|zsh|sed|awk|jq|yq|grep|tr|cli|command|one-liner|terminal)\b/i, [['jq / data formats', /\bjq\b|\byq\b|json|yaml/i], ['Bash / CLI', /./]]],
  ['Dev environment & tools', /\b(npm|pnpm|brew|homebrew|pip|pipx|ide|intellij|vscode|editor|typora|pdf|markdown)\b/i, [['Package managers', /npm|pnpm|brew|pip/i], ['Editors & desktop apps', /./]]],
  ['Interview prep', /\binterview/i, [['Coding interview', /./]]],
  ['Writing & career', /\b(write|writing|resume|cover letter|linkedin|blog|names?|brainstorm)\b/i, [['Writing', /./]]],
];

function categorize(r) {
  if (!r.msgs) return ['Empty / abandoned', '(no content)'];
  for (const text of [r.name, (r.human || [])[0] || '']) {
    for (const [cat, re, topics] of RULES) {
      if (re.test(text)) return [cat, topics.find(([, t]) => t.test(`${r.name} ${(r.human || [])[0] || ''}`))[0]];
    }
  }
  return ['General knowledge', 'General'];
}

const code = s => String(s || '').replace(/```[\s\S]*?```/g, '[code]').replace(/```[\s\S]*$/, '[code]').replace(/\s+/g, ' ').trim();
// first(s, n) — the first sentence of s, at most n characters
function first(s, n = 200) {
  const t = code(s);
  const m = t.match(/^[\s\S]*?[.?!](?=\s|$)/);
  const one = m && m[0].length >= 12 ? m[0] : t;
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

function summary(r) {
  if (!r.msgs) return 'Empty session (no messages).';
  const h = r.human || [], a = r.assistant || [];
  let s = `Asked: ${first(h[0]) || '(no text)'}`;
  if (a[0]) s += ` Answer: ${first(a[0])}`;
  if (h.length > 1) s += ` Follow-ups: ${h.slice(1).map(x => first(x, 120)).join(' | ')}`;
  return s;
}

// rows(records, {from, to, tz, known}) — one row per record whose local date is within from..to (inclusive) and whose
// id isn't in known, newest first. Each row also carries uuid and the artifacts' details, which the CSV leaves out
function rows(records, { from, to, tz, known = new Set() }) {
  return records.filter(r => r && r.uuid && !r.error && !known.has(r.uuid)).map(r => ({ ...r, date: localDate(r.created_at, tz) }))
    .filter(r => r.date >= from && r.date <= to)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .map(r => {
      const [category, topic] = categorize(r);
      return {
        uuid: r.uuid, 'Session name': r.name || '(untitled)', Date: r.date, Category: category, Topic: topic, 'Summary (requests and responses)': summary(r),
        'External links': (r.links || []).join('\n'), 'GitHub repo': r.github && r.github[0] ? `https://github.com/${r.github[0]}` : '',
        'Chat link': CHAT + r.uuid, Artifacts: String((r.artifacts || []).length), Action: '',
        msgs: r.msgs, artifacts: r.artifacts || [], github: r.github || [], files: r.files || [],
      };
    });
}

// uuidOf(link) — the chat id in a Chat link cell
const uuidOf = link => (String(link).match(/\/chat\/([0-9a-f-]{36})/) || [])[1] || null;

module.exports = { COLUMNS, CHAT, categorize, summary, first, rows, uuidOf };
