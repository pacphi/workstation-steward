// Project discovery skips dependency and build folders (lib/projects.js discover, [projects] skip_dirs). Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const P = require('../lib/projects.js');

const git = dir => { fs.mkdirSync(dir, { recursive: true }); execFileSync('git', ['init', '-q', dir]); };

test("discover skips SwiftPM's .build/checkouts, which hold dependency clones, not projects", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'steward-discover-'));
  const app = path.join(root, 'util', 'organize-my-iphone');
  git(app);
  git(path.join(app, '.build', 'checkouts', 'swift-argument-parser'));
  git(path.join(app, 'vendored'));
  const found = P.discover([root], 8).map(f => [path.relative(root, f.path), f.kind]);
  assert.deepEqual(found, [['util/organize-my-iphone', 'git'], ['util/organize-my-iphone/vendored', 'nested-git']]);
});
