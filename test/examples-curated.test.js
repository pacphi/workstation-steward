// The example instance's commented-out collections (examples/mise/config.toml's curated tools and
// examples/supply-chain/hybrids.toml's entries): what `steward init` copies for a new user to uncomment. Each line,
// uncommented, must be valid TOML a steward reads, so a new user never uncomments a broken one. No network.
// Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const EX = path.join(__dirname, '..', 'examples');
const toml = text => JSON.parse(execFileSync('yq', ['-p', 'toml', '-o', 'json', '.'], { input: text, encoding: 'utf8' }));

test('examples: every commented-out tool in the mise config parses as one [tools] entry when uncommented', () => {
  const lines = fs.readFileSync(path.join(EX, 'mise', 'config.toml'), 'utf8').split('\n');
  // a tool line: "# name = value", not a note ("# # …") or a section heading
  const tools = lines.filter(l => /^# ("[^"]+"|[\w.-]+) = /.test(l)).map(l => l.slice(2));
  assert.ok(tools.length >= 40, `only ${tools.length} curated tools`);
  const names = new Set();
  for (const t of tools) {
    const [name] = Object.keys(toml(`[tools]\n${t}\n`).tools);
    assert.ok(!names.has(name), `${name} listed twice`);
    names.add(name);
  }
  for (const n of ['npm:ruvnet-brain', 'npm:agentic-qe', 'npm:ruvector', 'npm:renovate']) assert.ok(names.has(n), n);
});

test('examples: the commented-out hybrids parse as complete [[hybrid]] entries when uncommented', () => {
  const text = fs.readFileSync(path.join(EX, 'supply-chain', 'hybrids.toml'), 'utf8');
  const body = text.split('\n').filter(l => /^# (\[\[hybrid\]\]|[a-z_]+ = )/.test(l)).map(l => l.slice(2)).join('\n');
  const hybrids = toml(body).hybrid.filter(/** @param {any} h */ h => h.name !== 'some-cli');
  assert.deepEqual(hybrids.map(/** @param {any} h */ h => h.name), ['agentdb', 'ruflo']);
  for (const h of hybrids) for (const k of ['version', 'source', 'allow_scripts', 'verify', 'reason']) assert.ok(h[k], `${h.name}: ${k}`);
});
