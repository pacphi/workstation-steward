// The package sources (parity 0.2): every provider and kind of package (Homebrew formulae and casks; apt; dnf; zypper
// on Leap) is one object with one contract, so the audit (supply-chain/checks/) and the plan (supply-chain/bin/upgrade.js)
// judge a package the same way, here. mise is not a source: it applies the release-age gate itself and keeps its own
// path (bin/upgrade-tool, node-patch, the tools AI tooling owns).
//   source: { id, check (the audit check's id), provider (what "<provider> not found" names), title (the plan's
//             section), noun (the plan's count), tag (the audit's line prefix), platforms, families (D63; null: any),
//             gateMode ('per-package' | 'snapshot', D-a), exceptionKind (host.toml security_exception kind, or null),
//             exceptionVersion(want) (the version an exception names), needsRoot (D-b revised: through
//             lib/roothandoff.js, which also needs installed(ctx, names), offered(ctx, name) and rollbackCmd(items)),
//             securityPocket(item) (optional: the pocket, or advisory, that lets a version skip the gate, or ''; pocketWhy
//             names it in the plan, 'security pocket' by default), readOnly (optional: the PR that brings its upgrade;
//             until then the plan names the sudo line and apply refuses it, dnf 1a), rootRefresh
//             (optional {cmd, args}: run as root before the upgrade or rollback, apt-get update),
//             heldEta (the audit's held line says when it is eligible), back (the way back when its upgrade fails),
//             alwaysCurrent (optional: a package named in host.toml always_current is never held, parity 2.4),
//             itemFields (optional: an item's fields beyond name, have and want that the plan, the root receipt and its
//             way back keep, for upgradeCmd and rollbackCmd: the trust store's, parity 2.1),
//             async available(ctx), refresh() → {cmd, args} | null, async outdated(ctx) → [{name, have, want, auto}],
//             async releaseDate(ctx, name, want) → ISO date | '', async manual(ctx) → [line],
//             upgradeCmd(names, or for needsRoot items [{name, want}]) → {cmd, args} }
const PL = require('../platform.js');
const brew = require('./brew.js');
const apt = require('./apt.js');
const dnf = require('./dnf.js');
const zypper = require('./zypper.js');
const tumbleweed = require('./tumbleweed.js');
const tumbleweedArm = require('./tumbleweed-arm.js');
const trust = require('./trust.js');

const DAY = 86400e3;
// every source, in the order the plan and the audit show them (the trust store last: not a package, parity 2.1)
const ALL = [brew.formula, brew.cask, apt.source, dnf.source, zypper.source, tumbleweed.source, tumbleweedArm.source, trust.source];

// ageDays(iso, now) — whole days since iso, or -1 when it doesn't parse (bash age_days)
const ageDays = (iso, now) => { const t = Date.parse(iso); return iso && !Number.isNaN(t) ? Math.floor((now - t) / DAY) : -1; };

// securityException(ctx, kind, name, version) — the advisory of an unexpired security_exception for that version
const securityException = (ctx, kind, name, version) => {
  const e = (ctx.policy.security_exception || []).find(x => x.kind === kind && x.name === name && x.version === version && x.expires >= ctx.today);
  return e ? e.advisory : '';
};

// holdOf(ctx, kind, name) — why an unexpired host.toml [[hold]] keeps that tool where it is (D93), or '' when none does.
// A hold beats the gate and a security exception: it is the owner's own word on one named tool, and it expires
const holdOf = (ctx, kind, name) => {
  const e = ((ctx.policy && ctx.policy.hold) || []).find(x => x.kind === kind && x.name === name && x.expires >= ctx.today);
  return e ? `held by you until ${e.expires}: ${e.why}` : '';
};

// sources(ctx) — the sources whose platforms and families hold here (ctx.sources stands in for ALL in tests)
const sources = ctx => (ctx.sources || ALL).filter(s => PL.applies(s, ctx.platform, ctx.family === undefined ? null : ctx.family));

// byId(id, list) — a source by its id, or null
const byId = (id, list = ALL) => list.find(s => s.id === id) || null;

// alwaysCurrent(ctx, source, name) — whether this source honours always_current and the policy names the package: a browser,
// whose nearly every release carries security fixes, is never held by the gate (parity 2.4). Only the package itself:
// its dependencies wait out the gate as usual
const alwaysCurrent = (ctx, source, name) => !!source.alwaysCurrent && ((ctx.policy && ctx.policy.always_current) || []).includes(name);

// judge(ctx, source, item) — {verdict: 'take' | 'hold', age, exception, held?, pocket?, always?}: a host.toml [[hold]] on the tool holds it (D93); otherwise a package named in always_current
// (parity 2.4), an unexpired security exception for the
// version, or a version from the source's security pocket (apt, parity 1b), is taken whatever its age; otherwise it is taken once it is at least the release-age gate's days old, and held before
// that or when its date is unknown (age -1)
/** @param {any} ctx @param {any} source @param {{ name: string, have?: string, want: string, auto?: boolean, suite?: string }} item */
async function judge(ctx, source, item) {
  const { name, want } = item;
  // a source's releaseDate gives an ISO date, or {date, from} when how the date is known is worth saying (apt, parity 1a)
  const rd = await source.releaseDate(ctx, name, want);
  const { date, from } = rd && typeof rd === 'object' ? rd : { date: rd, from: '' };
  const age = ageDays(date, ctx.now);
  const exception = source.exceptionKind ? securityException(ctx, source.exceptionKind, name, source.exceptionVersion ? source.exceptionVersion(want) : want) : '';
  const pocket = source.securityPocket ? source.securityPocket(item) : '';
  // a hold names its tool by the same kind an exception does; casks have no exceptions but can be held
  const holdKind = source.exceptionKind || (source.id === 'brew-cask' ? 'cask' : '');
  const held = holdKind ? holdOf(ctx, holdKind, name) : '';
  const always = !held && alwaysCurrent(ctx, source, name);
  const verdict = !held && (always || exception || pocket || age >= ctx.cfg.policy.min_release_age_days) ? 'take' : 'hold';
  return { verdict, age, exception: held ? '' : exception, ...(held ? { held } : {}), ...(from ? { from } : {}), ...(pocket ? { pocket } : {}), ...(always ? { always: true } : {}) };
}

module.exports = { ALL, sources, byId, judge, ageDays, securityException, holdOf, alwaysCurrent };
