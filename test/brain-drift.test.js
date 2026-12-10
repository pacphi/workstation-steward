// RuvNet Brain health checks in `steward ai drift` (lib/brain.js, D55, D110): offline KB/signature/plugin checks
// and D55-aware interpretation of `ruvnet-brain --doctor --json`. Throwaway HOME and stubbed binaries; no network.
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const Brain = require('../lib/brain.js');

const REPO = path.join(__dirname, '..');
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-brain-drift-')));
let seq = 0;

/** @param {Record<string, string>} files */
function makeHome(files = {}) {
  const h = path.join(ROOT, `home-${seq++}`);
  fs.mkdirSync(h, { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(h, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  }
  return h;
}

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

test('brain: medianStoreDate computes the middle store build date across stores map or array', () => {
  const m = Brain.medianStoreDate({
    stores: {
      a: { builtUtc: '2026-08-20T17:00:00.000Z' },
      b: { builtUtc: '2026-09-29T05:00:00.000Z' },
      c: { builtUtc: '2026-11-12T05:00:00.000Z' },
    },
  });
  assert.deepEqual(m && { iso: m.iso, count: m.count }, { iso: '2026-09-29', count: 3 });
  assert.equal(Brain.medianStoreDate({ stores: {} }), null);
});

test('brain: kbInfo reports both corpus builtUtc and median store date when present, and falls back to mtime on minimal SOURCE.json', () => {
  const h = makeHome({
    'full/SOURCE.json': JSON.stringify({
      builtUtc: '2026-12-09T16:39:24.811Z',
      releaseTag: 'v5.5.7',
      stores: {
        a: { builtUtc: '2026-08-20T00:00:00Z' },
        b: { builtUtc: '2026-09-29T00:00:00Z' },
        c: { builtUtc: '2026-11-12T00:00:00Z' },
      },
    }),
    'minimal/SOURCE.json': JSON.stringify({ brainVersion: '5.5.7' }),
  });
  const full = Brain.kbInfo(path.join(h, 'full/SOURCE.json'));
  assert.ok(full);
  assert.match(full.msg, /^knowledge base last updated 2026-12-09 \(corpus v5\.5\.7, median store 2026-09-29 across 3 stores; steward sc upgrade/);
  const min = Brain.kbInfo(path.join(h, 'minimal/SOURCE.json'));
  assert.ok(min);
  assert.match(min.msg, /^knowledge base last updated \d{4}-\d{2}-\d{2} \(steward sc upgrade keeps it current: \[\[updater\]\] brain-kb, after brain-spine moves the hooks\)$/);
});

test('brain: offlineChecks verifies signature, flags mismatched signature / stale host-convergence / stale Claude plugin records', () => {
  const cov = '{"stores":211}\n';
  const covSha = sha256(cov);

  // Clean machine
  const good = makeHome({
    '.cache/ruvnet-brain/kb/SOURCE.json': JSON.stringify({ builtUtc: '2026-12-09T16:39:00Z', releaseTag: 'v5.5.7' }),
    '.cache/ruvnet-brain/kb/COVERAGE.json': cov,
    '.cache/ruvnet-brain/knowledge-signature.json': JSON.stringify({
      releaseTag: 'v5.5.7',
      verifiedAt: '2026-12-10T17:52:00Z',
      bundleSha256: 'a'.repeat(64),
      coverageSha256: covSha,
    }),
    '.claude/plugins/installed_plugins.json': JSON.stringify({
      plugins: {
        'ruvnet-brain@ruvnet-brain': [
          { scope: 'user', version: '5.5.7' },
          { scope: 'project', projectPath: '/tmp/p', version: '5.5.7' },
        ],
      },
    }),
  });
  const okRes = Brain.offlineChecks({
    kbSourcePath: path.join(good, '.cache/ruvnet-brain/kb/SOURCE.json'),
    claudeDir: path.join(good, '.claude'),
    miseVersion: '5.5.7',
  });
  assert.equal(okRes.lines.some(l => l.level === 'DRIFT'), false, JSON.stringify(okRes.lines));
  assert.ok(okRes.lines.some(l => l.level === 'ok' && /knowledge signature verified/.test(l.msg)));
  assert.ok(okRes.lines.some(l => l.level === 'ok' && /5\.5\.7 across 2 scope/.test(l.msg)));
  assert.equal(okRes.coveredIds.size, 0, 'ok checks do not suppress other doctor failures');

  // Drifted machine
  const bad = makeHome({
    '.cache/ruvnet-brain/kb/SOURCE.json': JSON.stringify({ builtUtc: '2026-12-09T16:39:00Z', releaseTag: 'v5.5.7' }),
    '.cache/ruvnet-brain/kb/COVERAGE.json': cov,
    '.cache/ruvnet-brain/knowledge-signature.json': JSON.stringify({
      releaseTag: 'v4.7.28',
      bundleSha256: 'b'.repeat(64),
      coverageSha256: 'c'.repeat(64),
    }),
    '.cache/ruvnet-brain/host-convergence.json': JSON.stringify({ desiredVersion: '4.7.21' }),
    '.claude/plugins/installed_plugins.json': JSON.stringify({
      plugins: {
        'ruvnet-brain@ruvnet-brain': [
          { scope: 'user', version: '4.7.28' },
          { scope: 'project', projectPath: '/tmp/neon', version: '5.5.6' },
        ],
      },
    }),
  });
  const badRes = Brain.offlineChecks({
    kbSourcePath: path.join(bad, '.cache/ruvnet-brain/kb/SOURCE.json'),
    claudeDir: path.join(bad, '.claude'),
    miseVersion: '5.5.7',
  });
  const drifts = badRes.lines.filter(l => l.level === 'DRIFT').map(l => l.msg);
  assert.equal(drifts.length, 4, JSON.stringify(drifts));
  assert.ok(drifts.some(m => /knowledge signature mismatch/.test(m)));
  assert.ok(drifts.some(m => /stale host-convergence\.json \(4\.7\.21 ≠ mise 5\.5\.7\)/.test(m)));
  assert.ok(drifts.some(m => /\(user\) is 4\.7\.28, mise pins 5\.5\.7/.test(m)));
  assert.ok(drifts.some(m => /\(project \/tmp\/neon\) is 5\.5\.6, mise pins 5\.5\.7/.test(m)));
  assert.ok(badRes.coveredIds.has('knowledge'));
  assert.ok(badRes.coveredIds.has('host-convergence'));
});

test('brain: parseDoctorJson extracts trailing JSON after human prose and handles pure JSON', () => {
  const sample = { ok: false, lines: [{ id: 'codex', state: 'fail', detail: 'host detected but NOT wired' }] };
  assert.deepEqual(Brain.parseDoctorJson(`banner\nline 2\n\n${JSON.stringify(sample, null, 2)}\n`), sample);
  assert.deepEqual(Brain.parseDoctorJson(JSON.stringify(sample)), sample);
  assert.equal(Brain.parseDoctorJson('not json at all'), null);
});

test('brain: interpretDoctor ignores D55 codex, separates spine-generation cruft (WARN) from other cruft (DRIFT), and deduplicates offline DRIFT IDs', () => {
  // Only D55 codex failing -> ok
  const onlyCodex = Brain.interpretDoctor({
    ok: false,
    lines: [
      { id: 'knowledge', state: 'ok', detail: 'ok' },
      { id: 'codex', state: 'fail', detail: 'host detected but NOT wired' },
    ],
  }, { userOffCodex: true });
  assert.equal(onlyCodex.length, 1);
  assert.equal(onlyCodex[0].level, 'ok');
  assert.match(onlyCodex[0].msg, /all non-D55 checks ok/);

  // Mixed cruft + covered knowledge + uncovered grounding failure
  const mixed = Brain.interpretDoctor({
    ok: false,
    lines: [
      { id: 'codex', state: 'fail', detail: 'host detected but NOT wired' },
      { id: 'knowledge', state: 'fail', detail: 'signature record does not match' },
      { id: 'grounding', state: 'fail', detail: 'grounding failed' },
      { id: 'cruft', state: 'fail', detail: '2 stale generations' },
    ],
    footprint: {
      cruft: [
        { path: '/x/.cache/ruvnet-brain/versions/4.7.6', kind: 'spine-generation' },
        { path: '/x/.claude/plugins/cache/ruvnet-brain/ruvnet-brain/5.1.0', kind: 'claude-plugin-generation' },
      ],
    },
  }, { userOffCodex: true, coveredIds: new Set(['knowledge']) });

  assert.equal(mixed.some(l => /\[knowledge\]/.test(l.msg)), false, 'already reported offline');
  assert.equal(mixed.some(l => /\[codex\]/.test(l.msg)), false, 'expected off per D55');
  assert.ok(mixed.some(l => l.level === 'DRIFT' && /\[grounding\]/.test(l.msg) && !/npx ruvnet-brain --update/.test(l.msg)));
  assert.ok(mixed.some(l => l.level === 'DRIFT' && /claude-plugin-generation:5\.1\.0/.test(l.msg)));
  assert.ok(mixed.some(l => l.level === 'WARN' && /brain-spine --no-gc \(4\.7\.6\)/.test(l.msg)));
});

test('steward ai drift: end-to-end Brain checks run in a throwaway HOME with stubbed ruvnet-brain (no network)', () => {
  const inst = path.join(ROOT, 'inst-e2e');
  const dev = path.join(ROOT, 'dev-e2e');
  const bin = path.join(ROOT, 'bin-e2e');
  fs.cpSync(path.join(REPO, 'examples'), inst, { recursive: true });
  fs.mkdirSync(dev, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(inst, 'steward.toml'), `[projects]\nroots = [${JSON.stringify(dev)}]\n\n[profiles]\nai_tooling = true\nprojects = true\n`);

  const cov = '{"stores":3}\n';
  const h = makeHome({
    '.cache/ruvnet-brain/kb/SOURCE.json': JSON.stringify({
      builtUtc: '2026-12-09T16:39:00Z',
      releaseTag: 'v5.5.7',
      stores: {
        a: { builtUtc: '2026-08-20T00:00:00Z' },
        b: { builtUtc: '2026-09-29T00:00:00Z' },
        c: { builtUtc: '2026-11-12T00:00:00Z' },
      },
    }),
    '.cache/ruvnet-brain/kb/COVERAGE.json': cov,
    '.cache/ruvnet-brain/knowledge-signature.json': JSON.stringify({
      releaseTag: 'v5.5.7',
      verifiedAt: '2026-12-10T17:52:00Z',
      bundleSha256: 'a'.repeat(64),
      coverageSha256: sha256(cov),
    }),
    '.claude/plugins/installed_plugins.json': JSON.stringify({
      plugins: { 'ruvnet-brain@ruvnet-brain': [{ scope: 'user', version: '4.7.28' }] },
    }),
  });

  const doctorPayload = JSON.stringify({
    ok: false,
    lines: [
      { id: 'knowledge', state: 'ok', detail: 'signature verified' },
      { id: 'codex', state: 'fail', detail: 'host detected but NOT wired' },
      { id: 'cruft', state: 'fail', detail: '1 stale spine generation' },
    ],
    footprint: { cruft: [{ path: '/x/versions/4.7.6', kind: 'spine-generation' }] },
  }, null, 2);

  const mkStub = (name, body) => {
    const p = path.join(bin, name);
    fs.writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  mkStub('ruvnet-brain', `cat <<'EOF'\nbanner\n\n${doctorPayload}\nEOF\nexit 1`);
  mkStub('mise', 'if [ "$1" = "current" ] && [ "$2" = "npm:ruvnet-brain" ]; then echo "5.5.7"; exit 0; fi; exit 1');
  mkStub('curl', 'exit 1');
  mkStub('gh', 'exit 1');

  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, HOME: h, STEWARD_INSTANCE: inst, NO_PROGRESS: '1', PATH: `${bin}:${process.env.PATH}` };
  for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'STEWARD_CONFIG']) delete env[k];
  const r = spawnSync('node', ['ai-tooling/bin/drift.js', '--json'], { cwd: REPO, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  const brainLines = JSON.parse(r.stdout).filter((/** @type {any} */ x) => x.area === 'brain');
  assert.ok(brainLines.some((/** @type {any} */ x) => x.level === 'info' && /median store 2026-09-29 across 3 stores/.test(x.msg)), JSON.stringify(brainLines));
  assert.ok(brainLines.some((/** @type {any} */ x) => x.level === 'ok' && /knowledge signature verified/.test(x.msg)), JSON.stringify(brainLines));
  assert.ok(brainLines.some((/** @type {any} */ x) => x.level === 'DRIFT' && /4\.7\.28, mise pins 5\.5\.7/.test(x.msg)), JSON.stringify(brainLines));
  assert.ok(brainLines.some((/** @type {any} */ x) => x.level === 'WARN' && /brain-spine --no-gc \(4\.7\.6\)/.test(x.msg)), JSON.stringify(brainLines));
  assert.equal(brainLines.some((/** @type {any} */ x) => /\[codex\]/.test(x.msg)), false, JSON.stringify(brainLines));
});
