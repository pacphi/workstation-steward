// lib/npmbefore.js (D89): npm's --before for a hybrid install, so its dependencies wait out the release-age gate too,
// and npm view's time answer read as an object or as npm 12's one-element array (the AQE lock-age check uses it).
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const B = require('../lib/npmbefore.js');

const NOW = new Date('2026-11-16T12:00:00Z');

test('before: now minus the gate\'s days', () => {
  assert.equal(B.before(3, '', NOW), '2026-11-13T12:00:00.000Z');
  assert.equal(B.before(3, '2026-11-01T00:00:00Z', NOW), '2026-11-13T12:00:00.000Z', 'an older pin changes nothing');
});

test('before: a pin newer than the gate (a security exception) moves the cutoff just past its own publish time', () => {
  assert.equal(B.before(3, '2026-11-15T08:00:00.000Z', NOW), '2026-11-15T08:00:01.000Z');
  assert.equal(B.before(3, 'not a date', NOW), '2026-11-13T12:00:00.000Z');
});

test('times: npm view\'s object, npm 12\'s one-element array, and anything else as {}', () => {
  const t = { '1.0.0': '2026-01-01T00:00:00.000Z', created: '2025-12-01T00:00:00.000Z' };
  assert.deepEqual(B.times(JSON.stringify(t)), t);
  assert.deepEqual(B.times(JSON.stringify([t])), t);
  assert.deepEqual(B.times('npm warn something'), {});
  assert.deepEqual(B.times('null'), {});
});

// A fake `npm view`: T[name] = {version: ISO}, P[name@version] = {dependency: exact version}; counts its lookups.
function fakeView(T, P) {
  const calls = { times: 0, pins: 0 };
  return { calls, times: n => { calls.times++; return T[n] || {}; }, pins: (n, v) => { calls.pins++; return P[`${n}@${v}`] || {}; } };
}

test('pins: only the exact versions a package names, from an object or npm 12\'s array; {} when unreadable', () => {
  const o = { dependencies: { a: '1.2.3', b: '^1.0.0', c: '>=2.0.0', d: '3.0.0-rc.1', e: 'latest', f: '~1.1.0' }, optionalDependencies: { g: '0.1.2' }, peerDependencies: { h: '9.9.9' } };
  const want = { a: '1.2.3', d: '3.0.0-rc.1', g: '0.1.2' };
  assert.deepEqual(B.pins(JSON.stringify(o)), want);
  assert.deepEqual(B.pins(JSON.stringify([o])), want);
  assert.deepEqual(B.pins(JSON.stringify({ optionalDependencies: { g: '0.1.2' } })), { g: '0.1.2' });
  assert.deepEqual(B.pins(''), {});
  assert.deepEqual(B.pins('npm warn something'), {});
  assert.deepEqual(B.pins('null'), {});
});

test('cutoff: a pin published before its own exact-pinned dependency still finds it (ruflo@3.85.0 and @claude-flow/cli@3.85.0, 2026-12-09)', () => {
  const now = new Date('2026-12-09T13:55:00Z');
  const view = fakeView({
    ruflo: { '3.85.0': '2026-12-07T17:56:21.744Z' },
    '@claude-flow/cli': { '3.85.0': '2026-12-07T18:01:46.521Z' },
    '@claude-flow/memory': { '3.4.3': '2026-12-07T11:32:41.253Z' },
    '@claude-flow/old': { '1.0.0': '2026-11-01T00:00:00.000Z' },
  }, {
    'ruflo@3.85.0': { '@claude-flow/cli': '3.85.0' },
    '@claude-flow/cli@3.85.0': { '@claude-flow/memory': '3.4.3', '@claude-flow/old': '1.0.0' },
  });
  assert.equal(B.cutoff(3, 'ruflo', '3.85.0', now, view), '2026-12-07T18:01:47.521Z');
  assert.equal(B.before(3, '2026-12-07T17:56:21.744Z', now), '2026-12-07T17:56:22.744Z', 'the old cutoff is what hid cli');
});

test('cutoff: follows exact pins down the newer ones, and ranges never widen it', () => {
  const now = new Date('2026-12-09T13:55:00Z');
  const view = fakeView({
    top: { '2.0.0': '2026-12-08T10:00:00.000Z' },
    mid: { '1.0.0': '2026-12-08T10:05:00.000Z' },
    leaf: { '0.1.0': '2026-12-08T10:20:00.000Z' },
    ranged: { '5.0.0': '2026-12-09T09:00:00.000Z' },
  }, {
    'top@2.0.0': { mid: '1.0.0', ranged: '^5.0.0' },
    'mid@1.0.0': { leaf: '0.1.0' },
  });
  assert.equal(B.cutoff(3, 'top', '2.0.0', now, view), '2026-12-08T10:20:01.000Z');
});

test('cutoff: a pin older than the gate needs no walk, and an unreadable answer keeps the plain cutoff', () => {
  const now = new Date('2026-11-16T12:00:00Z');
  const old = fakeView({ pkg: { '1.0.0': '2026-11-01T00:00:00.000Z' } }, { 'pkg@1.0.0': { dep: '1.0.0' } });
  assert.equal(B.cutoff(3, 'pkg', '1.0.0', now, old), '2026-11-13T12:00:00.000Z');
  assert.equal(old.calls.pins, 0, 'nothing newer than the gate to look for');
  assert.equal(B.cutoff(3, 'pkg', '1.0.0', now, fakeView({}, {})), '2026-11-13T12:00:00.000Z', 'no publish time: the plain cutoff');
});

test('cutoff: the walk stops at its lookup limit, keeping the cutoff found so far', () => {
  const now = new Date('2026-12-09T13:55:00Z');
  const T = { p: { '1.0.0': '2026-12-08T10:00:00.000Z' } };
  const deps = {};
  for (let i = 0; i < 100; i++) { deps[`d${i}`] = '1.0.0'; T[`d${i}`] = { '1.0.0': new Date(Date.parse('2026-12-08T10:01:00Z') + i * 60000).toISOString() }; }
  const view = fakeView(T, { 'p@1.0.0': deps });
  const got = B.cutoff(3, 'p', '1.0.0', now, view);
  assert.ok(view.calls.times + view.calls.pins <= 31, `${view.calls.times + view.calls.pins} lookups`);
  assert.ok(Date.parse(got) > Date.parse('2026-12-08T10:01:00Z'), 'still widened by the ones it reached');
});

test('the command: prints an ISO cutoff; DRY_RUN=1 never asks npm; a bad day count is refused', () => {
  const S = path.join(__dirname, '..', 'lib', 'npmbefore.js');
  const r = spawnSync(process.execPath, [S, '3', 'some-pkg', '1.0.0'], { encoding: 'utf8', env: { ...process.env, DRY_RUN: '1', PATH: '/nonexistent' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.trim(), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal(spawnSync(process.execPath, [S, 'x'], { encoding: 'utf8' }).status, 2);
});
