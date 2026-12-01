// The system trust store as a source that needs root (parity 2.1, D101): a root the engine distrusts (host policy's
// [[distrusted_root]]) that this machine's system bundle still holds is blocked with the family's own tool, through the
// same hand-off as a package upgrade (lib/roothandoff.js, D-b): sudo at your terminal, else the line handed to you and
// finished by `steward sc upgrade --resume`. Each item is one root, "trusted" -> "distrusted"; the check afterwards reads
// the bundle again, and the way back unblocks it (`steward sc rollback <receipt>`). Checked in the test images
// (step 0, 2026-12-01), each a block, the bundle without it, the undo and the bundle with it again:
//   - Debian, Ubuntu, Mint: the root's line in /etc/ca-certificates.conf gets a `!` (a deselection the package keeps
//     across updates), then `update-ca-certificates --fresh`. A root that has no line there (one added under
//     /usr/local/share/ca-certificates) is said, for you to remove by hand
//   - Fedora: a copy of the root in /etc/pki/ca-trust/source/blocklist/, then `update-ca-trust extract`
//   - openSUSE: a copy in /etc/pki/trust/blocklist/ (Leap 16.0 also has the older blacklist/), then
//     `update-ca-certificates`
// The copy is the root's own PEM, taken from the system bundle by its SHA-256 (nothing downloaded), written as you under
// <state>/trust/ before anything runs as root. A blocklist copy outlasts a ca-certificates update, so the root stays out.
// No age gate: a distrusted root ships in a reviewed engine release, and it is blocked as soon as it is seen.
const fs = require('fs');
const path = require('path');
const { X509Certificate } = require('crypto');

const id = 'trust';

// SYSTEM_BUNDLE — each Linux family's system CA bundle, the file its TLS libraries read (each checked in its test image,
// 2026-11-02: Debian 13 and Ubuntu 26.04; Fedora 44; openSUSE Leap 16.0 and Tumbleweed); parity 0.5
const SYSTEM_BUNDLE = {
  debian: '/etc/ssl/certs/ca-certificates.crt',
  rhel: '/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem',
  suse: '/var/lib/ca-certificates/ca-bundle.pem',
};
// TOOL — each family's own command that rebuilds the bundle, and where a blocked root goes
const TOOL = {
  debian: { rebuild: { cmd: 'update-ca-certificates', args: ['--fresh'] }, conf: '/etc/ca-certificates.conf', certs: '/usr/share/ca-certificates' },
  rhel: { rebuild: { cmd: 'update-ca-trust', args: ['extract'] }, blocklist: ['/etc/pki/ca-trust/source/blocklist'] },
  suse: { rebuild: { cmd: 'update-ca-certificates', args: [] }, blocklist: ['/etc/pki/trust/blocklist', '/etc/pki/trust/blacklist'] },
};

const at = (ctx, p) => path.join(ctx.sysroot || '/', p);
const exists = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const isDir = f => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };
const fp = pem => new X509Certificate(pem).fingerprint256.replace(/:/g, '');

// systemBundle(ctx) — this machine's system CA bundle: its family's, else the first of the others that exists (Arch, for
// one, uses Debian's path), else null. ctx.sysroot stands in for / in tests
function systemBundle(ctx) {
  const tries = [SYSTEM_BUNDLE[ctx.family], ...Object.values(SYSTEM_BUNDLE)].filter(Boolean).map(p => at(ctx, p));
  return tries.find(exists) || null;
}

// pems(file) — the PEM blocks in a file ([] when it can't be read)
function pems(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  return text.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
}
// pemOf(file, sha) — the PEM in that file whose SHA-256 is sha, or null
function pemOf(file, sha) {
  const want = String(sha).toUpperCase();
  for (const p of pems(file)) { try { if (fp(p) === want) return p; } catch { /* not a certificate */ } }
  return null;
}
const pemHas = (file, sha) => Boolean(pemOf(file, sha));

// confEntry(ctx, sha) — Debian: the /etc/ca-certificates.conf line (as it stands, without a leading `!`) whose file under
// /usr/share/ca-certificates is that root, with whether it is already deselected; null when no line names it
function confEntry(ctx, sha) {
  const t = TOOL.debian;
  let lines; try { lines = fs.readFileSync(at(ctx, t.conf), 'utf8').split('\n'); } catch { return null; }
  for (const l of lines) {
    const entry = l.trim().replace(/^!/, '');
    if (!entry || entry.startsWith('#')) continue;
    if (pemHas(at(ctx, path.join(t.certs, entry)), sha)) return { entry, off: l.trim().startsWith('!') };
  }
  return null;
}

// blocklist(ctx) — Fedora and openSUSE: the first blocklist folder that exists here (as root sees it), else the first named
const blocklist = ctx => { const l = TOOL[ctx.family].blocklist; return l.find(d => isDir(at(ctx, d))) || l[0]; };
const slug = sha => `steward-distrusted-${String(sha).toLowerCase().slice(0, 16)}.pem`;
// sedExact(line) — a sed regular expression that matches that whole line and nothing else
const sedExact = s => `^${s.replace(/[\\|.*^$[\]]/g, m => `\\${m}`)}$`;
const sedText = s => s.replace(/[\\|&]/g, m => `\\${m}`);

// roots(ctx) — the distrusted roots (host policy) this machine's system bundle still holds, with the item to block each
function roots(ctx) {
  const bundle = systemBundle(ctx);
  if (!bundle || !TOOL[ctx.family]) return [];
  const out = [];
  for (const r of (ctx.policy && ctx.policy.distrusted_root) || []) {
    const pem = pemOf(bundle, r.sha256);
    if (!pem) continue;
    const item = { name: r.name, have: 'trusted', want: 'distrusted', family: ctx.family, fingerprint: String(r.sha256).toUpperCase(), reason: r.reason || '' };
    if (ctx.family === 'debian') {
      const c = confEntry(ctx, r.sha256);
      if (!c || c.off) { out.push({ ...item, manual: c ? `deselected in ${TOOL.debian.conf} but still in the bundle: sudo update-ca-certificates --fresh` : `not from a line in ${TOOL.debian.conf} (a root added by hand, under /usr/local/share/ca-certificates?): remove it there, then sudo update-ca-certificates` }); continue; }
      out.push({ ...item, entry: c.entry });
    } else {
      // the root's own PEM, written as you, for root to copy into the blocklist folder
      const dir = path.join(ctx.cfg.paths.state, 'trust');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, slug(r.sha256));
      fs.writeFileSync(file, `${pem}\n`);
      out.push({ ...item, pem: file, dest: path.posix.join(blocklist(ctx), slug(r.sha256)) });
    }
  }
  return out;
}

// blockCmds(family, items) / unblockCmds(family, items) — the root steps, in order: one change per root, then one rebuild
function blockCmds(family, items) {
  const each = family === 'debian'
    ? items.map(i => ({ cmd: 'sed', args: ['-i', '-e', `s|${sedExact(i.entry)}|!${sedText(i.entry)}|`, TOOL.debian.conf] }))
    : items.map(i => ({ cmd: 'install', args: ['-D', '-m', '0644', i.pem, i.dest] }));
  return [...each, TOOL[family].rebuild];
}
function unblockCmds(family, items) {
  const each = family === 'debian'
    ? items.map(i => ({ cmd: 'sed', args: ['-i', '-e', `s|${sedExact(`!${i.entry}`)}|${sedText(i.entry)}|`, TOOL.debian.conf] }))
    : items.map(i => ({ cmd: 'rm', args: ['-f', i.dest] }));
  return [...each, TOOL[family].rebuild];
}

// the commands are built from the items alone, which carry what each needs (family, and entry or file and dest: the
// source's itemFields, kept in the plan, the receipt and its way back), so a receipt's rollback rebuilds the same ones
const familyOf = items => (items[0] && items[0].family) || 'debian';

const source = {
  id, check: 'trust', provider: 'trust store', title: 'System trust store (distrusted_root: blocked with the family\'s own tool, through sudo)',
  noun: 'root(s)', tag: 'trust', name: 'Trust store',
  platforms: ['linux'], families: ['debian', 'rhel', 'suse'], gateMode: 'per-package', exceptionKind: null,
  needsRoot: true, heldEta: false, pocketWhy: 'distrusted_root',
  // the fields of an item the plan, the receipt and the way back keep, beyond name, have and want
  itemFields: ['family', 'fingerprint', 'entry', 'pem', 'dest'],  // never file or sha256: the way back reads those as a kept copy (lib/kept.js)
  back: 'steward sc rollback <receipt>: unblocks the root and rebuilds the bundle',
  // a distrusted root is taken at once, naming why (judge: like a security pocket)
  securityPocket: item => item.reason || 'distrusted by the engine',
  async available(ctx) { return Boolean(TOOL[ctx.family] && systemBundle(ctx)); },
  refresh: () => null,
  async outdated(ctx) { return roots(ctx).filter(i => !i.manual); },
  async releaseDate() { return ''; },
  async manual(ctx) { return roots(ctx).filter(i => i.manual).map(i => `${i.name}: ${i.manual}`); },
  manualText: (where, l) => (where === 'plan' ? `manual trust: ${l}` : l),
  upgradeCmd: items => blockCmds(familyOf(items), items),
  rollbackCmd: items => unblockCmds(familyOf(items), items),
  // installed(ctx, names) — {name: 'trusted' | 'distrusted'}: whether the system bundle holds each root now
  async installed(ctx, names) {
    const bundle = systemBundle(ctx), byName = new Map(((ctx.policy && ctx.policy.distrusted_root) || []).map(r => [r.name, r]));
    return Object.fromEntries(names.map(n => [n, bundle && byName.has(n) && pemHas(bundle, byName.get(n).sha256) ? 'trusted' : 'distrusted']));
  },
  // the way back is always there: the block is a file or a `!`, removed by the same tool
  async offered() { return ['trusted']; },
};

module.exports = { source, SYSTEM_BUNDLE, TOOL, systemBundle, pems, pemOf, pemHas, confEntry, roots, blockCmds, unblockCmds, sedExact };
