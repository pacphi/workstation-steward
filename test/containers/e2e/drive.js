#!/usr/bin/env node
// The end-to-end run's user phase (parity 1c, `just linux-test <id> --e2e`): run as the steward user inside a container whose
// root phase (apt.sh, or dnf.sh for Fedora, dnf 1c) installed sudo, allowed `apt-get` (or `dnf5`) only, and seeded older
// packages. dnf's run is the same steps 1 to 4, dated against Bodhi (its OS updates are dnf 1e). Against the real repositories:
//   1. `sc plan`: every apt line's age and source checked against snapshot.debian.org or Launchpad, asked here directly;
//      a version neither knows must be "first seen here"; takes are past the gate, holds aren't (security pockets: at once)
//   2. `sc upgrade` at a terminal (a pty, `script -qec`): the taken versions are installed, the receipt says done
//   3. `sc rollback <receipt>`: the versions from before are back, from the steward's kept copies (D88)
//   4. `sc upgrade` with no terminal: handed over (exit 4, the receipt waiting on you); the handed-over line run as the
//      user would; `sc upgrade --resume` finishes it (done)
//   5. `sc audit`'s OS updates (parity 1e): the restart apt.sh left is an action; the end of free support matches the
//      date matrix.json records by hand from the vendor's page, and the newer-release line what the live source says
// Each answer is typed only once its prompt's text has been seen: node's readline swallows answers sent early (1b).
// It prints node --test's summary lines (ℹ tests/pass/fail), which tools/linux-test.js reads. Engine tooling.
// Usage: drive.js apt <distro> | drive.js dnf fedora | drive.js zypper leap|tumbleweed|tumbleweed-arm     (in /work/src, a copy of the checkout)
//        drive.js tw-seed    (as root, zypper.sh: the archived snapshot to start the x86_64 Tumbleweed run from, or nothing)
//        drive.js trust <family>    (trust.sh, parity 2.1)      drive.js trust-seed <family>    (as root, trust.sh: the root under test)
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

// responder(steps, always) — fn(chunk) → the answers to type now; steps in order, each once; always: whenever seen.
// Each step and rule is {expect: string or RegExp, send}. fn.pending() is how many steps never saw their prompt.
function responder(steps, always = []) {
  let buf = '', i = 0;
  const seen = (e, s) => (e instanceof RegExp ? e.test(s) : s.includes(e));
  const fn = chunk => {
    buf += chunk;
    const out = [];
    for (;;) {
      const next = i < steps.length && seen(steps[i].expect, buf) ? steps[i++] : always.find(a => seen(a.expect, buf));
      if (!next) break;
      out.push(`${next.send}\n`);
      buf = '';
    }
    return out;
  };
  fn.pending = () => steps.length - i;
  return fn;
}

const strip = s => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

// pty(cmd, steps, always) — cmd on a terminal of its own (script), answered by the responder: {code, out, pending}
function pty(cmd, steps = [], always = []) {
  return new Promise(resolve => {
    const p = spawn('script', ['-qec', cmd, '/dev/null'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const r = responder(steps, always);
    let out = '';
    const take = d => { const s = d.toString(); out += s; process.stdout.write(s); for (const a of r(strip(s))) p.stdin.write(a); };
    p.stdout.on('data', take); p.stderr.on('data', take);
    const timer = setTimeout(() => p.kill('SIGKILL'), 15 * 60 * 1000);
    p.on('close', code => { clearTimeout(timer); resolve({ code: code === null ? 1 : code, out: strip(out), pending: r.pending() }); });
  });
}

// sh(cmd, input) — cmd with no terminal (a pipe on stdin): {code, out}
function sh(cmd, input = '') {
  const r = spawnSync('bash', ['-c', cmd], { input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(r.stdout || ''); process.stdout.write(r.stderr || '');
  return { code: r.status === null ? 1 : r.status, out: strip(`${r.stdout || ''}${r.stderr || ''}`) };
}

// planLines(out) — the package sections' take and hold lines: {act, name, have, want, days, from, pocket}; pocket is
// apt's security pocket, dnf's security advisory or zypper's security patch
function planLines(out) {
  const rows = [];
  for (const l of strip(out).split('\n')) {
    const m = l.trim().match(/^(take|hold)\s+(\S+) (\S+) -> (\S+) \((?:(\d+)d old, ([^)]+)|security (?:pocket|advisory|patch): ([^)]+))\)$/);
    if (m) rows.push({ act: m[1], name: m[2], have: m[3], want: m[4], days: m[5] === undefined ? null : Number(m[5]), from: m[6] || null, pocket: m[7] || null });
  }
  return rows;
}

const enc = encodeURIComponent;
// getJSON(url) — the answer, or null; tried up to three times, since a dropped connection on the way is the network's,
// not the service's answer (fedora-45's first run, 2026-11-12: Bodhi's own answer came back empty once)
async function getJSON(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); if (r.status < 500) return null; } catch { /* the network: try again */ }
    await new Promise(res => setTimeout(res, 2000 * (i + 1)));
  }
  return null;
}
// published(distro, name, want, release) — the service's own date for that version (ISO), or null when it has none
async function published(distro, name, want, release) {
  if (distro === 'debian' || distro === 'lmde') {
    const j = await getJSON(`https://snapshot.debian.org/mr/binary/${enc(name)}/${enc(want)}/binfiles?fileinfo=1`);
    const seen = Object.values((j && j.fileinfo) || {}).flat().filter(f => /^debian(-security)?$/.test(f.archive_name)).map(f => f.first_seen).sort();
    return seen.length ? seen[0].replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z') : null;
  }
  const arch = spawnSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).stdout.trim();
  const j = await getJSON(`https://api.launchpad.net/1.0/ubuntu/+archive/primary?ws.op=getPublishedBinaries&binary_name=${enc(name)}&exact_match=true&version=${enc(want)}&distro_arch_series=${enc(`https://api.launchpad.net/1.0/ubuntu/${release}/${arch}`)}&ws.size=50`);
  const d = ((j && j.entries) || []).filter(e => ['Release', 'Updates', 'Security'].includes(e.pocket) && e.status !== 'Deleted' && e.date_published).map(e => new Date(e.date_published).toISOString()).sort();
  return d.length ? d[0] : null;
}

const installed = name => spawnSync('dpkg-query', ['-W', '-f', '${Version}', name], { encoding: 'utf8' }).stdout.trim();
// keptChecks(check, r1, takes) — kept packages (D88): before sudo, the steward downloaded, as you, both builds of each taken
// package (the seeded one is still offered), and the way back installs the kept copy by its path
function keptChecks(check, r1, takes) {
  const kept = (r1 && r1.r.kept) || {};
  check(takes.every(t => kept[t.name] && kept[t.name].have && kept[t.name].want), `kept copies of both builds: ${takes.map(t => `${t.name} ${JSON.stringify(kept[t.name] || null)}`).join(', ')}`);
  const files = ((r1 && r1.r.back && r1.r.back.items) || []).filter(i => i.file && fs.existsSync(i.file));
  check(takes.every(t => files.some(i => i.name === t.name && i.to === t.have)), `the way back is the kept file for each (${files.map(i => path.basename(i.file)).join(', ') || 'none'})`);
}

function receipts() {
  const out = [];
  const walk = d => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'receipt.json') out.push(p); } };
  // the steward writes under XDG_STATE_HOME when it is set: openSUSE's su sets it (/home/<user>/.local/state; zypper 1c's
  // first run, 2026-11-13), Debian's and Fedora's don't
  walk(process.env.XDG_STATE_HOME || path.join(process.env.HOME, '.local', 'state'));
  return out.map(p => { try { return { p, r: JSON.parse(fs.readFileSync(p, 'utf8')) }; } catch { return null; } }).filter(x => x && x.r.kind === 'root-upgrade').sort((a, b) => a.p.localeCompare(b.p));
}

async function apt(distro) {
  const results = [];
  const check = (ok, what) => { results.push(ok); console.log(`\ne2e ${ok ? 'PASS' : 'FAIL'}: ${what}`); return ok; };
  const steward = 'node bin/steward.js';
  const gate = 3;
  const rel = fs.readFileSync('/etc/os-release', 'utf8');
  const release = ((rel.match(/^UBUNTU_CODENAME=(\S+)/m) || rel.match(/^VERSION_CODENAME=(\S+)/m) || [])[1] || '').replace(/"/g, '');
  const seeded = fs.readFileSync('/work/seeded.txt', 'utf8').split('\n').filter(Boolean).map(l => { const [name, have, from] = l.split('\t'); return { name, have, from }; });
  console.log(`e2e: ${distro} (${release}); seeded: ${seeded.map(s => `${s.name} ${s.have}${s.from ? ` (${s.from})` : ''}`).join(', ')}`);

  // 1. the plan, every apt line checked against the services themselves
  const plan = sh(`DRY_RUN=1 ${steward} sc plan --plain`);
  const lines = planLines(plan.out);
  check(plan.code === 0 && lines.length > 0, `sc plan ran and listed ${lines.length} apt line(s)`);
  const now = Date.now();
  for (const l of lines) {
    if (l.pocket) { check(l.act === 'take' && /-security$/.test(l.pocket.split(',').pop()), `${l.name} ${l.want}: taken at once from the security pocket ${l.pocket}`); continue; }
    const date = await published(distro, l.name, l.want, release);
    const want = date ? (distro === 'debian' || distro === 'lmde' ? 'snapshot' : 'Launchpad') : 'first seen here';
    const days = date ? Math.floor((now - Date.parse(date)) / 86400000) : 0;
    check(l.from === want && Math.abs(l.days - days) <= 1, `${l.name} ${l.want}: ${l.days}d old, ${l.from} (the service says ${date || 'nothing: first seen here'}, ${days}d)`);
    check(l.act === (l.days >= gate ? 'take' : 'hold'), `${l.name} ${l.want}: ${l.act} at ${l.days}d against the ${gate}-day gate`);
  }
  const takes = lines.filter(l => l.act === 'take' && seeded.some(s => s.name === l.name));
  if (!check(takes.length > 0, `a seeded package is taken (${takes.map(t => t.name).join(', ') || 'none'})`)) return results;
  if (distro === 'mint' || distro === 'lmde') {
    const mint = lines.filter(l => l.from === 'first seen here');
    if (seeded.some(s => s.from === 'mint')) check(mint.length > 0 && mint.every(l => l.act === 'hold'), `Mint's own repo: ${mint.map(l => l.name).join(', ') || 'nothing'} first seen here, held`);
    else console.log('\ne2e note: no package in Mint\'s own repo had an older version to seed, so its first-seen hold was not seen here');
  }

  // 2. the upgrade at a terminal
  const up = await pty(`${steward} sc upgrade`, [{ expect: 'Apply this plan? [y/N]', send: 'y' }], [{ expect: /Do you want to continue\? \[Y\/n\]/, send: 'y' }]);
  const after = takes.map(t => ({ ...t, now: installed(t.name) }));
  check(up.code === 0 && up.pending === 0, `sc upgrade at a terminal exited ${up.code}`);
  check(after.every(t => t.now === t.want), `installed: ${after.map(t => `${t.name} ${t.now}`).join(', ')}`);
  const r1 = receipts().pop();
  check(Boolean(r1 && r1.r.outcome === 'done'), `the receipt says done (${r1 ? `${r1.r.outcome}, ${r1.p}` : 'none'})`);
  keptChecks(check, r1, takes);

  // 3. the way back
  if (r1) {
    const back = await pty(`${steward} sc rollback ${r1.p}`, [], [{ expect: /\[y\/N\] $/, send: 'y' }, { expect: /Do you want to continue\? \[Y\/n\]/, send: 'y' }]);
    const was = takes.map(t => ({ ...t, now: installed(t.name) }));
    check(back.code === 0, `sc rollback exited ${back.code}`);
    check(was.every(t => t.now === t.have), `rolled back: ${was.map(t => `${t.name} ${t.now} (was ${t.have})`).join(', ')}`);
  }

  // 4. no terminal: handed over, then finished by --resume
  const hand = sh(`${steward} sc upgrade`, 'y\n');
  check(hand.code === 4, `sc upgrade with no terminal exited ${hand.code} (4: waiting on you)`);
  const r2 = receipts().pop();
  check(Boolean(r2 && r2.r.outcome === 'waiting-on-you'), `the receipt waits on you (${r2 ? r2.r.outcome : 'none'})`);
  const line = ((hand.out.match(/(sudo apt-get update && sudo apt-get install[^\n]*)/) || [])[1] || '').trim();
  if (check(Boolean(line), `the handed-over line: ${line || 'not found'}`)) {
    const ran = await pty(line, [], [{ expect: /Do you want to continue\? \[Y\/n\]/, send: 'y' }]);
    check(ran.code === 0, `the handed-over line, run as you would, exited ${ran.code}`);
    const res = sh(`${steward} sc upgrade --resume`);
    const r3 = receipts().pop();
    check(res.code === 0 && Boolean(r3 && r3.r.outcome === 'done'), `sc upgrade --resume exited ${res.code}; the receipt says ${r3 ? r3.r.outcome : 'none'}`);
  }
  // 5. the OS updates section, against the live sources (parity 1e)
  const OS = require(path.join(process.cwd(), 'lib', 'osupdates.js'));
  const audit = sh(`${steward} sc audit --plain`);
  check(/os: restart needed: \/run\/reboot-required \(steward-e2e-restart\)/.test(audit.out), 'sc audit: the pending restart is an action');
  const w = OS.which('/');
  const row = JSON.parse(fs.readFileSync(path.join('test', 'containers', 'matrix.json'), 'utf8')).rows.find(r => r.id === `${w.distro}-${w.version}`);
  const until = row && row.supported_until ? row.supported_until.date : undefined;
  const ends = (audit.out.match(/free security support until (\d{4}-\d\d-\d\d)/) || [])[1] || null;
  check(Boolean(row) && ends === until, `sc audit: free support until ${ends || 'no date'}; matrix.json (${row ? row.id : 'no row'}) records ${until === null ? 'no date' : until}`);
  if (until === null) check(audit.out.includes('free security support: no end date published'), 'sc audit: no end date published, and says so');
  const today = new Date().toISOString().slice(0, 10);
  const src = await fetch(w.distro === 'mint' || w.distro === 'lmde' ? OS.SOURCES.mint : OS.SOURCES[w.distro]).then(r => r.text()).catch(() => '');
  const live = w.distro === 'mint' || w.distro === 'lmde' ? OS.fromMintPage(src, w.distro, w.version, today) : OS.fromCsv(src, w.distro, w.codename, today);
  const newer = (audit.out.match(/newer release: (.+?) is out/) || [])[1] || null;
  check(Boolean(live) && newer === (live.newer ? live.newer.name : null), `sc audit: newer release ${newer || 'none'}; the live source says ${live ? (live.newer ? live.newer.name : 'none') : 'nothing readable'}`);
  return results;
}

// the e2e's own dnf cache (never the steward's, never the system's): to ask what the repos say, as the user
const DNF = ['-q', '--setopt=cachedir=/tmp/e2e-dnf-cache', '--disable-repo=*-testing'];
// dnfq(...args) — dnf5's answer, asked again once when it comes back empty (a mirror that dropped the connection)
const dnfq = (...args) => {
  const ask = () => spawnSync('dnf5', [...DNF, ...args], { encoding: 'utf8' }).stdout || '';
  return ask().trim() ? ask() : ask();
};
const rpmEvr = name => (spawnSync('rpm', ['-q', '--qf', '%{EPOCHNUM}:%{VERSION}-%{RELEASE}\n', name], { encoding: 'utf8' }).stdout || '').split('\n')[0].trim().replace(/^0:/, '');

// bodhi(name, want, version) — {date, from}: what Fedora's own services say for that build, asked here directly: Bodhi's
// date_stable for its source build, else the release's day for a build only in the release's repo, else nothing
async function bodhi(name, want, version) {
  const [srpm = '', repo = ''] = dnfq('repoquery', '--qf', '%{sourcerpm} %{repoid}\n', `${name}-${want}`).trim().split('\n')[0].split(/\s+/);
  const build = srpm.replace(/\.src\.rpm$/, '');
  if (build) {
    const j = await getJSON(`https://bodhi.fedoraproject.org/updates/?builds=${enc(build)}`);
    const d = ((j && j.updates) || []).filter(u => u.status === 'stable' && u.date_stable).map(u => `${u.date_stable.replace(' ', 'T')}Z`).sort();
    if (d.length) return { date: d[0], from: 'Bodhi' };
  }
  if (repo === 'fedora') {
    const j = await getJSON(`https://bodhi.fedoraproject.org/releases/F${enc(version)}`);
    if (j && j.released_on) return { date: `${j.released_on}T00:00:00Z`, from: 'release day' };
  }
  return { date: null, from: 'first seen here' };
}

async function dnf() {
  const results = [];
  const check = (ok, what) => { results.push(ok); console.log(`\ne2e ${ok ? 'PASS' : 'FAIL'}: ${what}`); return ok; };
  const steward = 'node bin/steward.js';
  const gate = 3;
  const version = (fs.readFileSync('/etc/os-release', 'utf8').match(/^VERSION_ID=["']?(\d+)/m) || [])[1] || '';
  const seeded = fs.readFileSync('/work/seeded.txt', 'utf8').split('\n').filter(Boolean).map(l => { const [name, have] = l.split('\t'); return { name, have }; });
  console.log(`e2e: fedora ${version}; seeded: ${seeded.map(s => `${s.name} ${s.have}`).join(', ')}`);
  const sys = () => { try { return fs.readdirSync('/var/cache/libdnf5').length; } catch { return 0; } };
  const sysBefore = sys();

  // 1. the plan, every dnf line checked against Bodhi itself
  const plan = sh(`DRY_RUN=1 ${steward} sc plan --plain`);
  const lines = planLines(plan.out);
  check(plan.code === 0 && lines.length > 0, `sc plan ran and listed ${lines.length} dnf line(s)`);
  check(!/manual dnf:/.test(plan.out), 'no "manual dnf" line: the upgrade is the steward\'s now (dnf 1b)');
  const now = Date.now();
  for (const l of lines) {
    if (l.pocket) { check(l.act === 'take' && /^FEDORA-\d{4}-/.test(l.pocket), `${l.name} ${l.want}: taken at once on the security advisory ${l.pocket}`); continue; }
    const b = await bodhi(l.name, l.want, version);
    const days = b.date ? Math.floor((now - Date.parse(b.date)) / 86400000) : 0;
    check(l.from === b.from && Math.abs(l.days - days) <= 1, `${l.name} ${l.want}: ${l.days}d old, ${l.from} (Fedora says ${b.date || 'nothing: first seen here'}, ${b.from}, ${days}d)`);
    check(l.act === (l.days >= gate ? 'take' : 'hold'), `${l.name} ${l.want}: ${l.act} at ${l.days}d against the ${gate}-day gate`);
  }
  const takes = lines.filter(l => l.act === 'take' && seeded.some(s => s.name === l.name));
  if (!check(takes.length > 0, `a seeded package is taken (${takes.map(t => t.name).join(', ') || 'none'})`)) return results;

  // 2. the upgrade at a terminal: one sudo line, pinned and refreshed
  const up = await pty(`${steward} sc upgrade`, [{ expect: 'Apply this plan? [y/N]', send: 'y' }]);
  const after = takes.map(t => ({ ...t, now: rpmEvr(t.name) }));
  check(up.code === 0 && up.pending === 0, `sc upgrade at a terminal exited ${up.code}`);
  check(/sudo dnf5 upgrade -y --refresh /.test(up.out), 'the root step is the one pinned dnf5 line');
  check(after.every(t => t.now === t.want), `installed: ${after.map(t => `${t.name} ${t.now}`).join(', ')}`);
  const r1 = receipts().pop();
  check(Boolean(r1 && r1.r.outcome === 'done'), `the receipt says done (${r1 ? `${r1.r.outcome}, ${r1.p}` : 'none'})`);
  keptChecks(check, r1, takes);
  const backFor = r1 ? (r1.r.back || { items: [] }).items.map(i => i.name) : [];
  check(takes.every(t => backFor.includes(t.name)), `the way back names each seeded package, whose release build is still offered (${backFor.join(', ') || 'none'})`);

  // 3. the way back: dnf5 downgrade to the release's build
  if (r1) {
    const back = await pty(`${steward} sc rollback ${r1.p}`, [], [{ expect: /\[y\/N\] $/, send: 'y' }]);
    const was = takes.map(t => ({ ...t, now: rpmEvr(t.name) }));
    check(back.code === 0, `sc rollback exited ${back.code}`);
    check(/sudo dnf5 downgrade -y --refresh /.test(back.out), 'the rollback is dnf5 downgrade, pinned');
    check(was.every(t => t.now === t.have), `rolled back: ${was.map(t => `${t.name} ${t.now} (was ${t.have})`).join(', ')}`);
  }

  // 4. no terminal: handed over, then finished by --resume
  const hand = sh(`${steward} sc upgrade`, 'y\n');
  check(hand.code === 4, `sc upgrade with no terminal exited ${hand.code} (4: waiting on you)`);
  const r2 = receipts().pop();
  check(Boolean(r2 && r2.r.outcome === 'waiting-on-you'), `the receipt waits on you (${r2 ? r2.r.outcome : 'none'})`);
  const line = ((hand.out.match(/(sudo dnf5 upgrade -y --refresh [^\n]*)/) || [])[1] || '').trim();
  if (check(Boolean(line), `the handed-over line: ${line || 'not found'}`)) {
    const ran = await pty(line);
    check(ran.code === 0, `the handed-over line, run as you would, exited ${ran.code}`);
    const res = sh(`${steward} sc upgrade --resume`);
    const r3 = receipts().pop();
    check(res.code === 0 && Boolean(r3 && r3.r.outcome === 'done'), `sc upgrade --resume exited ${res.code}; the receipt says ${r3 ? r3.r.outcome : 'none'}`);
  }
  check(sys() >= sysBefore, 'the user\'s reads never cleared the system\'s dnf cache');
  return results;
}

const ZYP = ['-n', '--cache-dir=/tmp/e2e-zc'];
// zq(...args) — zypper's answer as you, from a cache of the test's own, asked again once when it comes back empty
const zq = (...args) => {
  const ask = () => spawnSync('zypper', [...ZYP, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout || '';
  const a = ask();
  return a.trim() ? a : ask();
};
// patchIssued(xml, id) — the issued time zypper itself shows for patch id in `zypper --xmlout list-patches --all`, as ISO,
// whatever its attribute or element is called (epoch seconds or a date and time); null when it shows none
function patchIssued(xml, id) {
  // the patch's own element, to its </update>: <license/> and <source …/> come before <issue-date time_t=… text=…/> (zypper
  // 1c's first run, 2026-11-13), so the first "/>" is not its end; a self-closing <update …/> has no date
  const m = String(xml).match(new RegExp(`<update\\s[^>]*name="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*?(?:/>|>[\\s\\S]*?</update>)`));
  if (!m) return null;
  const d = m[0].match(/issue[-_]?(?:date|time)?[^0-9]{0,12}(\d{9,11}|\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?)/i);
  if (!d) return null;
  return /^\d+$/.test(d[1]) ? new Date(Number(d[1]) * 1000).toISOString() : new Date(`${d[1].replace(' ', 'T')}Z`).toISOString();
}

async function zypper() {
  const results = [];
  const check = (ok, what) => { results.push(ok); console.log(`\ne2e ${ok ? 'PASS' : 'FAIL'}: ${what}`); return ok; };
  const steward = 'node bin/steward.js';
  const gate = 3;
  const seeded = fs.readFileSync('/work/seeded.txt', 'utf8').split('\n').filter(Boolean).map(l => { const [name, have] = l.split('\t'); return { name, have }; });
  console.log(`e2e: leap; seeded: ${seeded.map(s => `${s.name} ${s.have}`).join(', ')}`);
  const sys = () => { try { return fs.readdirSync('/var/cache/zypp/raw').length; } catch { return 0; } };
  const sysBefore = sys();
  const lp = zq('--xmlout', 'list-patches', '--all');
  console.log(`e2e: list-patches --all, first patch as zypper shows it:\n${(lp.match(/<update\s[\s\S]*?(?:<\/update>|\/>)/) || ['none'])[0]}`);
  const ui = spawnSync('bash', ['-c', `ls ${process.env.HOME}/.local/state/workstation-steward/zypper/cache/raw/*/repodata/ 2>/dev/null; true`], { encoding: 'utf8' }).stdout;

  // 1. the plan, every zypper line checked against what zypper itself says of the patch
  const plan = sh(`DRY_RUN=1 ${steward} sc plan --plain`);
  const lines = planLines(plan.out);
  console.log(`e2e: the steward's zypper cache holds:\n${ui || '(nothing)'}`);
  check(plan.code === 0 && lines.length > 0, `sc plan ran and listed ${lines.length} zypper line(s)`);
  check(!/manual zypper:/.test(plan.out), 'no "manual zypper" line: the upgrade is the steward\'s (zypper 1b)');
  const now = Date.now();
  for (const l of lines) {
    if (l.pocket) {
      check(l.act === 'take' && new RegExp(`name="${l.pocket}"[^>]*category="security"|category="security"[^>]*name="${l.pocket}"`).test(lp), `${l.name} ${l.want}: taken at once on the security patch ${l.pocket}, which zypper calls security`);
      continue;
    }
    const id = (l.from.match(/^patch (.+)$/) || [])[1];
    const iss = id ? patchIssued(lp, id) : null;
    const days = iss ? Math.floor((now - Date.parse(iss)) / 86400000) : null;
    if (id) check(days !== null && Math.abs(l.days - days) <= 1, `${l.name} ${l.want}: ${l.days}d old, ${l.from} (zypper says issued ${iss || 'nothing it shows'}, ${days === null ? '?' : days}d)`);
    else check(l.from === 'first seen here', `${l.name} ${l.want}: in no patch, so first seen here (${l.from})`);
    check(l.act === (l.days >= gate ? 'take' : 'hold'), `${l.name} ${l.want}: ${l.act} at ${l.days}d against the ${gate}-day gate`);
  }
  const takes = lines.filter(l => l.act === 'take' && seeded.some(s => s.name === l.name));
  if (!check(takes.length > 0, `a seeded package is taken (${takes.map(t => t.name).join(', ') || 'none'})`)) return results;

  // 2. the upgrade at a terminal: the refresh, then one pinned install
  const up = await pty(`${steward} sc upgrade`, [{ expect: 'Apply this plan? [y/N]', send: 'y' }]);
  const after = takes.map(t => ({ ...t, now: rpmEvr(t.name) }));
  check(up.code === 0 && up.pending === 0, `sc upgrade at a terminal exited ${up.code}`);
  check(/sudo zypper --non-interactive refresh/.test(up.out) && /sudo zypper --non-interactive install --no-recommends /.test(up.out), 'the root steps are the refresh and one pinned install');
  check(after.every(t => t.now === t.want), `installed: ${after.map(t => `${t.name} ${t.now}`).join(', ')}`);
  const r1 = receipts().pop();
  check(Boolean(r1 && r1.r.outcome === 'done'), `the receipt says done (${r1 ? `${r1.r.outcome}, ${r1.p}` : 'none'})`);
  keptChecks(check, r1, takes);
  const backFor = r1 ? (r1.r.back || { items: [] }).items.map(i => i.name) : [];
  check(takes.every(t => backFor.includes(t.name)), `the way back names each seeded package, whose older edition is still offered (${backFor.join(', ') || 'none'})`);

  // 3. the way back: --oldpackage to the edition from before
  if (r1) {
    const back = await pty(`${steward} sc rollback ${r1.p}`, [], [{ expect: /\[y\/N\] $/, send: 'y' }]);
    const was = takes.map(t => ({ ...t, now: rpmEvr(t.name) }));
    check(back.code === 0, `sc rollback exited ${back.code}`);
    check(/sudo zypper --non-interactive install --oldpackage /.test(back.out), 'the rollback is an --oldpackage install, pinned');
    check(was.every(t => t.now === t.have), `rolled back: ${was.map(t => `${t.name} ${t.now} (was ${t.have})`).join(', ')}`);
  }

  // 4. no terminal: handed over, then finished by --resume
  const hand = sh(`${steward} sc upgrade`, 'y\n');
  check(hand.code === 4, `sc upgrade with no terminal exited ${hand.code} (4: waiting on you)`);
  const r2 = receipts().pop();
  check(Boolean(r2 && r2.r.outcome === 'waiting-on-you'), `the receipt waits on you (${r2 ? r2.r.outcome : 'none'})`);
  const line = ((hand.out.match(/(sudo zypper --non-interactive refresh && sudo zypper --non-interactive install [^\n]*)/) || [])[1] || '').trim();
  if (check(Boolean(line), `the handed-over line: ${line || 'not found'}`)) {
    const ran = await pty(`bash -c '${line.replace(/'/g, "'\\''")}'`);
    check(ran.code === 0, `the handed-over line, run as you would, exited ${ran.code}`);
    const res = sh(`${steward} sc upgrade --resume`);
    const r3 = receipts().pop();
    check(res.code === 0 && Boolean(r3 && r3.r.outcome === 'done'), `sc upgrade --resume exited ${res.code}; the receipt says ${r3 ? r3.r.outcome : 'none'}`);
  }
  check(sys() >= sysBefore, 'the user\'s reads never cleared the system\'s zypper cache');
  return results;
}

// armLive(products, repomd) — {name, published} from media.1/products and repomd.xml of the ARM ports repo, read here on
// purpose without the steward's parser; null when either is not what it should be
function armLive(products, repomd) {
  const name = (String(products).match(/openSUSE\s+(\d{8})(?:-\d+)?/) || [])[1];
  const rev = (String(repomd).match(/<revision>\s*(\d{9,11})\s*<\/revision>/) || [])[1];
  return name && rev ? { name, published: new Date(Number(rev) * 1000).toISOString() } : null;
}
// updateEntries(xml) — how many packages `zypper --xmlout list-updates` lists (several <update> elements to a line)
const updateEntries = xml => (String(xml).match(/<update\s[^>]*kind="package"/g) || []).length;
// zypperKind(osId, arch) — which zypper end-to-end runs here: Leap; Tumbleweed on ARM (D91); Tumbleweed on x86_64, the snapshot
// mode's own run (D90)
const zypperKind = (osId, arch) => (osId === 'opensuse-leap' ? 'leap' : osId !== 'opensuse-tumbleweed' ? null : arch === 'aarch64' ? 'tumbleweed-arm' : 'tumbleweed');

const ARM_BASE = 'https://download.opensuse.org/ports/aarch64/tumbleweed/repo/oss/';
async function getText(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.text(); if (r.status < 500) return ''; } catch { /* the network: try again */ }
    await new Promise(res => setTimeout(res, 2000 * (i + 1)));
  }
  return '';
}
const osVersionId = () => ((fs.readFileSync('/etc/os-release', 'utf8').match(/^VERSION_ID="?([^"\n]*)/m) || [])[1] || '');

// the Tumbleweed ARM run (D91): one real move of the whole system to the live ports snapshot. The way back needs an older build
// kept from an earlier move, and a fresh container has none, so this run proves the first move: the plan against the repo's own
// files, the gate, a declined prompt that changes nothing, the hand-off and --resume, the receipt, and that the way back is
// honestly "none" for a first move.
async function tumbleweedArm() {
  const results = [];
  const check = (ok, what) => { results.push(ok); console.log(`\ne2e ${ok ? 'PASS' : 'FAIL'}: ${what}`); return ok; };
  const steward = 'node bin/steward.js';
  const gate = 3;
  const cur = osVersionId();
  const live = armLive(await getText(`${ARM_BASE}media.1/products`), await getText(`${ARM_BASE}repodata/repomd.xml`));
  console.log(`e2e: tumbleweed on arm; installed ${cur}; live ${live ? `${live.name} published ${live.published}` : 'unreadable'}`);
  if (!check(Boolean(live) && /^\d{8}$/.test(cur), 'the installed and the live snapshot were both read')) return results;
  if (live.name <= cur) { console.log(`e2e SKIP: the image (${cur}) is already at the live snapshot (${live.name}): nothing to move`); return results; }

  // the package list as zypper itself gives it, from a repo file and a cache of the test's own
  fs.mkdirSync('/tmp/e2e-zr', { recursive: true });
  fs.writeFileSync('/tmp/e2e-zr/tw.repo', `[tw-e2e]\nname=e2e\nenabled=1\nautorefresh=1\ngpgcheck=1\nbaseurl=${ARM_BASE}\n`);
  const lu = spawnSync('zypper', ['-n', '--gpg-auto-import-keys', '--cache-dir=/tmp/e2e-zc', '--reposd-dir=/tmp/e2e-zr', '--xmlout', 'list-updates'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout || '';
  const count = updateEntries(lu);
  console.log(`e2e: zypper list-updates offers ${count} package(s)`);

  // 1. the plan, one line, every value checked against the repo's own files
  const plan = sh(`DRY_RUN=1 ${steward} sc plan --plain`);
  const l = planLines(plan.out).find(x => x.name === 'tumbleweed');
  check(plan.code === 0 && Boolean(l), `sc plan ran and has the tumbleweed line (${l ? `${l.have} -> ${l.want}` : 'none'})`);
  check(!/manual zypper:/.test(plan.out), 'no "manual zypper" line');
  if (!l) return results;
  const days = Math.floor((Date.now() - Date.parse(live.published)) / 86400000);
  check(l.have === cur && l.want === live.name, `have ${l.have} is os-release's ${cur}; want ${l.want} is media.1/products' ${live.name}`);
  check(l.days !== null && Math.abs(l.days - days) <= 1, `${l.days}d old, ${l.from} (repomd says ${live.published}, ${days}d)`);
  check(l.act === (l.days >= gate ? 'take' : 'hold'), `${l.act} at ${l.days}d against the ${gate}-day gate`);

  // 2. a live snapshot younger than the gate is held and not moved; the move is then proven with the gate at 0 in a copy of the instance
  let inst = '';
  if (l.act === 'hold') {
    const up = sh(`${steward} sc upgrade`, 'y\n');
    check(!/sudo zypper/.test(up.out) && osVersionId() === cur, 'the held snapshot reached no sudo and moved nothing');
    sh('rm -rf /work/gate0 && cp -a /work/src/examples /work/gate0 && sed -i "s/^min_release_age_days = .*/min_release_age_days = 0/" /work/gate0/steward.toml');
    inst = 'STEWARD_INSTANCE=/work/gate0 ';
    console.log('e2e: the live snapshot is under the gate; the move runs with min_release_age_days = 0 in /work/gate0 (the default gate was checked above)');
    const p2 = planLines(sh(`DRY_RUN=1 ${inst}${steward} sc plan --plain`).out).find(x => x.name === 'tumbleweed');
    if (!check(Boolean(p2) && p2.act === 'take', `with the gate at 0 the plan takes it (${p2 ? p2.act : 'none'})`)) return results;
  }

  // 3. the prompt declined: asked at a terminal, answered no, nothing changes
  const no = await pty(`${inst}${steward} sc upgrade`, [{ expect: 'Apply this plan? [y/N]', send: 'n' }]);
  check(no.pending === 0 && osVersionId() === cur, `declined at the prompt (exit ${no.code}); os-release still ${osVersionId()}`);

  // 4. no terminal: handed over (exit 4, waiting on you); the handed-over line run as you would; --resume finishes it
  const hand = sh(`${inst}${steward} sc upgrade`, 'y\n');
  check(hand.code === 4, `sc upgrade with no terminal exited ${hand.code} (4: waiting on you)`);
  const r1 = receipts().pop();
  check(Boolean(r1 && r1.r.outcome === 'waiting-on-you'), `the receipt waits on you (${r1 ? r1.r.outcome : 'none'})`);
  const line = ((hand.out.match(/(sudo zypper [^\n]*dup [^\n]*)/) || [])[1] || '').trim();
  if (!check(Boolean(line) && /modifyrepo --disable --all/.test(line) && /addrepo/.test(line), `the handed-over line is the whole chain: ${line || 'not found'}`)) return results;
  const ran = await pty(`bash -c '${line.replace(/'/g, "'\\''")}'`);
  check([0, 106].includes(ran.code), `the handed-over line, run as you would, exited ${ran.code} (106: repos skipped, the install succeeded)`);
  const res = sh(`${inst}${steward} sc upgrade --resume`);
  const r2 = receipts().pop();
  check(res.code === 0 && Boolean(r2 && r2.r.outcome === 'done'), `sc upgrade --resume exited ${res.code}; the receipt says ${r2 ? r2.r.outcome : 'none'}`);
  check(osVersionId() === live.name, `os-release now says ${osVersionId()} (the live snapshot ${live.name})`);

  // 5. the receipt: every package the move changed, the kept copies, and an honest "no way back" for a first move
  const items = (r2 && r2.r.items) || [];
  check(items.length === count && items.every(i => i.name && i.have && i.want), `the receipt lists the ${items.length} packages the move changed (zypper offered ${count})`);
  const keptN = Object.keys((r2 && r2.r.kept) || {}).length;
  const st = process.env.XDG_STATE_HOME || path.join(process.env.HOME, '.local', 'state');
  const du = spawnSync('bash', ['-c', `du -sk ${st}/workstation-steward/kept 2>/dev/null | cut -f1`], { encoding: 'utf8' }).stdout.trim();
  console.log(`e2e: kept copies for ${keptN} package(s), ${du || '?'} KiB on disk (the size of a whole-snapshot move)`);
  check(keptN > 0, 'the new builds are kept, for the next move\'s way back');
  const back = (r2 && r2.r.back) || { items: [], none: [] };
  check(back.items.length === 0 && back.none.length > 0, `a first move has no way back, and says so for ${back.none.length} package(s)`);
  const rb = await pty(`${inst}${steward} sc rollback ${r2.p}`, [], [{ expect: /\[y\/N\] $/, send: 'n' }]);
  check(rb.code === 0 && osVersionId() === live.name && /nothing kept or still offered/.test(rb.out), `sc rollback says there is nothing to put back (exit ${rb.code}) and changes nothing`);
  return results;
}

const HIST = 'https://download.opensuse.org/history';
// twSeed(names, times, cur, now, gate) — {want, from}: want is the newest archived snapshot past the gate (names newest first,
// times their folders' publish times), as the steward's x86_64 source picks it; from is the archived snapshot root moves the
// image to first when the image can't make that move and come back (already at want or past it, or not in the archive, so
// no way back to it), else ''. null when no snapshot past the gate has an archived one before it
function twSeed(names, times, cur, now, gate) {
  const cutoff = now - gate * 864e5;
  const want = names.find(n => times[n] && Date.parse(times[n]) <= cutoff);
  if (!want) return null;
  if (cur < want && names.includes(cur)) return { want, from: '' };
  const from = names.find(n => n < want && times[n]);
  return from ? { want, from } : null;
}

// the Tumbleweed x86_64 run (D90): the whole system moves to the newest archived snapshot past the gate, and back. zypper.sh
// first moved the image to an archived snapshot below it when needed (twSeed), so the way back is in the archive. It proves
// the plan against the archive's own list and folder times, a declined prompt that changes nothing, the hand-off and
// --resume, and the rollback at a terminal: the same chain back to the snapshot from before
async function tumbleweedX86() {
  const results = [];
  const check = (ok, what) => { results.push(ok); console.log(`\ne2e ${ok ? 'PASS' : 'FAIL'}: ${what}`); return ok; };
  const steward = 'node bin/steward.js';
  const gate = 3;
  const { parseList, parseTable } = require('../../../lib/providers/tumbleweed.js');
  const cur = osVersionId();
  const names = parseList(await getText(`${HIST}/list`)), times = parseTable(await getText(`${HIST}/?jsontable`));
  const seed = twSeed(names, times, cur, Date.now(), gate);
  console.log(`e2e: tumbleweed on x86_64; installed ${cur}; archive ${names.length} snapshot(s), newest ${names[0] || 'none'}`);
  if (!check(Boolean(seed) && !seed.from, `the installed snapshot ${cur} is in the archive and below the newest past the gate (${seed ? seed.want : 'none'})`)) return results;
  const want = seed.want;

  // 1. the plan, one line, checked against the archive
  const plan = sh(`DRY_RUN=1 ${steward} sc plan --plain`);
  const l = planLines(plan.out).find(x => x.name === 'tumbleweed');
  check(plan.code === 0 && Boolean(l), `sc plan ran and has the tumbleweed line (${l ? `${l.have} -> ${l.want}` : 'none'})`);
  if (!l) return results;
  const days = Math.floor((Date.now() - Date.parse(times[want])) / 86400000);
  check(l.have === cur && l.want === want, `have ${l.have} is os-release's ${cur}; want ${l.want} is the archive's newest past the gate, ${want}`);
  check(l.days !== null && Math.abs(l.days - days) <= 1 && l.act === 'take', `${l.act} at ${l.days}d, ${l.from} (the folder says ${times[want]}, ${days}d)`);

  // 2. the prompt declined: asked at a terminal, answered no, nothing changes
  const no = await pty(`${steward} sc upgrade`, [{ expect: 'Apply this plan? [y/N]', send: 'n' }]);
  check(no.pending === 0 && osVersionId() === cur, `declined at the prompt (exit ${no.code}); os-release still ${osVersionId()}`);

  // 3. no terminal: handed over (exit 4); the handed-over line run as you would; --resume finishes it
  const hand = sh(`${steward} sc upgrade`, 'y\n');
  check(hand.code === 4, `sc upgrade with no terminal exited ${hand.code} (4: waiting on you)`);
  const line = ((hand.out.match(/(sudo zypper [^\n]*dup [^\n]*)/) || [])[1] || '').trim();
  if (!check(Boolean(line) && new RegExp(`history/${want}/tumbleweed/repo/oss/`).test(line) && /--allow-downgrade/.test(line), `the handed-over line is the whole chain to ${want}: ${line || 'not found'}`)) return results;
  const ran = await pty(`bash -c '${line.replace(/'/g, "'\\''")}'`);
  check([0, 106].includes(ran.code), `the handed-over line, run as you would, exited ${ran.code} (106: repos skipped, the install succeeded)`);
  const res = sh(`${steward} sc upgrade --resume`);
  const r2 = receipts().pop();
  check(res.code === 0 && Boolean(r2 && r2.r.outcome === 'done'), `sc upgrade --resume exited ${res.code}; the receipt says ${r2 ? r2.r.outcome : 'none'}`);
  if (!check(osVersionId() === want, `os-release now says ${osVersionId()} (${want})`)) return results;

  // 4. the way back at a terminal: the same chain to the snapshot from before, which the archive still lists
  const back = await pty(`${steward} sc rollback ${r2.p}`, [], [{ expect: /\[y\/N\] $/, send: 'y' }]);
  check(back.code === 0 && new RegExp(`history/${cur}/tumbleweed/repo/oss/`).test(back.out), `sc rollback exited ${back.code}, by the chain to ${cur}`);
  check(osVersionId() === cur, `os-release is back at ${osVersionId()} (${cur})`);
  return results;
}

// trustSeedMain(family) — for trust.sh, as root: a [[distrusted_root]] for host.toml when the engine's own distrusted roots
// aren't in this image's bundle (Debian, Ubuntu, Fedora 44 and Leap 16.0 at step 0, 2026-12-01): the bundle's first root,
// named as a stand-in; nothing when one of the engine's is there (Tumbleweed's emSign ECC Root CA - G3)
function trustSeedMain(family) {
  const T = require('../../../lib/providers/trust.js');
  const { X509Certificate } = require('crypto');
  const bundle = T.systemBundle({ family });
  if (!bundle) { console.error(`ERROR trust-seed: no system bundle for ${family}`); process.exitCode = 1; return; }
  const defaults = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'supply-chain', 'host-defaults.toml'), 'utf8');
  const shipped = [...defaults.matchAll(/sha256 = "([0-9A-Fa-f]{64})"/g)].map(m => m[1]);
  const hit = shipped.find(sha => T.pemHas(bundle, sha));
  if (hit) { console.error(`trust-seed: the engine's own distrusted root ${hit} is in ${bundle}; no stand-in`); return; }
  const first = T.pems(bundle)[0];
  const c = new X509Certificate(first);
  const cn = (c.subject.match(/CN=([^\n]+)/) || [])[1] || 'first root';
  console.error(`trust-seed: none of the engine's distrusted roots is in ${bundle}; the stand-in is its first root, ${cn}`);
  console.log(`\n[[distrusted_root]]\nname = "e2e stand-in: ${cn.replace(/"/g, '')}"\nsha256 = "${c.fingerprint256.replace(/:/g, '')}"\nreason = "e2e stand-in"\nsource = "test/containers/e2e/trust.sh"\nsince = "${new Date().toISOString().slice(0, 10)}"`);
}

// trust(family) — the trust store's block of a distrusted root (parity 2.1, D101), against the image's real bundle and
// the family's own tool, as the steward user with sudo allowed only the block's commands (trust.sh):
//   1. `sc plan` takes it at once, naming distrusted_root; `sc audit` calls it an action, pointing at sc upgrade
//   2. with no terminal the block is handed over (exit 4, the receipt waiting on you); the handed-over line run as you
//      would; --resume reads the bundle again and finishes the receipt (done); the root is gone from the bundle, and the
//      audit now says it is not there
//   3. the way back at a terminal (sudo, no password here): the root is back in the bundle
// The block and its way back run through lib/roothandoff.js, as `sc upgrade` and `sc rollback` do, for the trust source
// alone, so the image's own pending package updates don't join the run.
async function trust(family) {
  const results = [];
  const check = (ok, what) => { results.push(ok); console.log(`\ne2e ${ok ? 'PASS' : 'FAIL'}: ${what}`); return ok; };
  const steward = 'node bin/steward.js';
  const T = require('../../../lib/providers/trust.js');
  const RH = require('../../../lib/roothandoff.js');
  const ctx = require('../../../supply-chain/bin/audit.js').context();
  const bundle = T.systemBundle(ctx);
  const roots = ctx.policy.distrusted_root.filter(r => bundle && T.pemHas(bundle, r.sha256));
  if (!check(ctx.family === family && roots.length >= 1, `family ${ctx.family}; ${roots.length} distrusted root(s) in ${bundle}: ${roots.map(r => r.name).join(', ')}`)) return results;
  const r0 = roots[0];

  // 1. the plan and the audit
  const plan = sh(`DRY_RUN=1 ${steward} sc plan --plain`);
  const take = new RegExp(`^\\s*take\\s+${r0.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} trusted -> distrusted \\(distrusted_root: `, 'm');
  check(plan.code === 0 && take.test(plan.out), `sc plan takes ${r0.name} at once, naming distrusted_root`);
  const audit = sh(`${steward} sc audit`);
  check(audit.out.includes(`trust: ${r0.name} is in the system bundle ${bundle}: steward sc upgrade blocks it`), 'sc audit: an action, pointing at sc upgrade');

  // 2. handed over, run as you would, then --resume
  const items = await T.source.outdated(ctx);
  const said = [];
  const code = await RH.upgrade(ctx, T.source, items, { tty: false, print: l => { said.push(l); console.log(l); } });
  check(code === 4, `no terminal: handed over (exit ${code}; 4 is waiting on you)`);
  const line = (said.find(l => /^\s+sudo /.test(l)) || '').trim();
  const rebuild = { debian: 'sudo update-ca-certificates --fresh', rhel: 'sudo update-ca-trust extract', suse: 'sudo update-ca-certificates' }[family];
  if (!check(line.endsWith(rebuild), `the handed-over line ends with the family's own rebuild: ${line || 'not found'}`)) return results;
  const ran = sh(line);
  check(ran.code === 0, `the handed-over line, run as you would, exited ${ran.code}`);
  check(!T.pemHas(bundle, r0.sha256), `${r0.name} is gone from ${bundle}`);
  const res = await RH.resume(ctx, { print: l => console.log(l), source: T.source });
  const rp = receipts().filter(x => x.r.source === 'trust').pop();
  check(res === 0 && Boolean(rp && rp.r.outcome === 'done'), `--resume exited ${res}; the receipt says ${rp ? rp.r.outcome : 'none'}`);
  const after = sh(`${steward} sc audit`);
  check(after.out.includes(`not in the system bundle ${bundle}`) && !after.out.includes(`trust: ${r0.name} is in the system bundle`), 'sc audit: not in the system bundle any more');

  // 3. the way back at a terminal
  if (!rp) return results;
  const back = await RH.rollback(ctx, T.source, rp.p, { tty: true, print: l => console.log(l), ask: async () => true });
  check(back === 0 && T.pemHas(bundle, r0.sha256), `the way back exited ${back}; ${r0.name} is in the bundle again`);
  return results;
}

// twSeedMain() — for zypper.sh, as root: print the snapshot to move the image to first, or nothing; exit 1 when no run can be made
async function twSeedMain() {
  const { parseList, parseTable } = require('../../../lib/providers/tumbleweed.js');
  const s = twSeed(parseList(await getText(`${HIST}/list`)), parseTable(await getText(`${HIST}/?jsontable`)), osVersionId(), Date.now(), 3);
  if (!s) { console.error('ERROR tw-seed: the archive is unreadable, or has no snapshot past the gate with one before it'); process.exitCode = 1; return; }
  console.error(`tw-seed: the move under test is to ${s.want}${s.from ? `; start from ${s.from}` : `; the image's ${osVersionId()} can make it`}`);
  if (s.from) console.log(s.from);
}

module.exports = { responder, planLines, patchIssued, armLive, updateEntries, zypperKind, twSeed };

if (require.main === module) {
  const [kind, distro] = process.argv.slice(2);
  (kind === 'tw-seed' ? twSeedMain().then(() => null) : kind === 'trust-seed' ? Promise.resolve(trustSeedMain(distro)).then(() => null) : kind === 'trust' ? trust(distro) : kind === 'apt' ? apt(distro) : kind === 'dnf' ? dnf() : kind === 'zypper' ? (distro === 'tumbleweed-arm' ? tumbleweedArm() : distro === 'tumbleweed' ? tumbleweedX86() : zypper()) : Promise.reject(new Error(`no e2e for ${kind}`))).then(results => {
    if (results === null) return; // tw-seed prints only its answer
    const pass = results.filter(Boolean).length;
    console.log(`\nℹ tests ${results.length}\nℹ pass ${pass}\nℹ fail ${results.length - pass}`);
    process.exitCode = results.length && pass === results.length ? 0 : 1;
  }).catch(e => { console.error(`ERROR ${e.message}`); process.exitCode = 1; });
}
