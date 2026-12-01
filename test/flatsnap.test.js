// Flatpak and Snap in the audit (parity 2.2's second part, D103, lib/flatsnap.js): report only (owner's D2). The canned
// output is what GitHub's Ubuntu 26.04 runner printed (2026-12-01, snapd 2.78, Flatpak 1.16.6; e2e.yml's apps run),
// trimmed. No network, no snapd, no Flatpak.
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const FS = require('../lib/flatsnap.js');
const LA = require('../lib/linuxapps.js');
const { audit } = require('../supply-chain/bin/audit.js');

const SNAP_LIST = `Name         Version             Rev    Tracking       Publisher    Notes
core22       20261022            3129   latest/stable  canonical**  base
hello-world  6.4                 29     latest/stable  canonical**  -
node         20.20.2             11393  22/stable      iojs**       classic
`;
const SNAP_REFRESH = `Name  Version  Rev    Size    Publisher  Notes
node  22.23.5  12297  43.4MB  iojs**     classic
`;
const SNAP_INFO = `name:      node
summary:   Official Node.js Runtime
description: |
  A JavaScript runtime built on Chrome's V8 JavaScript engine.
tracking:     22/stable
refresh-date: today at 02:44 UTC
channels:
  24/stable:        24.23.0                        2026-12-01 (12346) 45.1MB classic
  24/candidate:     ^                                                        
  latest/stable:    --                                                       
  latest/edge:      28.0.0-nightly202611301726c3bd 2026-11-30 (12344) 48.2MB classic
  22/stable:        22.23.5                        2026-11-16 (12297) 43.4MB classic
  22/candidate:     ^                                                        
installed:          20.20.2                                   (11393) 43MB classic
`;
const SNAP_TIME = 'timer: 00:00~24:00/4\nlast: n/a\nhold: in 51 days, at 21:44 UTC\nnext: n/a\n';
const FP_LIST = 'md.obsidian.Obsidian\t1.15.0\tstable\tuser\n';
const FP_UPDATES = 'md.obsidian.Obsidian\tstable\tflathub\t90a423fc974e\n';
const FP_INFO = `        ID: md.obsidian.Obsidian
       Ref: app/md.obsidian.Obsidian/x86_64/stable
    Commit: 90a423fc974ebdf0476eef58abfd6e580802c93db5383e301162ecff9dec2bea
   Subject: Update Obsidian to v1.15.1 (#566) (13fbc81346d9)
      Date: 2026-11-13 20:36:06 +0000
`;

test('the parsers: snap\'s tables, a channel\'s dated line (a ^ follows the line above; -- is closed), snapd\'s timer', () => {
  assert.deepEqual(FS.table(SNAP_REFRESH), [{ Name: 'node', Version: '22.23.5', Rev: '12297', Size: '43.4MB', Publisher: 'iojs**', Notes: 'classic' }]);
  assert.deepEqual(FS.table('All snaps up to date.\n'), []);
  assert.equal(FS.table(SNAP_LIST).find(s => s.Name === 'node').Tracking, '22/stable');
  assert.deepEqual(FS.snapChannel(SNAP_INFO, '22/stable'), { version: '22.23.5', date: '2026-11-16', rev: '12297' });
  assert.deepEqual(FS.snapChannel(SNAP_INFO, '24/candidate'), { version: '24.23.0', date: '2026-12-01', rev: '12346' });
  assert.equal(FS.snapChannel(SNAP_INFO, 'stable'), null, 'latest/stable is closed (--)');
  assert.deepEqual(FS.snapTime(SNAP_TIME), { timer: '00:00~24:00/4', hold: 'in 51 days, at 21:44 UTC' });
});

function ctx({ now = '2026-12-01T12:00:00Z', snap = true, flatpak = true, always = [], refresh = SNAP_REFRESH, info = SNAP_INFO } = {}) {
  const calls = [];
  const run = async (cmd, args = []) => {
    calls.push([cmd, ...args].join(' '));
    const k = [cmd, ...args].join(' ');
    if (cmd === 'sh') return { status: 0, stdout: (k.includes('snap') && snap) || (k.includes('flatpak') && flatpak) ? '/usr/bin/x\n' : '' };
    if (k === 'snap refresh --list') return { status: 0, stdout: refresh };
    if (k === 'snap list') return { status: 0, stdout: SNAP_LIST };
    if (k.startsWith('snap info ')) return { status: 0, stdout: info };
    if (k === 'snap refresh --time') return { status: 0, stdout: SNAP_TIME };
    if (k.startsWith('flatpak list')) return { status: 0, stdout: FP_LIST };
    if (k.startsWith('flatpak remote-ls --user')) return { status: 0, stdout: FP_UPDATES };
    if (k.startsWith('flatpak remote-ls --system')) return { status: 0, stdout: '' };
    if (k === 'flatpak remote-info --user flathub md.obsidian.Obsidian//stable') return { status: 0, stdout: FP_INFO };
    return { status: 1, stdout: '', stderr: '' };
  };
  return { run, calls, now: new Date(now), today: now.slice(0, 10), platform: 'linux', family: 'debian', home: os.tmpdir(),
    cfg: { policy: { min_release_age_days: 3 }, paths: {} }, policy: { always_current: always } };
}
const lines = () => { const out = []; return { out, write: s => out.push(s.replace(/\x1b\[[0-9;]*m/g, '')) }; };

test('flatpak-snap: an update past the wait is yours to take, with the command; nothing is run but reads', async () => {
  const c = ctx(), w = lines();
  const r = await audit(c, { only: ['flatpak-snap'], write: w.write });
  assert.deepEqual(r.actions, [
    'flatpak: md.obsidian.Obsidian 1.15.0 -> an update (published 2026-11-13, 17d old), past the 3-day wait: flatpak update --user md.obsidian.Obsidian',
    'snap: node 20.20.2 -> 22.23.5 (published 2026-11-16, 15d old), past the 3-day wait: sudo snap refresh node',
  ]);
  assert.ok(w.out.some(l => l.includes("Snap refreshes itself (snapd's timer 00:00~24:00/4; hold: in 51 days, at 21:44 UTC)")), w.out.join('\n'));
  assert.ok(c.calls.every(k => /^(sh -c command -v|snap (refresh --list|list|info|refresh --time)|flatpak (list|remote-ls|remote-info))/.test(k)), c.calls.join('\n'));
});

test('flatpak-snap: inside the wait is held; a browser (always_current) is said at once; no snap or Flatpak, a line', async () => {
  const w = lines();
  const r = await audit(ctx({ now: '2026-11-17T12:00:00Z' }), { only: ['flatpak-snap'], write: w.write });
  assert.ok(r.actions.some(a => a.startsWith('flatpak: md.obsidian.Obsidian')), 'Obsidian is 3 days old by then');
  assert.ok(w.out.some(l => l.includes('snap: node 20.20.2 -> 22.23.5 (published 2026-11-16, 1d old): inside the 3-day wait, eligible in 2d; snapd may take it before then')), w.out.join('\n'));
  const b = await audit(ctx({ now: '2026-11-17T12:00:00Z', always: ['node'] }), { only: ['flatpak-snap'], write: lines().write });
  assert.ok(b.actions.includes('snap: node 20.20.2 -> 22.23.5 (published 2026-11-16, 1d old); a browser, never held: sudo snap refresh node'));
  const n = lines();
  await audit(ctx({ snap: false, flatpak: false }), { only: ['flatpak-snap'], write: n.write });
  assert.ok(n.out.includes('  no Flatpak or Snap here'), n.out.join('\n'));
  const none = lines();
  await audit(ctx({ flatpak: false, refresh: 'All snaps up to date.\n' }), { only: ['flatpak-snap'], write: none.write });
  assert.ok(none.out.some(l => l.includes('Snap: no refreshes waiting')), none.out.join('\n'));
});

test('a refresh whose channel line names another revision has no date: held as unknown, never taken as old', async () => {
  const w = lines();
  const r = await audit(ctx({ info: SNAP_INFO.replace('(12297)', '(12290)') }), { only: ['flatpak-snap'], write: w.write });
  assert.ok(!r.actions.some(a => a.startsWith('snap:')));
  assert.ok(w.out.some(l => l.includes('snap: node 20.20.2 -> 22.23.5 (publish date unknown): inside the 3-day wait')), w.out.join('\n'));
});

test('Electron inside a snap and a Flatpak app: read like any app folder, named by the Flatpak app\'s ID', () => {
  const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-flatsnap-')));
  try {
    const put = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
    const prog = v => Buffer.concat([Buffer.from('\x7fELF', 'latin1'), Buffer.alloc(100), Buffer.from(`Electron/${v} `, 'latin1')]);
    const app = (d, main, v) => { put(path.join(d, 'resources', 'app.asar'), 'a'); put(path.join(d, 'v8_context_snapshot.bin'), 'v'); put(path.join(d, main), prog(v)); };
    const sys = path.join(ROOT, 'sys'), home = path.join(ROOT, 'home');
    app(path.join(sys, 'snap', 'signal-desktop', 'current', 'opt', 'Signal'), 'signal-desktop', '45.4.1');
    app(path.join(home, '.local', 'share', 'flatpak', 'app', 'md.obsidian.Obsidian', 'current', 'active', 'files'), 'obsidian', '43.8.4');
    const got = LA.folders({ sysroot: sys, home }).map(a => [a.name, a.main && LA.electronOf(a.main)]);
    assert.deepEqual(got.sort(), [['Signal', '45.4.1'], ['md.obsidian.Obsidian', '43.8.4']]);
  } finally { fs.rmSync(ROOT, { recursive: true, force: true }); }
});
