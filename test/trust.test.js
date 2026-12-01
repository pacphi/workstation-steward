// Distrusted roots on Linux (parity 0.5, supply-chain/checks/index.js `trust`): the family's system CA bundle,
// Linuxbrew's ca-certificates and Node's bundled roots, as on macOS the keychain, Homebrew's bundle and Node's roots. A
// root still trusted is an action; a bundle that can't be found is a note, never a quiet "not in". Bundles here are built
// from one of Node's own root certificates, so no network and no openssl. `just linux-test` reads each image's real one.
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tls = require('tls');
const { X509Certificate } = require('crypto');
const K = require('../supply-chain/checks/index.js');
const { audit } = require('../supply-chain/bin/audit.js');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-trust-')));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const lines = () => { const out = []; return { out, write: s => out.push(s.replace(/\x1b\[[0-9;]*m/g, '')) }; };
const PEM = tls.rootCertificates[0];
const SHA = new X509Certificate(PEM).fingerprint256.replace(/:/g, '');

// sysroot(name, file) — a fake / with one system bundle holding PEM at file (or none)
function sysroot(name, file) {
  const r = path.join(ROOT, name);
  fs.mkdirSync(r, { recursive: true });
  if (file) put(path.join(r, file), `${PEM}\n`);
  return r;
}
const ctx = (extra = {}) => ({
  run: async () => ({ status: 1, stdout: '' }), now: new Date('2026-11-02T12:00:00Z'), today: '2026-11-02', home: path.join(ROOT, 'home'), instance: ROOT,
  engine: path.join(__dirname, '..'), cache: path.join(ROOT, 'cache'), cfg: { policy: { min_release_age_days: 3 }, paths: { mise_data_dir: path.join(ROOT, 'mise') } },
  appDirs: [], platform: 'linux', ...extra,
});
const roots = [{ name: 'Still trusted', _source: 'default', sha256: SHA }, { name: 'Gone already', _source: 'yours', sha256: 'AB'.repeat(32) }];

test('systemBundle: the family\'s system CA bundle; an unknown family takes the first known one there; none is null', () => {
  const deb = sysroot('deb', 'etc/ssl/certs/ca-certificates.crt');
  const rhel = sysroot('rhel', 'etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem');
  const suse = sysroot('suse', 'var/lib/ca-certificates/ca-bundle.pem');
  assert.equal(K.systemBundle(ctx({ family: 'debian', sysroot: deb })), path.join(deb, 'etc/ssl/certs/ca-certificates.crt'));
  assert.equal(K.systemBundle(ctx({ family: 'rhel', sysroot: rhel })), path.join(rhel, 'etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem'));
  assert.equal(K.systemBundle(ctx({ family: 'suse', sysroot: suse })), path.join(suse, 'var/lib/ca-certificates/ca-bundle.pem'));
  assert.equal(K.systemBundle(ctx({ family: 'arch', sysroot: deb })), path.join(deb, 'etc/ssl/certs/ca-certificates.crt'), 'Arch uses Debian\'s path');
  assert.equal(K.systemBundle(ctx({ family: null, sysroot: suse })), path.join(suse, 'var/lib/ca-certificates/ca-bundle.pem'));
  assert.equal(K.systemBundle(ctx({ family: 'debian', sysroot: sysroot('bare') })), null);
});

test('trust on Linux: a distrusted root in the system bundle is an action; one not there is ok; Node\'s roots are checked too', async () => {
  const sys = sysroot('deb-audit', 'etc/ssl/certs/ca-certificates.crt');
  const bundle = path.join(sys, 'etc/ssl/certs/ca-certificates.crt');
  const w = lines();
  const r = await audit(ctx({ family: 'debian', sysroot: sys, policy: { distrusted_root: roots } }), { only: ['trust'], write: w.write });
  assert.deepEqual(r.skipped, [], 'trust runs on Linux');
  assert.ok(r.actions.includes(`trust: Still trusted is in the system bundle ${bundle}: steward sc upgrade blocks it (through sudo)`), r.actions.join('\n'));
  assert.ok(r.actions.some(a => a.startsWith(`trust: Still trusted in Node ${process.version}'s bundled roots`)), 'Node\'s own roots, as on macOS');
  assert.ok(w.out.includes(`  ok     Gone already (yours): not in the system bundle ${bundle}`), w.out.join('\n'));
  assert.ok(!r.actions.some(a => a.includes('Gone already')));
});

test('trust on Linux with no system bundle found: a note naming where it looked, never "not in"', async () => {
  const w = lines();
  await audit(ctx({ family: 'debian', sysroot: sysroot('none'), policy: { distrusted_root: roots } }), { only: ['trust'], write: w.write });
  assert.ok(w.out.some(l => l.startsWith('  info   system CA bundle not found (looked in /etc/ssl/certs/ca-certificates.crt, ') && l.endsWith('); distrusted roots there were not checked')), w.out.join('\n'));
  assert.ok(!w.out.some(l => l.includes('not in the system bundle')));
});

// ---- parity 2.1 (D101): blocking a distrusted root with the family's own tool, through the root hand-off ----
const T = require('../lib/providers/trust.js');
const RH = require('../lib/roothandoff.js');
const { plan } = require('../supply-chain/bin/upgrade.js');
const state = name => path.join(ROOT, `state-${name}`);
const tctx = (name, family, sys) => ctx({ family, sysroot: sys, cfg: { policy: { min_release_age_days: 3 }, paths: { state: state(name) } }, policy: { distrusted_root: roots.slice(), security_exception: [] } });

test('trust source: Fedora and openSUSE copy the root\'s own PEM into the blocklist folder, then rebuild; the way back removes it', async () => {
  const rhel = sysroot('t-rhel', 'etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem');
  fs.mkdirSync(path.join(rhel, 'etc/pki/ca-trust/source/blocklist'), { recursive: true });
  const c = tctx('rhel', 'rhel', rhel);
  assert.equal(await T.source.available(c), true);
  const items = await T.source.outdated(c);
  assert.equal(items.length, 1, 'only the root the bundle holds');
  const [i] = items;
  assert.deepEqual([i.name, i.have, i.want, i.family], ['Still trusted', 'trusted', 'distrusted', 'rhel']);
  assert.equal(fs.readFileSync(i.pem, 'utf8').trim(), PEM.trim(), 'the PEM, taken from the bundle, written as you under the state folder');
  assert.ok(i.pem.startsWith(state('rhel')));
  const dest = `/etc/pki/ca-trust/source/blocklist/steward-distrusted-${SHA.toLowerCase().slice(0, 16)}.pem`;
  assert.equal(i.dest, dest);
  assert.deepEqual(T.source.upgradeCmd(items), [{ cmd: 'install', args: ['-D', '-m', '0644', i.pem, dest] }, { cmd: 'update-ca-trust', args: ['extract'] }]);
  assert.deepEqual(T.source.rollbackCmd([{ ...i, to: 'trusted' }]), [{ cmd: 'rm', args: ['-f', dest] }, { cmd: 'update-ca-trust', args: ['extract'] }]);
  assert.deepEqual(await T.source.installed(c, ['Still trusted']), { 'Still trusted': 'trusted' });

  // openSUSE Leap 16.0 has both blocklist/ and the older blacklist/: the first that exists, blocklist
  const suse = sysroot('t-suse', 'var/lib/ca-certificates/ca-bundle.pem');
  for (const d of ['blocklist', 'blacklist']) fs.mkdirSync(path.join(suse, 'etc/pki/trust', d), { recursive: true });
  const [j] = await T.source.outdated(tctx('suse', 'suse', suse));
  assert.equal(j.dest, `/etc/pki/trust/blocklist/steward-distrusted-${SHA.toLowerCase().slice(0, 16)}.pem`);
  assert.deepEqual(T.source.upgradeCmd([j]).at(-1), { cmd: 'update-ca-certificates', args: [] });
  const old = sysroot('t-suse-old', 'var/lib/ca-certificates/ca-bundle.pem');
  fs.mkdirSync(path.join(old, 'etc/pki/trust/blacklist'), { recursive: true });
  assert.ok((await T.source.outdated(tctx('suse-old', 'suse', old)))[0].dest.startsWith('/etc/pki/trust/blacklist/'), 'only the older spelling there');
});

test('trust source: Debian deselects the root\'s line in /etc/ca-certificates.conf with !, then --fresh; a root with no line is said, for you', async () => {
  const deb = sysroot('t-deb', 'etc/ssl/certs/ca-certificates.crt');
  put(path.join(deb, 'usr/share/ca-certificates/mozilla/Still_Trusted_(G1).crt'), `${PEM}\n`);
  put(path.join(deb, 'etc/ca-certificates.conf'), '# comment\nmozilla/Other.crt\nmozilla/Still_Trusted_(G1).crt\n');
  const c = tctx('deb', 'debian', deb);
  const [i] = await T.source.outdated(c);
  assert.equal(i.entry, 'mozilla/Still_Trusted_(G1).crt');
  const cmds = T.source.upgradeCmd([i]);
  assert.deepEqual(cmds.at(-1), { cmd: 'update-ca-certificates', args: ['--fresh'] });
  // run the sed line for real on a copy: only that whole line changes
  const conf = path.join(deb, 'conf-copy');
  fs.writeFileSync(conf, 'mozilla/Still_Trusted_(G1).crt\nmozilla/Still_Trusted_(G1).crt.old\nmozilla/Other.crt\n');
  const sed = args => require('child_process').execFileSync('sed', [...args.slice(0, -1), conf]);
  sed(cmds[0].args);
  assert.equal(fs.readFileSync(conf, 'utf8'), '!mozilla/Still_Trusted_(G1).crt\nmozilla/Still_Trusted_(G1).crt.old\nmozilla/Other.crt\n');
  sed(T.source.rollbackCmd([{ ...i, to: 'trusted' }])[0].args);
  assert.equal(fs.readFileSync(conf, 'utf8'), 'mozilla/Still_Trusted_(G1).crt\nmozilla/Still_Trusted_(G1).crt.old\nmozilla/Other.crt\n', 'and back');

  put(path.join(deb, 'etc/ca-certificates.conf'), 'mozilla/Other.crt\n');
  assert.deepEqual(await T.source.outdated(c), [], 'no line names it: nothing for root to change');
  assert.match((await T.source.manual(c))[0], /^Still trusted: not from a line in \/etc\/ca-certificates.conf/);
});

test('trust source: Linux families with the tool only; a distrusted root is taken at once, naming why; the plan keeps what the commands need', async () => {
  const P = require('../lib/providers/index.js');
  assert.ok(P.sources({ platform: 'linux', family: 'rhel' }).some(s => s.id === 'trust'));
  assert.ok(!P.sources({ platform: 'macos', family: null }).some(s => s.id === 'trust'));
  assert.ok(!P.sources({ platform: 'linux', family: 'arch' }).some(s => s.id === 'trust'));
  const rhel = sysroot('t-plan', 'etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem');
  fs.mkdirSync(path.join(rhel, 'etc/pki/ca-trust/source/blocklist'), { recursive: true });
  const c = { ...tctx('plan', 'rhel', rhel), sources: [T.source], policy: { distrusted_root: [{ ...roots[0], reason: 'weak keys' }], security_exception: [] } };
  c.cfg = { ...c.cfg, profiles: { ai_tooling: false } };
  c.run = async (cmd = '') => (cmd === 'mise' ? { status: 0, stdout: '{}' } : cmd === 'node' ? { status: 0, stdout: 'ok\t2026.10.21\t2026.10.21\tcurrent\tfalse\n' } : { status: 1, stdout: '' });
  const lines = [];
  const p = await plan(c, { section: () => {}, line: l => lines.push(l), warn: () => {} });
  assert.ok(lines.includes('take   Still trusted trusted -> distrusted (distrusted_root: weak keys)'), lines.join('\n'));
  const [it] = p.packages[0].items;
  assert.equal(p.packages[0].source, 'trust');
  assert.deepEqual(Object.keys(it).sort(), ['dest', 'family', 'pem', 'have', 'name', 'fingerprint', 'want', 'why'].sort());
});

test('trust source through the hand-off: handed over (4), --resume finds it blocked and done; rollback unblocks it', async () => {
  const rhel = sysroot('t-rh', 'etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem');
  const bundle = path.join(rhel, 'etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem');
  fs.mkdirSync(path.join(rhel, 'etc/pki/ca-trust/source/blocklist'), { recursive: true });
  const c = tctx('rh', 'rhel', rhel);
  const items = await T.source.outdated(c);
  const out = [];
  assert.equal(await RH.upgrade(c, T.source, items, { tty: false, print: l => out.push(l) }), 4);
  assert.ok(out.some(l => l.includes(`sudo install -D -m 0644 ${items[0].pem} ${items[0].dest} && sudo update-ca-trust extract`)), out.join('\n'));
  // you run it: update-ca-trust drops the blocked root from the bundle
  fs.writeFileSync(bundle, '');
  assert.equal(await RH.resume(c, { print: l => out.push(l), source: T.source }), 0);
  const dir = path.join(state('rh'), 'backups');
  const rp = path.join(dir, fs.readdirSync(dir)[0], 'receipt.json');
  const r = JSON.parse(fs.readFileSync(rp, 'utf8'));
  assert.equal(r.outcome, 'done');
  assert.deepEqual(r.back.items, [{ family: 'rhel', fingerprint: SHA, pem: items[0].pem, dest: items[0].dest, name: 'Still trusted', to: 'trusted' }]);
  // the way back at a terminal: rm the copy, rebuild (the stand-in puts the root back in the bundle)
  const ran = [];
  const spawn = async (cmd, args) => { ran.push([cmd, ...args].join(' ')); if (args[0] === 'update-ca-trust') fs.writeFileSync(bundle, `${PEM}\n`); return 0; };
  assert.equal(await RH.rollback(c, T.source, rp, { tty: true, spawn, print: () => {}, ask: async () => true }), 0);
  assert.deepEqual(ran, [`sudo rm -f ${items[0].dest}`, 'sudo update-ca-trust extract']);
});

test('the handed-over line quotes what the shell would read otherwise: Debian\'s sed expression reaches sed as written (the first --e2e --trust run)', async () => {
  const deb = sysroot('t-deb-q', 'etc/ssl/certs/ca-certificates.crt');
  put(path.join(deb, 'usr/share/ca-certificates/mozilla/Still_Trusted.crt'), `${PEM}\n`);
  put(path.join(deb, 'etc/ca-certificates.conf'), "mozilla/Still_Trusted.crt\n");
  const c = tctx('deb-q', 'debian', deb);
  const items = await T.source.outdated(c);
  const out = [];
  assert.equal(await RH.upgrade(c, T.source, items, { tty: false, print: l => out.push(l) }), 4);
  const line = out.find(l => /^\s+sudo /.test(l)).trim();
  assert.equal(line, "sudo sed -i -e 's|^mozilla/Still_Trusted\\.crt$|!mozilla/Still_Trusted.crt|' /etc/ca-certificates.conf && sudo update-ca-certificates --fresh");
  // the shell hands sed exactly the expression the steward built
  const conf = path.join(deb, 'conf-q');
  fs.writeFileSync(conf, 'mozilla/Still_Trusted.crt\n');
  const cmd = line.split(' && ')[0].replace(/^sudo /, '').replace('/etc/ca-certificates.conf', conf);
  require('child_process').execFileSync('bash', ['-c', cmd]);
  assert.equal(fs.readFileSync(conf, 'utf8'), '!mozilla/Still_Trusted.crt\n');
});
