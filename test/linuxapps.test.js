// Linux apps for the Electron check (parity 2.2, D102, lib/linuxapps.js): Electron app folders and AppImages, each one's
// Electron read from its own files, judged against the supported window as on macOS. No network, no real apps: the
// folders, programs and AppImages here are small stand-ins, and unsquashfs is a stand-in answering through ctx.run.
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const LA = require('../lib/linuxapps.js');
const { audit } = require('../supply-chain/bin/audit.js');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-linuxapps-')));
test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
const put = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
// prog(v) — a stand-in program: an ELF magic, padding, and Electron's user agent with version v
const prog = (v, pad = 1000) => Buffer.concat([Buffer.from('\x7fELF', 'latin1'), Buffer.alloc(pad), Buffer.from(`Mozilla/5.0 Chrome/138.0 Electron/${v} Safari/537.36`, 'latin1')]);
// app(dir, main, v) — an Electron app folder with its program, Chromium's helper and a pak
function app(dir, main, v) {
  put(path.join(dir, 'resources', 'app.asar'), 'asar');
  put(path.join(dir, 'chrome_100_percent.pak'), 'pak');
  put(path.join(dir, 'chrome-sandbox'), prog('1.0.0'));
  put(path.join(dir, main), prog(v));
}
const lines = () => { const out = []; return { out, write: s => out.push(s.replace(/\x1b\[[0-9;]*m/g, '')) }; };

test('electronOf: the version in the program\'s user agent, also across a read boundary; \'\' when none', () => {
  put(path.join(ROOT, 'p1'), prog('31.7.7'));
  assert.equal(LA.electronOf(path.join(ROOT, 'p1')), '31.7.7');
  put(path.join(ROOT, 'p2'), prog('29.4.6', (4 << 20) - 12));
  assert.equal(LA.electronOf(path.join(ROOT, 'p2')), '29.4.6', 'split over the 4 MiB chunk');
  put(path.join(ROOT, 'p3'), Buffer.from('\x7fELFnothing here', 'latin1'));
  assert.equal(LA.electronOf(path.join(ROOT, 'p3')), '');
  assert.equal(LA.electronOf(path.join(ROOT, 'missing')), '');
});

test('folders: Electron app folders in /opt (and one level below), /usr/share, /usr/lib and ~/.local/share; their own program, not Chromium\'s helpers', () => {
  const sys = path.join(ROOT, 'sys1'), home = path.join(ROOT, 'home1');
  app(path.join(sys, 'opt', 'Signal'), 'signal-desktop', '30.1.2');
  app(path.join(sys, 'opt', 'vendor', 'Thing'), 'thing', '38.0.0');
  app(path.join(sys, 'usr', 'share', 'code'), 'code', '37.2.0');
  app(path.join(home, '.local', 'share', 'Tool'), 'tool', '39.0.0');
  put(path.join(sys, 'usr', 'lib', 'notelectron', 'resources', 'app.asar'), 'asar'); // no Chromium marks: not one
  put(path.join(sys, 'opt', 'google', 'chrome', 'chrome'), prog('1.0.0'));
  const got = LA.folders({ sysroot: sys, home }).map(a => [a.name, path.basename(a.main || '')]);
  assert.deepEqual(got.sort(), [['Signal', 'signal-desktop'], ['Thing', 'thing'], ['Tool', 'tool'], ['code', 'code']].sort());
});

test('squashOffset and parseLl: where an AppImage\'s image starts (the ELF\'s section headers end it); unsquashfs -ll\'s entries', () => {
  const h = Buffer.alloc(64);
  h.write('\x7fELF', 0, 'latin1'); h[4] = 2; h[5] = 1;
  h.writeBigUInt64LE(180000n, 0x28); h.writeUInt16LE(64, 0x3a); h.writeUInt16LE(30, 0x3c);
  put(path.join(ROOT, 'a.AppImage'), h);
  assert.equal(LA.squashOffset(path.join(ROOT, 'a.AppImage')), 180000 + 64 * 30);
  put(path.join(ROOT, 'b.AppImage'), Buffer.from('#!/bin/sh\n'));
  assert.equal(LA.squashOffset(path.join(ROOT, 'b.AppImage')), -1);
  const ll = 'Parallel unsquashfs: Using 8 processors\n12 inodes (40 blocks) to write\n\ndrwxr-xr-x root/root 120 2026-11-30 10:00 squashfs-root\nlrwxrwxrwx root/root 9 2026-11-30 10:00 squashfs-root/AppRun -> cursor\n-rwxr-xr-x root/root 190000000 2026-11-30 10:00 squashfs-root/cursor\n-rw-r--r-- root/root 5000 2026-11-30 10:00 squashfs-root/resources/app.asar\n';
  assert.deepEqual(LA.parseLl(ll), [{ type: 'l', size: 9, path: 'AppRun' }, { type: '-', size: 190000000, path: 'cursor' }, { type: '-', size: 5000, path: 'resources/app.asar' }]);
});

// a ctx for the audit on Linux, with stand-ins for npm and unsquashfs
function ctx(sys, home, { unsquashfs = true, latest = '40.1.0' } = {}) {
  const run = async (cmd, args = []) => {
    if (cmd === 'npm') return { status: 0, stdout: `${latest}\n` };
    if (cmd === 'sh') return { status: 0, stdout: unsquashfs ? '/usr/bin/unsquashfs\n' : '' };
    if (cmd === 'unsquashfs' && args.includes('-ll')) return { status: 0, stdout: '-rwxr-xr-x root/root 900 2026-11-30 10:00 squashfs-root/oldapp\n-rw-r--r-- root/root 10 2026-11-30 10:00 squashfs-root/libffmpeg.so\n' };
    if (cmd === 'unsquashfs' && args.includes('-d')) { const d = args[args.indexOf('-d') + 1]; put(path.join(d, args.at(-1)), prog('33.4.11')); return { status: 0, stdout: '' }; }
    return { status: 1, stdout: '' };
  };
  return { run, now: new Date('2026-12-01T12:00:00Z'), today: '2026-12-01', platform: 'linux', family: 'debian', sysroot: sys, home, instance: ROOT, engine: path.join(__dirname, '..'),
    cache: path.join(ROOT, 'cache'), cfg: { policy: { min_release_age_days: 3 }, paths: {} }, policy: { electron_supported_majors: 3, always_current: [] } };
}
function appImage(f) {
  const h = Buffer.alloc(64);
  h.write('\x7fELF', 0, 'latin1'); h[4] = 2; h[5] = 1;
  h.writeBigUInt64LE(64n, 0x28); h.writeUInt16LE(64, 0x3a); h.writeUInt16LE(1, 0x3c);
  put(f, h);
}

test('apps on Linux: Electron below the window is an action; inside it, counted; an AppImage read with unsquashfs (owner\'s D3)', async () => {
  const sys = path.join(ROOT, 'sys2'), home = path.join(ROOT, 'home2');
  app(path.join(sys, 'opt', 'Signal'), 'signal-desktop', '30.1.2');
  app(path.join(sys, 'usr', 'share', 'code'), 'code', '39.2.0');
  appImage(path.join(home, 'Applications', 'Old-1.0.AppImage'));
  const w = lines();
  const r = await audit(ctx(sys, home), { only: ['apps'], write: w.write });
  assert.deepEqual(r.skipped, [], 'apps runs on Linux (parity 2.2)');
  assert.ok(r.actions.includes(`app: Signal (${path.join(sys, 'opt', 'Signal')}) bundles Electron 30.1.2 (supported: 38+); update it, or ask the vendor`), r.actions.join('\n'));
  assert.ok(r.actions.includes(`app: Old-1.0.AppImage (${path.join(home, 'Applications', 'Old-1.0.AppImage')}) bundles Electron 33.4.11 (supported: 38+); update it, or ask the vendor`), r.actions.join('\n'));
  assert.ok(!r.actions.some(a => a.includes('code')));
  assert.ok(w.out.includes('  1 Electron app(s) within the supported window (38+)'), w.out.join('\n'));
});

test('apps on Linux without unsquashfs: the AppImage is said "not checked" with the package to install, never taken as fine', async () => {
  const sys = path.join(ROOT, 'sys3'), home = path.join(ROOT, 'home3');
  fs.mkdirSync(sys, { recursive: true });
  appImage(path.join(home, '.local', 'bin', 'Tool.AppImage'));
  const w = lines();
  const r = await audit(ctx(sys, home, { unsquashfs: false }), { only: ['apps'], write: w.write });
  assert.deepEqual(r.actions, []);
  assert.ok(w.out.some(l => l.includes("Tool.AppImage: AppImage, Electron not checked: unsquashfs isn't installed (package squashfs-tools)")), w.out.join('\n'));
  const none = lines();
  await audit(ctx(path.join(ROOT, 'sys4'), path.join(ROOT, 'home4')), { only: ['apps'], write: none.write });
  assert.ok(none.out.includes('  no Electron app folders or AppImages found'), none.out.join('\n'));
  const offline = lines();
  const r2 = await audit(ctx(sys, home, { latest: '' }), { only: ['apps'], write: offline.write });
  assert.deepEqual(r2.actions, []);
  assert.ok(offline.out.some(l => l.includes("Electron's latest release couldn't be read from npm: 1 app(s) not checked")), 'no npm answer: not checked, never fine');
});
