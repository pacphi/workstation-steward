// skills/pr-consolidation/scripts/lock-age.sh: every lockfile and manifest kind it reads, with a fake curl (no network), and
// --coverage, which says what the script can and cannot age-check in a project folder. Run: just test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'steward-lockage-')));
const REPO = path.join(__dirname, '..');
const SCRIPT = path.join(REPO, 'skills/pr-consolidation/scripts/lock-age.sh');
const CUTOFF = '2026-10-23T00:00:00Z';
const OLD = '2026-01-01T00:00:00.000Z', FRESH = '2026-10-25T00:00:00.000Z';

// A fake curl: it answers by URL with the answer the real registry gives, and logs the URL. FRESH marks the one entry per
// registry that was published after the cutoff. Anything it does not know is a failed request, so a lookup the script does
// not make the right way shows as UNKNOWN.
const bin = path.join(ROOT, 'bin'); fs.mkdirSync(bin);
const LOG = path.join(ROOT, 'urls');
fs.writeFileSync(path.join(bin, 'curl'), `#!/bin/sh
for a in "$@"; do u="$a"; done
echo "$u" >> '${LOG}'
echo "ARGS $*" >> '${LOG}.args'
case " $* " in *" -K - "*) echo "STDIN $(cat)" >> '${LOG}.args' ;; esac
case "$u" in
  https://registry.npmjs.org/left-pad) echo '{"time":{"1.3.0":"${OLD}"}}' ;;
  https://registry.npmjs.org/%40scope%2Fpkg|https://registry.npmjs.org/@scope%2Fpkg) echo '{"time":{"1.2.3":"${FRESH}"}}' ;;
  https://registry.npmjs.org/lodash) echo '{"time":{"4.17.21":"${OLD}"}}' ;;
  https://rubygems.org/api/v2/rubygems/rake/versions/13.0.6.json) echo '{"created_at":"${OLD}"}' ;;
  https://rubygems.org/api/v2/rubygems/nokogiri/versions/1.15.4.json) echo '{"created_at":"${FRESH}"}' ;;
  https://repo.packagist.org/p2/monolog/monolog.json) echo '{"packages":{"monolog/monolog":[{"version":"3.0.0","time":"${OLD}"}]}}' ;;
  https://repo.packagist.org/p2/foo/bar.json) echo '{"packages":{"foo/bar":[{"version":"v2.1.0","time":"${FRESH}"}]}}' ;;
  https://api.nuget.org/v3/registration5-gz-semver2/newtonsoft.json/13.0.1.json) echo '{"published":"${OLD}"}' ;;
  https://pypi.org/pypi/requests/2.31.0/json) echo '{"urls":[{"upload_time_iso_8601":"${OLD}"}]}' ;;
  https://pypi.org/pypi/pytest/7.4.0/json) echo '{"urls":[{"upload_time_iso_8601":"${FRESH}"}]}' ;;
  'https://search.maven.org/solrsearch/select?q=g:%22com.google.guava%22+AND+a:%22guava%22+AND+v:%2231.0-jre%22&core=gav&rows=1&wt=json') echo '{"response":{"docs":[{"timestamp":1609459200000}]}}' ;;
  'https://search.maven.org/solrsearch/select?q=g:%22junit%22+AND+a:%22junit%22+AND+v:%224.13.2%22&core=gav&rows=1&wt=json') echo '{"response":{"docs":[{"timestamp":1792886400000}]}}' ;;
  https://hub.docker.com/v2/repositories/library/node/tags/22-alpine) echo '{"tag_last_pushed":"${FRESH}"}' ;;
  https://hub.docker.com/v2/repositories/library/redis/tags/7) echo '{"tag_last_pushed":"${OLD}"}' ;;
  https://api.github.com/repos/apple/swift-argument-parser/commits/1.2.0) echo '{"commit":{"committer":{"date":"${OLD}"}}}' ;;
  https://api.github.com/repos/actions/checkout/commits/de0fac2e4500dabe0009e67214ff5f5447ce83dd) echo '{"commit":{"committer":{"date":"${OLD}"}}}' ;;
  https://api.github.com/repos/actions/setup-node/commits/v4) echo '{"commit":{"committer":{"date":"${FRESH}"}}}' ;;
  *) exit 22 ;;
esac
`, { mode: 0o755 });
const ENV = { ...process.env, PATH: `${bin}:${process.env.PATH}`, STEWARD_POLICY_MIN_RELEASE_AGE_DAYS: '3' };
const lockAge = (...a) => spawnSync(SCRIPT, a, { encoding: 'utf8', env: ENV });

// check(name, content) — every entry of a new file (no old one) as { entry: flag }
let n = 0;
const check = (file, content) => {
  const dir = path.join(ROOT, `case-${n++}`); fs.mkdirSync(dir);
  const f = path.join(dir, file); fs.writeFileSync(f, content);
  const r = lockAge('-c', CUTOFF, '--files', '/dev/null', f);
  const rows = r.stdout.trim() ? r.stdout.trim().split('\n').map(l => l.split('\t')) : [];
  return { status: r.status, stderr: r.stderr, flags: Object.fromEntries(rows.map(x => [x[1], x[4]])) };
};

test('yarn.lock v1 and berry: registry entries only; git, file and workspace entries skipped', () => {
  const v1 = check('yarn.lock', '# yarn lockfile v1\n\n"@scope/pkg@^1.0.0", "@scope/pkg@^1.2.0":\n  version "1.2.3"\n  resolved "https://registry.yarnpkg.com/@scope/pkg/-/pkg-1.2.3.tgz#abc"\n\nleft-pad@^1.3.0:\n  version "1.3.0"\n  resolved "https://registry.yarnpkg.com/left-pad/-/left-pad-1.3.0.tgz#def"\n\ngitdep@github:foo/bar:\n  version "0.0.1"\n  resolved "git+https://github.com/foo/bar.git#abc"\n');
  assert.deepEqual(v1.flags, { '@scope/pkg@1.2.3': 'UNDER', 'left-pad@1.3.0': 'OK' });
  assert.equal(v1.status, 1);
  const berry = check('yarn.lock', '__metadata:\n  version: 8\n\n"lodash@npm:^4.17.0":\n  version: 4.17.21\n  resolution: "lodash@npm:4.17.21"\n  checksum: abc\n\n"app@workspace:.":\n  version: 0.0.0-use.local\n  resolution: "app@workspace:."\n');
  assert.deepEqual(berry.flags, { 'lodash@4.17.21': 'OK' });
  assert.equal(berry.status, 0);
});

test('Gemfile.lock: the GEM specs only, a platform suffix dropped, GIT sources and dependency lines skipped', () => {
  const r = check('Gemfile.lock', 'GIT\n  remote: https://github.com/x/y.git\n  specs:\n    ygem (0.1.0)\n\nGEM\n  remote: https://rubygems.org/\n  specs:\n    rake (13.0.6)\n    nokogiri (1.15.4-x86_64-linux)\n      racc (~> 1.4)\n\nPLATFORMS\n  ruby\n');
  assert.deepEqual(r.flags, { 'rake@13.0.6': 'OK', 'nokogiri@1.15.4': 'UNDER' });
});

test('composer.lock: packages and dev packages with a release version; a v prefix and dev branches handled', () => {
  const r = check('composer.lock', JSON.stringify({ packages: [{ name: 'monolog/monolog', version: '3.0.0', dist: { type: 'zip', url: 'https://api.github.com/repos/monolog/monolog/zipball/a', reference: 'a' } }, { name: 'foo/bar', version: 'v2.1.0', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/b', reference: 'b' } }, { name: 'x/dev', version: 'dev-main' }], 'packages-dev': [{ name: 'local/pkg', version: '1.0.0', dist: { type: 'path' } }] }));
  assert.deepEqual(r.flags, { 'monolog/monolog@3.0.0': 'OK', 'foo/bar@2.1.0': 'UNDER' });
});

test('packages.lock.json (NuGet): resolved packages, not the project\'s own references', () => {
  const r = check('packages.lock.json', JSON.stringify({ version: 1, dependencies: { 'net8.0': { 'Newtonsoft.Json': { type: 'Direct', requested: '[13.0.1, )', resolved: '13.0.1' }, MyLib: { type: 'Project' } } } }));
  assert.deepEqual(r.flags, { 'Newtonsoft.Json@13.0.1': 'OK' });
});

test('Pipfile.lock: pinned versions from default and develop; git entries skipped', () => {
  const r = check('Pipfile.lock', JSON.stringify({ default: { requests: { version: '==2.31.0' }, git: { git: 'https://x' } }, develop: { pytest: { version: '==7.4.0' } } }));
  assert.deepEqual(r.flags, { 'requests@2.31.0': 'OK', 'pytest@7.4.0': 'UNDER' });
});

test('Package.resolved (Swift): GitHub packages at a version, v1 and v2 layouts; branch pins skipped', () => {
  const v2 = check('Package.resolved', JSON.stringify({ version: 2, pins: [{ identity: 'a', location: 'https://github.com/apple/swift-argument-parser.git', state: { revision: '1.2.0', version: '1.2.0' } }, { identity: 'b', location: 'https://github.com/x/y.git', state: { branch: 'main', revision: 'def' } }] }));
  assert.deepEqual(v2.flags, { 'apple/swift-argument-parser@1.2.0': 'OK' });
  const v1 = check('Package.resolved', JSON.stringify({ version: 1, object: { pins: [{ package: 'A', repositoryURL: 'https://github.com/apple/swift-argument-parser.git', state: { branch: null, revision: '1.2.0', version: '1.2.0' } }] } }));
  assert.deepEqual(v1.flags, { 'apple/swift-argument-parser@1.2.0': 'OK' });
});

test('pom.xml: literal versions and ${property} ones the file sets; BOM-managed and commented-out dependencies skipped', () => {
  const r = check('pom.xml', '<project><properties><guava.version>31.0-jre</guava.version></properties>\n<dependencies>\n <dependency><groupId>com.google.guava</groupId><artifactId>guava</artifactId><version>${guava.version}</version></dependency>\n <dependency><groupId>junit</groupId><artifactId>junit</artifactId><version>4.13.2</version><scope>test</scope></dependency>\n <dependency><groupId>org.managed</groupId><artifactId>bom-managed</artifactId></dependency>\n <!-- <dependency><groupId>a</groupId><artifactId>commented</artifactId><version>1.0</version></dependency> -->\n</dependencies>\n<build><plugins><plugin><artifactId>maven-compiler-plugin</artifactId><version>3.11.0</version></plugin></plugins></build></project>\n');
  assert.deepEqual(r.flags, { 'com.google.guava:guava@31.0-jre': 'OK', 'junit:junit@4.13.2': 'UNDER', 'org.apache.maven.plugins:maven-compiler-plugin@3.11.0': 'UNKNOWN' });
});

test('gradle.lockfile and build.gradle: group:artifact:version entries with a literal version', () => {
  const lockfile = check('gradle.lockfile', '# This is a Gradle generated file for dependency locking.\ncom.google.guava:guava:31.0-jre=compileClasspath,runtimeClasspath\nempty=\n');
  assert.deepEqual(lockfile.flags, { 'com.google.guava:guava@31.0-jre': 'OK' });
  const build = check('build.gradle', "dependencies {\n  implementation 'com.google.guava:guava:31.0-jre'\n  testImplementation(\"junit:junit:4.13.2\")\n  api \"com.x:y:${v}\"\n}\n");
  assert.deepEqual(build.flags, { 'com.google.guava:guava@31.0-jre': 'OK', 'junit:junit@4.13.2': 'UNDER' });
});

test('Dockerfile: Docker Hub tags by push time; stages, scratch, ARG-built and digest-only bases skipped; other registries UNKNOWN', () => {
  const r = check('Dockerfile', 'ARG BASE=x\nFROM --platform=linux/amd64 node:22-alpine AS build\nFROM build AS test\nFROM ghcr.io/org/app:1.2.3\nFROM ${BASE}\nFROM scratch\nFROM docker.io/library/redis:7 as cache\nFROM localhost:5000/team/img:9\n');
  assert.deepEqual(r.flags, { 'node@22-alpine': 'UNDER', 'ghcr.io/org/app@1.2.3': 'UNKNOWN', 'docker.io/library/redis@7': 'OK', 'localhost:5000/team/img@9': 'UNKNOWN' });
  const named = check('api.Dockerfile', 'FROM node:22-alpine\n');
  assert.deepEqual(named.flags, { 'node@22-alpine': 'UNDER' });
});

test('workflow files: uses: pins by the commit date of their ref; local, docker:// and already-present pins are not new', () => {
  const repo = path.join(ROOT, 'wf-repo'); fs.mkdirSync(path.join(repo, '.github/workflows'), { recursive: true });
  const git = (...a) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  const wf = path.join(repo, '.github/workflows/ci.yml');
  fs.writeFileSync(wf, 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6\n');
  git('add', '-A'); git('commit', '-q', '-m', 'one');
  fs.writeFileSync(wf, 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6\n      - uses: actions/setup-node@v4\n        with: { node-version: 24 }\n      - uses: ./local-action\n      - uses: docker://alpine:3\n      - uses: github/codeql-action/analyze@v3\n');
  const r = spawnSync(SCRIPT, ['-c', CUTOFF, '--local', 'HEAD', '.'], { encoding: 'utf8', env: ENV, cwd: repo });
  const flags = Object.fromEntries(r.stdout.trim().split('\n').map(l => l.split('\t')).map(x => [x[1], x[4]]));
  assert.deepEqual(flags, { 'actions/setup-node@v4': 'UNDER', 'github/codeql-action@v3': 'UNKNOWN' }); // the sub-path is dropped: the repo is what has the ref
  assert.equal(r.status, 1, r.stderr);
});

test('a GitHub token goes to curl on stdin, never in its arguments (it would show in ps)', () => {
  const repo = path.join(ROOT, 'wf-token'); fs.mkdirSync(path.join(repo, '.github/workflows'), { recursive: true });
  const git = (...a) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' });
  git('init', '-q', '-b', 'main'); fs.writeFileSync(path.join(repo, '.github/workflows/ci.yml'), 'jobs: {}\n'); git('add', '-A'); git('commit', '-q', '-m', 'one');
  fs.writeFileSync(path.join(repo, '.github/workflows/ci.yml'), 'jobs:\n  a:\n    steps:\n      - uses: actions/setup-node@v4\n');
  fs.rmSync(`${LOG}.args`, { force: true });
  const r = spawnSync(SCRIPT, ['-c', CUTOFF, '--local', 'HEAD', '.'], { encoding: 'utf8', env: { ...ENV, GITHUB_TOKEN: 'tok-secret-123' }, cwd: repo });
  assert.equal(r.status, 1, r.stderr);                                  // the lookup still worked: setup-node@v4 is UNDER
  const seen = fs.readFileSync(`${LOG}.args`, 'utf8');
  assert.ok(!/ARGS .*tok-secret-123/.test(seen), 'the token is not in the arguments');
  assert.match(seen, /STDIN header = "Authorization: Bearer tok-secret-123"/);
});

test('entries from a source other than the registry whose date would be asked are UNKNOWN, never looked up by name', () => {
  const yarn = check('yarn.lock', '# yarn lockfile v1\n\nleft-pad@^1.3.0:\n  version "1.3.0"\n  resolved "https://npm.corp.example/left-pad/-/left-pad-1.3.0.tgz#d"\n\nlodash@^4:\n  version "4.17.21"\n  resolved "https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz#e"\n');
  assert.deepEqual(yarn.flags, { 'left-pad@1.3.0': 'UNKNOWN', 'lodash@4.17.21': 'OK' });
  const composer = check('composer.lock', JSON.stringify({ packages: [
    { name: 'monolog/monolog', version: '3.0.0', dist: { type: 'zip', url: 'https://api.github.com/repos/Seldaek/monolog/zipball/abc', reference: 'abc' } },
    { name: 'foo/bar', version: '2.1.0', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/abc', reference: 'abc' } },
    { name: 'monolog/monolog', version: '3.0.1', dist: { type: 'zip', url: 'https://api.github.com/repos/evil/monolog/zipball/abc', reference: 'abc' } },
    { name: 'priv/pkg', version: '1.0.0', dist: { type: 'zip', url: 'https://repo.corp.example/dist/priv/pkg.zip' } }] }));
  assert.deepEqual(composer.flags, { 'monolog/monolog@3.0.0': 'UNKNOWN', 'foo/bar@2.1.0': 'UNDER', 'monolog/monolog@3.0.1': 'UNKNOWN', 'priv/pkg@1.0.0': 'UNKNOWN' });
  const spoof = check('yarn.lock', '# yarn lockfile v1\n\nspoof@^1:\n  version "1.0.0"\n  resolved "https://evil.example/x/y@npm:z"\n');
  assert.deepEqual(spoof.flags, { 'spoof@1.0.0': 'UNKNOWN' }, 'an @npm: inside an off-registry URL is not a berry resolution');
  const prefix = check('composer.lock', JSON.stringify({ packages: [{ name: 'foo/bar', version: '2.1.0', dist: { type: 'zip', url: 'https://api.github.com/repos/evil/foo/bar/zipball/abc', reference: 'abc' } }, { name: 'foo/bar', version: '2.1.1', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/abc', reference: 'abc' }, source: { type: 'git', url: 'https://github.com/evil/fork.git' } }, { name: 'monolog/monolog', version: '3.0.0', dist: { type: 'zip', url: 'https://api.github.com/repos/monolog/monolog/zipball/abc', reference: 'abc' }, source: { type: 'git', url: 'https://github.com/monolog/monolog.git' } }] }));
  assert.deepEqual(prefix.flags, { 'foo/bar@2.1.0': 'UNKNOWN', 'foo/bar@2.1.1': 'UNKNOWN', 'monolog/monolog@3.0.0': 'OK' }, 'the repo must be exactly the package name, in the dist and in the source');
  const dotdot = check('composer.lock', JSON.stringify({ packages: [
    { name: 'foo/bar', version: '2.1.0', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/../../evil/x/zipball/abc', reference: 'abc' } },
    { name: 'foo/bar', version: '2.1.1', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/a%2f..%2fb' } },
    { name: 'foo/bar', version: '2.1.2', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/abc@evil' } },
    { name: 'foo/bar', version: '2.1.3', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar' } }] }));
  assert.deepEqual(dotdot.flags, { 'foo/bar@2.1.0': 'UNKNOWN', 'foo/bar@2.1.1': 'UNKNOWN', 'foo/bar@2.1.2': 'UNKNOWN', 'foo/bar@2.1.3': 'UNKNOWN' }, 'only a plain archive URL of the exact repo counts');
  const berryAlias = check('yarn.lock', '__metadata:\n  version: 8\n\n"left-pad@npm:^1":\n  version: 1.3.0\n  resolution: "left-pad@npm:1.3.0"\n\n"lp@npm:left-pad@^1":\n  version: 1.3.0\n  resolution: "lp@npm:left-pad@1.3.0"\n\n"x@npm:^1":\n  version: 1.0.0\n  resolution: "x@npm:1.0.0"\n  resolved: "https://evil.example/x.tgz"\n');
  assert.deepEqual(berryAlias.flags, { 'left-pad@1.3.0': 'OK', 'lp@npm:left-pad@1.3.0': 'UNKNOWN', 'x@1.0.0': 'UNKNOWN' }, 'berry: exact name@npm:version, no resolved field');
  const v1res = check('yarn.lock', '# yarn lockfile v1\n\ny@^1:\n  version "1.0.0"\n  resolution: "y@npm:1.0.0"\n');
  assert.deepEqual(v1res.flags, { 'y@1.0.0': 'UNKNOWN' }, 'v1 never reads a resolution line');
  const tarball = check('yarn.lock', '# yarn lockfile v1\n\nleft-pad@^1:\n  version "1.3.0"\n  resolved "https://registry.npmjs.org/evil/-/evil-9.9.9.tgz#abc"\n\nlodash@^4:\n  version "4.17.21"\n  resolved "https://registry.yarnpkg.com/lodash/-/lodash-4.17.21.tgz#0123abcd"\n\nrake@^1:\n  version "1.0.0"\n  resolved "https://registry.npmjs.org/rake/-/rake-1.0.0.tgz"\n  resolution: "rake@npm:1.0.0"\n');
  assert.deepEqual(tarball.flags, { 'left-pad@1.3.0': 'UNKNOWN', 'lodash@4.17.21': 'OK', 'rake@1.0.0': 'UNKNOWN' }, 'v1: the resolved URL must be this name and version tarball, with no resolution line');
  const late = check('yarn.lock', 'lodash@^4:\n  version "4.17.21"\n  resolved "https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz"\n\n__metadata:\n  version: 8\n');
  assert.deepEqual(late.flags, { 'lodash@4.17.21': 'UNKNOWN' }, 'a __metadata block anywhere makes the file berry, so a v1-style entry is not trusted');
  const mismatch = check('composer.lock', JSON.stringify({ packages: [{ name: 'foo/bar', version: '2.1.0', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/abc', reference: 'def' } }, { name: 'foo/bar', version: '2.1.1', dist: { type: 'zip', url: 'https://api.github.com/repos/foo/bar/zipball/abc', reference: 'abc' }, source: { type: 'git', url: 'https://github.com/foo/bar.git', reference: 'zzz' } }] }));
  assert.deepEqual(mismatch.flags, { 'foo/bar@2.1.0': 'UNKNOWN', 'foo/bar@2.1.1': 'UNKNOWN' }, 'dist URL, dist reference and source reference must agree');
  const multi = check('Gemfile.lock', 'GEM\n  remote: https://rubygems.org/\n  remote: https://gems.corp.example/\n  specs:\n    rake (13.0.6)\n');
  assert.deepEqual(multi.flags, { 'rake@13.0.6': 'UNKNOWN' }, 'a section with two sources cannot say where a gem came from');
  const gem = check('Gemfile.lock', 'GEM\n  remote: https://gems.corp.example/\n  specs:\n    rake (13.0.6)\n\nGEM\n  remote: https://rubygems.org/\n  specs:\n    nokogiri (1.15.4)\n');
  assert.deepEqual(gem.flags, { 'rake@13.0.6': 'UNKNOWN', 'nokogiri@1.15.4': 'UNDER' });
});

test('names that could change a request URL are not looked up, and a GitHub ref is checked before it is used', () => {
  fs.rmSync(LOG, { force: true });
  const r = check('Package.resolved', JSON.stringify({ version: 2, pins: [
    { location: 'https://github.com/apple/swift-argument-parser.git', state: { revision: '../../orgs/x/repos', version: '1.0.0' } },
    { location: 'https://github.com/apple/swift-argument-parser.git', state: { revision: 'a?b=c', version: '1.0.1' } },
    { location: 'https://github.com/../orgs/x.git', state: { revision: '1.2.0', version: '1.0.2' } }] }));
  assert.deepEqual(Object.values(r.flags), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
  const urls = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '';
  assert.ok(!/orgs|\?|\.\./.test(urls), `no request was made: ${urls}`);
  const dk = check('Dockerfile', 'FROM node:22-alpine\nFROM redis:7?x=y\n');
  assert.deepEqual(dk.flags, { 'node@22-alpine': 'UNDER', 'redis@7?x=y': 'UNKNOWN' });
});

test('--coverage: says, for each manifest in a folder, whether it is age-checked, partly, by hand, or has nothing to check', () => {
  const dir = path.join(ROOT, 'proj'); fs.mkdirSync(path.join(dir, 'web'), { recursive: true }); fs.mkdirSync(path.join(dir, 'node_modules/x'), { recursive: true });
  for (const f of ['web/package.json', 'web/pnpm-lock.yaml', 'Cargo.toml', 'go.mod', 'pom.xml', 'Dockerfile', 'app.csproj', 'gradle/libs.versions.toml', 'node_modules/x/package.json', '.github/workflows/ci.yml']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), f === '.github/workflows/ci.yml' ? 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n' : '');
  }
  const r = lockAge('--coverage', dir);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.trim().split('\n').map(l => l.split('\t'));
  const by = Object.fromEntries(rows.map(x => [x[1], [x[0], x[2]]]));
  const note = Object.fromEntries(rows.map(x => [x[1], x[3]]));
  assert.deepEqual(by['web/pnpm-lock.yaml'], ['node', 'checked']);
  assert.deepEqual(by['web/package.json'], ['node', 'covered']);
  assert.equal(note['web/package.json'], 'by pnpm-lock.yaml');
  assert.deepEqual(by['Cargo.toml'], ['rust', 'none']);
  assert.deepEqual(by['go.mod'], ['go', 'none']);
  assert.deepEqual(by['pom.xml'], ['jvm', 'partial']);
  assert.deepEqual(by.Dockerfile, ['docker', 'partial']);
  assert.deepEqual(by['app.csproj'], ['dotnet', 'none']);
  assert.deepEqual(by['gradle/libs.versions.toml'], ['jvm', 'manual']);
  assert.deepEqual(by['.github/workflows/ci.yml'], ['actions', 'partial']);
  assert.ok(!Object.keys(by).some(k => k.startsWith('node_modules')), 'node_modules is not walked');
  assert.match(r.stderr, /ecosystems found: .*node.*/);
});
