// Linux desktop apps for the audit's Electron check (parity 2.2, D102): what the Mac's apps check reads from an app
// bundle's Info.plist, read here from the files themselves. Read-only: nothing is run, and an AppImage is never started.
//   - folders: an Electron app is a folder holding resources/app.asar (or resources/app/) beside Chromium's own
//     chrome_100_percent.pak or v8_context_snapshot.bin. Looked for in /opt, /usr/share, /usr/lib and /usr/lib64 (apps
//     from a .deb, an .rpm or a vendor's tarball) and ~/.local/share, each folder and one level below it (/opt/<vendor>/<app>)
//   - its Electron version: the "Electron/<x.y.z>" its main program carries (its user agent), read in chunks
//   - AppImages: *.AppImage in ~/Applications, ~/.local/bin, ~/bin and /opt. Its files are a squashfs image after the ELF
//     runtime, read with unsquashfs at that offset (owner's D3, 2026-12-01): the largest file at the image's top, the
//     main program, is copied to a temporary folder and read as above. Without unsquashfs the AppImage is listed and its
//     Electron said "not checked", never fine
//   - snaps (/snap/<name>/current: its opt, usr/share and usr/lib) and Flatpak apps (an app's files/ folder), read the
//     same way; their updates are lib/flatsnap.js's
// Packages from apt, dnf and zypper are judged by their own sources.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MARKS = ['chrome_100_percent.pak', 'v8_context_snapshot.bin'];
const NOT_MAIN = /^(chrome-sandbox|chrome_crashpad_handler|crashpad_handler|AppRun.*|.*\.(so(\.\d+)*|pak|bin|dat|json|txt|html|png|svg|desktop|sh))$/;
// UNSQUASHFS — the package that brings unsquashfs, per family (step 0, 2026-12-01: in none of the images by default)
const UNSQUASHFS = { debian: 'squashfs-tools', rhel: 'squashfs-tools', suse: 'squashfs' };

const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const list = d => { try { return fs.readdirSync(d).sort(); } catch { return []; } };
const elf = f => { try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.toString('latin1') === '\x7fELF'; } catch { return false; } };

// electronOf(file) — the Electron version a program carries ("Electron/29.4.6" in its user agent), or ''
function electronOf(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return ''; }
  try {
    const size = 4 << 20, keep = 64, buf = Buffer.alloc(size + keep);
    let tail = 0, pos = 0;
    for (;;) {
      const n = fs.readSync(fd, buf, tail, size, pos);
      if (n <= 0) return '';
      const m = buf.toString('latin1', 0, tail + n).match(/Electron\/(\d+\.\d+\.\d+)/);
      if (m) return m[1];
      const from = Math.max(0, tail + n - keep);
      buf.copy(buf, 0, from, tail + n);
      tail = tail + n - from; pos += n;
    }
  } finally { fs.closeSync(fd); }
}

// isElectronDir(d) — a folder laid out as an Electron app
const isElectronDir = d => (isFile(path.join(d, 'resources', 'app.asar')) || isDir(path.join(d, 'resources', 'app'))) && MARKS.some(m => isFile(path.join(d, m)));

// mainOf(d) — the app's own program in its folder: an ELF file at the top, not one of Chromium's helpers; the one named
// like the folder, else the largest
function mainOf(d) {
  const cands = list(d).filter(n => !NOT_MAIN.test(n)).map(n => path.join(d, n)).filter(f => isFile(f) && elf(f));
  const named = cands.find(f => path.basename(f).toLowerCase() === path.basename(d).toLowerCase());
  return named || cands.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0] || null;
}

// folders(ctx) — the Electron app folders on this machine: [{name, dir, main}]. ctx.sysroot stands in for / and
// ctx.home for your home in tests
function folders(ctx) {
  const at = p => path.join(ctx.sysroot || '/', p);
  const roots = [...['/opt', '/usr/share', '/usr/lib', '/usr/lib64'].map(at), path.join(ctx.home || os.homedir(), '.local', 'share')];
  const out = [], seen = new Set();
  const take = d => {
    const real = (() => { try { return fs.realpathSync(d); } catch { return d; } })();
    if (seen.has(real) || !isElectronDir(d)) return false;
    seen.add(real);
    out.push({ name: path.basename(d), dir: d, main: mainOf(d) });
    return true;
  };
  // snaps (parity 2.2's second part): each snap's own /opt, /usr/share and /usr/lib, as for the system's (Signal's snap
  // holds /snap/signal-desktop/current/opt/Signal, read on GitHub's runner 2026-12-01)
  const snapRoot = at('/snap');
  for (const n of list(snapRoot)) for (const sub of ['opt', 'usr/share', 'usr/lib']) roots.push(path.join(snapRoot, n, 'current', sub));
  for (const r of roots) for (const n of list(r)) {
    const d = path.join(r, n);
    if (!isDir(d) || take(d)) continue;
    for (const m of list(d)) { const e = path.join(d, m); if (isDir(e)) take(e); }
  }
  // Flatpak apps, yours and the system's: the app's files/ folder is the Electron app itself (Obsidian's program is
  // files/obsidian), else one level below it (files/<app>/)
  for (const base of [path.join(ctx.home || os.homedir(), '.local', 'share', 'flatpak', 'app'), at('/var/lib/flatpak/app')]) {
    for (const id of list(base)) {
      const files = path.join(base, id, 'current', 'active', 'files');
      const before = out.length;
      if (!take(files)) for (const m of list(files)) { const e = path.join(files, m); if (isDir(e) && take(e)) break; }
      if (out.length > before) out[out.length - 1].name = id;
    }
  }
  return out;
}

// appImages(ctx) — the AppImage files in the usual places: [path]
function appImages(ctx) {
  const home = ctx.home || os.homedir();
  const dirs = [path.join(home, 'Applications'), path.join(home, '.local', 'bin'), path.join(home, 'bin'), path.join(ctx.sysroot || '/', 'opt')];
  return [...new Set(dirs.flatMap(d => list(d).filter(n => /\.appimage$/i.test(n)).map(n => path.join(d, n)).filter(isFile)))];
}

// squashOffset(file) — where an AppImage's squashfs image starts: the end of its ELF runtime (the section headers come
// last), or -1 when it isn't a 64-bit or 32-bit little-endian ELF
function squashOffset(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const h = Buffer.alloc(64);
    fs.readSync(fd, h, 0, 64, 0);
    if (h.toString('latin1', 0, 4) !== '\x7fELF' || h[5] !== 1) return -1;
    if (h[4] === 2) return Number(h.readBigUInt64LE(0x28)) + h.readUInt16LE(0x3a) * h.readUInt16LE(0x3c);
    if (h[4] === 1) return h.readUInt32LE(0x20) + h.readUInt16LE(0x2e) * h.readUInt16LE(0x30);
    return -1;
  } catch { return -1; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// parseLl(text) — unsquashfs -ll's listing: [{path, size, type}] for the entries under squashfs-root
function parseLl(text) {
  const out = [];
  for (const l of String(text).split('\n')) {
    const m = l.match(/^([-dlcbps])\S*\s+\S+\s+(\d+)\s+\S+\s+\S+\s+squashfs-root\/(.+?)(?: -> .*)?$/);
    if (m) out.push({ type: m[1], size: Number(m[2]), path: m[3] });
  }
  return out;
}

// appImageElectron(ctx, file) — {version, why}: the Electron an AppImage carries, read with unsquashfs; version '' and
// why when it can't be told
async function appImageElectron(ctx, file) {
  if (!(await ctx.run('sh', ['-c', 'command -v unsquashfs'])).stdout.trim()) {
    return { version: '', why: `unsquashfs isn't installed (package ${UNSQUASHFS[ctx.family] || 'squashfs-tools'})` };
  }
  const off = squashOffset(file);
  if (off <= 0) return { version: '', why: 'not an AppImage the steward can read (no ELF runtime before its image)' };
  const ll = await ctx.run('unsquashfs', ['-o', String(off), '-ll', file]);
  if (ll.status !== 0) return { version: '', why: `unsquashfs couldn't list it (exit ${ll.status})` };
  const top = parseLl(ll.stdout).filter(e => e.type === '-' && !e.path.includes('/') && !NOT_MAIN.test(e.path)).sort((a, b) => b.size - a.size)[0];
  if (!top) return { version: '', why: 'no program at the top of its image' };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'steward-appimage-'));
  try {
    const x = await ctx.run('unsquashfs', ['-o', String(off), '-n', '-d', path.join(tmp, 'root'), file, top.path]);
    const got = path.join(tmp, 'root', top.path);
    if (x.status !== 0 || !isFile(got)) return { version: '', why: `unsquashfs couldn't copy ${top.path} out (exit ${x.status})` };
    const version = electronOf(got);
    return version ? { version, why: '' } : { version: '', why: '' };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { folders, appImages, electronOf, isElectronDir, mainOf, squashOffset, parseLl, appImageElectron, UNSQUASHFS };
