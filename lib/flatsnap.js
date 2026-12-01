// Flatpak and Snap for the audit (parity 2.2's second part, D103): report only (owner's D2, 2026-12-01). Both update
// their apps themselves, outside the steward: snapd refreshes every snap up to four times a day, and a software centre
// (GNOME Software, KDE Discover) or `flatpak update` takes Flatpak's. So the steward never upgrades or holds them; it
// says what is waiting, how old each update is against the gate, and which ones are browsers, never held.
// Read as you, nothing changed. The commands and their output were read on GitHub's Ubuntu 26.04 runner (2026-12-01,
// snapd 2.78, Flatpak 1.16.6; e2e.yml's apps run):
//   - Flatpak: `flatpak remote-ls --user|--system --updates --app --columns=application,branch,origin,commit` (tab-separated;
//     its version column is empty for an update), then `flatpak remote-info --user|--system <origin> <app>//<branch>`,
//     whose `Date:` is the update's commit time ("2026-11-13 20:36:06 +0000"); `flatpak list --app
//     --columns=application,version,branch,installation` for what you have
//   - Snap: `snap refresh --list` (a table: Name Version Rev Size Publisher Notes; "All snaps up to date." when none),
//     `snap list` for the version you have and the channel you track, and `snap info <name>`, whose channel lines
//     ("22/stable:  22.23.5  2026-11-16 (12297) 43.4MB classic") date the revision that channel offers;
//     `snap refresh --time` for snapd's own timer and any hold
// App folders inside them (/snap/<name>/current and a Flatpak app's files/) are read for Electron by lib/linuxapps.js.
const ageOf = (now, date) => (date ? Math.floor((new Date(now).getTime() - new Date(date).getTime()) / 86400e3) : -1);

// table(text) — rows of a whitespace-aligned table with a header (snap list, snap refresh --list): [{Name, Version, …}]
function table(text) {
  const lines = String(text).split('\n').filter(l => l.trim());
  if (lines.length < 2 || !/^Name\s/.test(lines[0])) return [];
  const head = lines[0].trim().split(/\s+/);
  return lines.slice(1).map(l => { const f = l.trim().split(/\s+/); return Object.fromEntries(head.map((h, i) => [h, f[i] || ''])); });
}

// snapChannel(info, channel) — {version, date, rev} of the channel's line in `snap info`, or null; a `^` (the channel
// follows the one above it) takes that one's line
function snapChannel(info, channel) {
  let last = null;
  const want = channel.includes('/') ? channel : `latest/${channel}`;
  for (const l of String(info).split('\n')) {
    const m = l.match(/^\s{2}([\w.-]+\/[\w./-]+):\s+(.*)$/);
    if (!m) continue;
    const rest = m[2].trim(), d = rest.match(/^(\S+)\s+(\d{4}-\d{2}-\d{2})\s+\((\d+)\)/);
    const here = d ? { version: d[1], date: d[2], rev: d[3] } : rest === '^' ? last : null;
    if (m[1] === want) return here;
    last = here;
  }
  return null;
}

// snapTime(text) — snapd's refresh timer and hold, from `snap refresh --time`
function snapTime(text) {
  const get = k => (String(text).match(new RegExp(`^${k}:\\s*(.+)$`, 'm')) || [])[1] || '';
  return { timer: get('timer'), hold: get('hold') };
}

// snaps(ctx) — {available, pending: [{name, have, want, channel, date}], timer, hold, why}
async function snaps(ctx) {
  const none = { timer: '', hold: '', why: '' };
  if (!(await ctx.run('sh', ['-c', 'command -v snap'])).stdout.trim()) return { ...none, available: false, pending: [] };
  const r = await ctx.run('snap', ['refresh', '--list']);
  if (r.status !== 0) return { ...none, available: true, pending: [], why: `snap refresh --list failed (exit ${r.status}): ${String(r.stderr || '').trim().split('\n')[0] || 'no reason given'}` };
  const mine = new Map(table((await ctx.run('snap', ['list'])).stdout).map(s => [s.Name, s]));
  const pending = [];
  for (const s of table(r.stdout)) {
    const have = mine.get(s.Name) || {}, channel = have.Tracking || 'latest/stable';
    const ch = snapChannel((await ctx.run('snap', ['info', s.Name])).stdout, channel);
    pending.push({ name: s.Name, have: have.Version || '?', want: s.Version, channel, date: ch && ch.rev === s.Rev ? ch.date : '' });
  }
  const t = snapTime((await ctx.run('snap', ['refresh', '--time'])).stdout);
  return { ...none, available: true, pending, ...t };
}

// flatpaks(ctx) — {available, pending: [{name, have, branch, origin, installation, date}], why}
async function flatpaks(ctx) {
  if (!(await ctx.run('sh', ['-c', 'command -v flatpak'])).stdout.trim()) return { available: false, pending: [] };
  const have = new Map();
  for (const l of (await ctx.run('flatpak', ['list', '--app', '--columns=application,version,branch,installation'])).stdout.split('\n')) {
    const [app, version, branch, inst] = l.split('\t');
    if (app) have.set(`${inst}:${app}//${branch}`, version);
  }
  const pending = [], why = [];
  for (const inst of ['user', 'system']) {
    const r = await ctx.run('flatpak', ['remote-ls', `--${inst}`, '--updates', '--app', '--columns=application,branch,origin,commit']);
    if (r.status !== 0) { if (String(r.stderr || '').trim()) why.push(`${inst}: ${String(r.stderr).trim().split('\n')[0]}`); continue; }
    for (const l of r.stdout.split('\n')) {
      const [app, branch, origin] = l.split('\t');
      if (!app || !origin) continue;
      const info = await ctx.run('flatpak', ['remote-info', `--${inst}`, origin, `${app}//${branch}`]);
      const date = ((info.stdout || '').match(/^\s*Date:\s*(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})/m) || []);
      pending.push({ name: app, have: have.get(`${inst}:${app}//${branch}`) || '', branch, origin, installation: inst,
        date: date[1] ? `${date[1]}T${date[2]}${date[3]}:${date[4]}` : '' });
    }
  }
  return { available: true, pending, why: why.join('; ') };
}

// report(ctx, out, minAge) — the audit's lines: each waiting update with its age against the gate; past the gate an
// action (yours to take, with the command), younger held, a browser (always_current) an action at once
async function report(ctx, out, minAge) {
  const always = new Set(ctx.policy.always_current || []);
  const say = (kind, u, cmd) => {
    const age = ageOf(ctx.now, u.date), when = age < 0 ? 'publish date unknown' : `published ${String(u.date).slice(0, 10)}, ${age}d old`;
    const what = `${kind}: ${u.name}${u.have ? ` ${u.have}` : ''} -> ${u.want || 'an update'} (${when})`;
    if (always.has(u.name)) out.action(`${what}; a browser, never held: ${cmd}`, { fix: cmd, name: u.name, have: u.have, want: u.want, age });
    else if (age >= minAge) out.action(`${what}, past the ${minAge}-day wait: ${cmd}`, { fix: cmd, name: u.name, have: u.have, want: u.want, age });
    else out.held(`${what}: inside the ${minAge}-day wait${age < 0 ? '' : `, eligible in ${minAge - age}d`}; ${kind === 'snap' ? 'snapd may take it before then' : 'wait before you update it'}`, { name: u.name, have: u.have, want: u.want, age, note: kind });
  };
  const f = await flatpaks(ctx);
  if (f.available) {
    for (const u of f.pending) say('flatpak', { ...u, want: '' }, `flatpak update --${u.installation} ${u.name}`);
    if (f.why) out.note(`Flatpak: not fully checked: ${f.why}`);
    if (!f.pending.length && !f.why) out.ok('Flatpak: no app updates waiting');
    out.note('Flatpak updates come from `flatpak update` or your software centre, not the steward: it reports them against the wait and never holds them (owner\'s D2)');
  }
  const s = await snaps(ctx);
  if (s.available) {
    for (const u of s.pending) say('snap', u, `sudo snap refresh ${u.name}`);
    if (s.why) out.note(`Snap: not checked: ${s.why}`);
    else if (!s.pending.length) out.ok('Snap: no refreshes waiting');
    out.note(`Snap refreshes itself (snapd's timer ${s.timer || 'unknown'}${s.hold ? `; hold: ${s.hold}` : ''}), so the wait doesn't apply to snaps: the steward reports them and never holds them (owner's D2)`);
  }
  if (!f.available && !s.available) out.line('no Flatpak or Snap here');
}

module.exports = { table, snapChannel, snapTime, snaps, flatpaks, report };
