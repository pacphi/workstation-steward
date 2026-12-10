#!/usr/bin/env node
// Brain's Codex plugin follows the mise pin (D111): what the [[updater]] brain-codex (supply-chain/host-defaults.toml) runs,
// through `steward sc upgrade`, which backs up ~/.codex/config.toml and Codex's cached copy first and writes the receipt.
//   --installed        the version the plugin is at, as Codex holds it: the LOWER of the marketplace folder it reads and its
//                      cached copy (0.0.0 when either is missing), so a half-moved plugin counts as behind
//   --apply <version>  move both to the pinned package, then put D55 back:
//                        1. `codex plugin marketplace remove`, then `add <the pinned package folder>`: Codex reads the plugin
//                           from mise's own install, nothing is copied. Codex records the folder's real path, so the entry
//                           names the version and is re-pointed on every pin move
//                        2. `codex plugin add ruvnet-brain@ruvnet-brain`: Codex replaces its cached copy
//                        3. `codex plugin add` turns the plugin ON for every project; the user-level flag goes back to false
//                           (D55: a project's own .codex/config.toml turns it on) and no user-level server block may exist
//                      Hooks stay held until the owner accepts them in Codex: the steward never gives that trust. If a step
//                      fails after the marketplace was removed, the old one is added back, and the run stops.
//   --status           the pieces and the hook-trust count, read-only
// Never runs Brain's installer, `npx`, or `codex plugin list` (which may refresh a large remote catalog).
const fs = require('fs');
const path = require('path');
const C = require('../../lib/config.js');
const B = require('../../lib/braincodex.js');

const codexHome = C.untilde(C.load().values.paths.codex_home);
const CONFIG = path.join(codexHome, 'config.toml');
const say = s => console.log(s);
const fail = s => { console.error(`ERROR brain-codex: ${s}`); return 1; };

// codex(args) — {ok, json, text}: the `codex` on PATH, with CODEX_HOME set to the configured Codex home
function codex(args, run = B.defaultRun) {
  const r = run('codex', args, { env: { CODEX_HOME: codexHome } });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* not JSON */ }
  return { ok: r.status === 0, json, text: `${r.stdout}${r.stderr}`.trim().split('\n').slice(-3).join(' | ') };
}
const rows = j => (Array.isArray(j) ? j : Array.isArray(j && j.marketplaces) ? j.marketplaces : []);

function installed() {
  const i = B.installed(codexHome);
  say(i.oldest || '0.0.0');
  return 0;
}

function status() {
  const i = B.installed(codexHome);
  say(`marketplace ${B.marketplaceSource(codexHome) || '(none)'}: ${i.marketplace || 'no plugin'}`);
  say(`cache       ${i.cache || '(none)'}`);
  say(`user-level plugin flag: ${B.pluginEnabled(codexHome)}; user-level server block: ${B.userServer(codexHome)}`);
  const pin = (B.defaultRun('mise', ['current', 'npm:ruvnet-brain']).stdout.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/) || [])[0];
  const pkg = pin && B.packageDir(pin);
  const t = pkg && B.hookTrust(codexHome, pkg);
  if (t) say(`hooks: ${t.trusted} match what you accepted, ${t.held} changed, ${t.untrusted} new (of ${t.total})`);
  return 0;
}

function apply(version) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version || '')) return fail('usage: --apply <version>');
  const pkg = B.packageDir(version);
  if (!pkg) return fail(`mise has no npm:ruvnet-brain@${version} install with a Codex plugin of that version; nothing was changed`);
  const want = B.real(pkg);
  const cur = fs.existsSync(CONFIG) ? fs.readFileSync(CONFIG, 'utf8') : null;
  if (cur === null) return fail(`${CONFIG} doesn't exist; nothing was changed`);
  const oldSource = B.marketplaceSource(codexHome);

  const list = codex(['plugin', 'marketplace', 'list', '--json']);
  if (!list.ok) return fail(`codex plugin marketplace list failed (${list.text}); nothing was changed`);
  const known = rows(list.json).some(m => m && m.name === B.MARKET);
  say(`==> Codex marketplace "${B.MARKET}" -> ${want}`);
  if (known) {
    const rm = codex(['plugin', 'marketplace', 'remove', B.MARKET, '--json']);
    if (!rm.ok) return fail(`codex plugin marketplace remove failed (${rm.text}); nothing was changed`);
  }
  const back = why => {
    // the marketplace was removed or replaced: put the old one back so the plugin still resolves
    if (oldSource && fs.existsSync(oldSource)) {
      codex(['plugin', 'marketplace', 'remove', B.MARKET, '--json']);
      const a = codex(['plugin', 'marketplace', 'add', oldSource, '--json']);
      say(`  the previous marketplace ${oldSource} was ${a.ok ? 'added back' : `NOT added back (${a.text}); restore ~/.codex/config.toml from the backup`}`);
    }
    return fail(`${why}; the receipt names the backup, \`steward sc rollback <receipt>\` restores it`);
  };
  const add = codex(['plugin', 'marketplace', 'add', pkg, '--json']);
  if (!add.ok) return back(`codex plugin marketplace add ${pkg} failed (${add.text})`);
  const root = add.json && add.json.installedRoot;
  if (!root || B.real(root) !== want) return back(`Codex recorded ${root || 'no folder'}, not ${want}`);

  say(`==> Codex plugin ${B.PLUGIN} -> ${version}`);
  const pa = codex(['plugin', 'add', B.PLUGIN, '--json']);
  if (!pa.ok) return back(`codex plugin add ${B.PLUGIN} failed (${pa.text})`);
  if (!pa.json || pa.json.version !== version) return back(`Codex installed ${pa.json && pa.json.version ? pa.json.version : 'an unknown version'}, not ${version}`);

  // D55: codex plugin add turns the plugin on for every project. Put the user-level flag back to false
  let text = fs.readFileSync(CONFIG, 'utf8');
  if (B.pluginEnabled(codexHome) === true) {
    const next = B.setEnabled(text, ['plugins', B.PLUGIN], false);
    if (next === text) return fail(`couldn't turn ${B.PLUGIN} back off in ${CONFIG}; set enabled = false by hand (D55)`);
    const tmp = `${CONFIG}.brain-codex-${process.pid}`;
    fs.writeFileSync(tmp, next, { mode: fs.statSync(CONFIG).mode });
    fs.renameSync(tmp, CONFIG);
    text = next;
    say(`  ${B.PLUGIN} is off at user level again (D55); each project's own .codex/config.toml turns it on`);
  }
  if (B.pluginEnabled(codexHome) === true) return fail(`${B.PLUGIN} is still on at user level (D55)`);
  if (B.userServer(codexHome)) return fail('~/.codex/config.toml now has a [mcp_servers.ruvnet-brain] block, which loads Brain in every Codex session (D55); remove it (the backup has the file as it was)');

  const i = B.installed(codexHome);
  if (i.oldest !== version) return fail(`Codex now holds Brain ${i.marketplace || 'no marketplace'} / cache ${i.cache || 'none'}, not ${version}`);
  say(`brain-codex ok: Codex plugin ${version} from ${want}`);
  const t = B.hookTrust(codexHome, pkg);
  if (t && (t.held || t.untrusted)) say(`NEXT (yours, in Codex): ${t.held + t.untrusted} of ${t.total} Brain hooks wait for your review. Start Codex in a project that has Brain and accept them at the "Hooks need review" prompt; the steward never accepts hooks for you.`);
  else if (t) say(`all ${t.total} Brain hooks match what you accepted.`);
  else say('Open Codex in a project that has Brain: if it asks to review hooks, accept them (the steward never does).');
  return 0;
}

module.exports = { apply, installed, status };

if (require.main === module) {
  const [mode, arg] = process.argv.slice(2);
  const code = mode === '--installed' ? installed() : mode === '--apply' ? apply(arg) : mode === '--status' ? status() : (console.error('usage: brain-codex.js --installed | --apply <version> | --status'), 2);
  process.exitCode = code;
}
