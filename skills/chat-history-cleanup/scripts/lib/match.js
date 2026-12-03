// match.js: is an artifact's code already in one of the user's repos? For each artifact, normalize.js kept up to 15
// distinctive names (types, functions, file names). This searches the committed files of every Git repo under the
// given roots for those names (git grep, tracked files only, so "in a repo" means committed) and calls an artifact
// matched when at least half of its names, and at least two, are in one repo. Local only: no network.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SKIP = new Set(['node_modules', '.git', 'target', 'build', 'dist', '.venv', 'venv', '.gradle', '.idea', '.next', 'vendor', '.cache']);
const MIN_IDS = 2;
const MIN_SHARE = 0.5;

// repos(roots, depth) — every Git repo under roots, not looking inside a repo or deeper than depth levels
function repos(roots, depth = 4) {
  const out = [];
  const walk = (dir, d) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (ents.some(e => e.name === '.git')) { out.push(dir); return; }
    if (d >= depth) return;
    for (const e of ents) if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), d + 1);
  };
  for (const r of roots) walk(path.resolve(r.replace(/^~(?=\/|$)/, os.homedir())), 0);
  return [...new Set(out)].sort();
}

// remote(dir) — owner/name of the repo's origin on GitHub, or null
function remote(dir) {
  const r = spawnSync('git', ['-C', dir, 'config', '--get', 'remote.origin.url'], { encoding: 'utf8' });
  const m = (r.stdout || '').trim().match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/);
  return m ? m[1] : null;
}

// present(dir, ids) — the subset of ids found in the repo's committed files
function present(dir, ids) {
  if (!ids.length) return new Set();
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chc-')), 'ids');
  fs.writeFileSync(tmp, ids.join('\n') + '\n');
  try {
    const r = spawnSync('git', ['-C', dir, 'grep', '-o', '-h', '-I', '-F', '-f', tmp], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    return new Set((r.stdout || '').split('\n').filter(Boolean));
  } finally { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); }
}

// match(rows, dirs) — each row with its artifacts checked against every repo: row.match = {matched, repo, remote,
// artifacts: [{id, title, ids, repo, found}]}. matched: every artifact is in a repo (a row with none is not matched)
function match(rows, dirs) {
  const all = [...new Set(rows.flatMap(r => (r.artifacts || []).flatMap(a => a.ids || [])))];
  const found = dirs.map(d => ({ dir: d, name: path.basename(d), remote: remote(d), has: present(d, all) }));
  return rows.map(r => {
    const arts = (r.artifacts || []).map(a => {
      const ids = a.ids || [];
      let best = null;
      for (const f of found) {
        const hit = ids.filter(i => f.has.has(i));
        const hint = (r.github || []).includes(f.remote) ? 1 : 0;
        if (!best || hit.length + hint * 0.5 > best.hit.length + best.hint * 0.5) best = { f, hit, hint };
      }
      const ok = Boolean(best && ids.length >= MIN_IDS && best.hit.length >= MIN_IDS && best.hit.length / ids.length >= MIN_SHARE);
      return { id: a.id, title: a.title, ids, repo: ok ? best.f.name : null, remote: ok ? best.f.remote : null, found: ok ? best.hit : (best ? best.hit : []) };
    });
    const matched = arts.length > 0 && arts.every(a => a.repo);
    const top = arts.find(a => a.repo);
    const m = { matched, repo: top ? top.repo : null, remote: top ? top.remote : null, artifacts: arts };
    const row = { ...r, match: m };
    if (!row['GitHub repo'] && m.remote) row['GitHub repo'] = `https://github.com/${m.remote}`;
    return row;
  });
}

module.exports = { repos, remote, present, match, MIN_IDS, MIN_SHARE };
