#!/usr/bin/env bash
# shellcheck source-path=SCRIPTDIR
# lock-age.sh: list every lockfile entry that is NEW between a base and a head, with its registry
# publish time, and flag anything younger than the release-age cutoff. Read-only.
#
# Usage:
#   lock-age.sh [-d DAYS | -c CUTOFF] OWNER/REPO#N            # a PR (open or merged)
#   lock-age.sh [-d DAYS | -c CUTOFF] -R OWNER/REPO BASE HEAD  # two refs on GitHub
#   lock-age.sh [-d DAYS | -c CUTOFF] --local BASE [HEAD]      # a local clone (run inside it);
#                                                              # HEAD '.' means the working tree
#   lock-age.sh [-d DAYS | -c CUTOFF] --files OLD NEW          # two lockfile copies outside Git (OLD may be /dev/null or
#                                                              # missing: every entry is then new); the kind comes from
#                                                              # NEW's file name (e.g. aube-lock.yaml from a mise npm: install)
#   lock-age.sh --coverage [DIR]                               # what DIR (default .) holds and whether each file is
#                                                              # checked here: ecosystem, path, status, note (no network)
#   -d DAYS     cutoff is now minus DAYS (default: steward.toml min_release_age_days, else 3; see _lib.sh)
#   -c CUTOFF   explicit UTC cutoff, e.g. 2026-10-20T15:00:00Z (to re-check a past PR as of then)
#
# "New" means a name@version present at HEAD but not at the merge base of BASE and HEAD, per
# lockfile path. For a PR the merge base is taken from the PR's recorded base commit, so a
# squash-merged PR still shows what it introduced.
#
# Lockfiles and registries:
#   pnpm-lock.yaml (v6+), aube-lock.yaml (same format), package-lock.json, npm-shrinkwrap.json   registry.npmjs.org  .time[v]
#   Cargo.lock (crates.io sources only)                           crates.io API       created_at
#   go.sum                                                        proxy.golang.org    .info Time
#   uv.lock, poetry.lock, requirements*.txt (== pins only)        pypi.org JSON       upload time
#   yarn.lock (v1 and berry)                                      registry.npmjs.org  .time[v]
#   Pipfile.lock                                                  pypi.org JSON       upload time
#   composer.lock                                                 repo.packagist.org  .time
#   Gemfile.lock (GEM section)                                    rubygems.org API    created_at
#   packages.lock.json (NuGet)                                    api.nuget.org       published
#   pom.xml, gradle.lockfile, build.gradle(.kts)                  search.maven.org    timestamp (a pom's versions: literal, or a
#                                                                 <properties> value in the same file; BOM-managed are not read)
#   Dockerfile, Containerfile (FROM lines)                        Docker Hub tags     tag_last_pushed (other registries: UNKNOWN;
#                                                                 a moving tag such as node:22 shows its latest push)
#   Package.resolved (Swift, GitHub packages)                     api.github.com      commit date of the pinned revision
#   .github/workflows/*.yml (uses: owner/repo@ref)               api.github.com      commit date of the ref
# An entry from a source other than the registry whose date would be asked is UNKNOWN, never looked up by name: a yarn `resolved` URL
# off registry.yarnpkg.com and registry.npmjs.org, a Composer package not fetched from the GitHub repo of its name, a Gemfile.lock GEM
# source other than rubygems.org. (A name can be a look-alike or a fork; the registry's date for that name says nothing about it.)
# Not read (see the ecosystem files for the registry commands): Gradle version catalogs, compose files, Maven BOM-managed versions.
# --coverage [DIR] lists what a folder holds and whether each file is checked here (no network). GITHUB_TOKEN or GH_TOKEN raises
# GitHub's rate limit (60 an hour without one); GITHUB_TOKEN=$(gh auth token) works.
#
# Output TSV: lockfile, name@version, published (UTC), age in days, flag (OK | UNDER | UNKNOWN).
# A summary goes to stderr. UNKNOWN usually means a private registry, a git/path source the
# parser let through, or a registry error; check those by hand.
# Exit: 0 nothing under the cutoff, 1 at least one UNDER, 2 usage or lookup setup error.
#
# Environment: LOCK_AGE_UA sets the User-Agent for crates.io (its policy asks for one).
set -euo pipefail
. "$(cd "$(dirname "$0")" && pwd)/_lib.sh"
need jq curl git

days=$(default_days) cutoff="" mode="" repo="" base="" head="" oldf="" newf="" covdir=""
while [ $# -gt 0 ]; do
  case "$1" in
    -d) days=${2:?-d needs a number}; shift 2 ;;
    -c) cutoff=${2:?-c needs a timestamp}; shift 2 ;;
    -R) mode=remote; repo=${2:?-R needs OWNER/REPO}; base=${3:?missing BASE}; head=${4:?missing HEAD}; shift 4 ;;
    --files) mode=files; oldf=${2:?--files needs OLD NEW}; newf=${3:?--files needs OLD NEW}; shift 3 ;;
    --local) mode=local; base=${2:?--local needs BASE}; shift 2
             case "${1:-}" in ''|-*) head=HEAD ;; *) head=$1; shift ;; esac ;;
    --coverage) mode=coverage; covdir=.; case "${2:-}" in ''|-*) shift ;; *) covdir=$2; shift 2 ;; esac ;;
    -h|--help) awk 'NR > 2 && /^#/ {sub(/^# ?/, ""); print; next} NR > 2 {exit}' "$0"; exit 0 ;;
    -*) die "unknown option $1" ;;
    *) [ -z "$mode" ] || die "unexpected argument $1"
       mode="pr"; parsed=$(parse_pr "$1") || exit 2
       repo=${parsed% *}; pr=${parsed#* }; shift ;;
  esac
done
[ -n "$mode" ] || die "usage: lock-age.sh [-d DAYS|-c CUTOFF] (OWNER/REPO#N | -R OWNER/REPO BASE HEAD | --local BASE [HEAD] | --files OLD NEW | --coverage [DIR])"
[ -n "$cutoff" ] || cutoff=$(cutoff_iso "$days")
ua=${LOCK_AGE_UA:-workstation-steward-lock-age (https://github.com/pacphi/workstation-steward)}

work=$(mktemp -d "${TMPDIR:-/tmp}/lock-age.XXXXXX")
trap 'rm -rf "$work"' EXIT

# --- resolve the two commits to compare -------------------------------------------------------
case "$mode" in
  pr)
    need gh
    refs=$(gh pr view "$pr" -R "$repo" --json baseRefOid,headRefOid --jq '"\(.baseRefOid) \(.headRefOid)"')
    base=${refs% *}; head=${refs#* } ;;
esac
case "$mode" in
  pr|remote)
    need gh
    gh api "repos/$repo/compare/$base...$head" >"$work/compare.json"
    mb=$(jq -r .merge_base_commit.sha "$work/compare.json")
    [ -n "$mb" ] && [ "$mb" != null ] || die "could not compare $base...$head in $repo"
    jq -r '.files[]? | select(.status != "removed") | .filename' "$work/compare.json" >"$work/files"
    [ "$(wc -l <"$work/files" | tr -d ' ')" -lt 300 ] || warn "the compare API lists at most 300 files; some lockfiles may be missed"
    ;;
  files)
    [ -r "$newf" ] || die "cannot read $newf"
    mb=old head=new
    printf "%s\n" "${newf##*/}" >"$work/files" ;;
  local)
    mb=$(git merge-base "$base" "$( [ "$head" = . ] && echo HEAD || echo "$head")")
    if [ "$head" = . ]; then git diff --name-only "$mb" >"$work/files"
    else git diff --name-only "$mb" "$head" >"$work/files"; fi ;;
esac

get_file() { # get_file REF PATH -> content on stdout, nothing if missing
  case "$mode" in
    files) if [ "$1" = old ]; then cat -- "$oldf" 2>/dev/null || true; else cat -- "$newf"; fi ;;
    local) if [ "$1" = . ]; then cat -- "$2" 2>/dev/null || true
           else git show "$1:$2" 2>/dev/null || true; fi ;;
    *) gh api "repos/$repo/contents/$2?ref=$1" -H 'Accept: application/vnd.github.raw' 2>/dev/null || true ;;
  esac
}

# --- parsers: lockfile content on stdin -> "name@version" lines -------------------------------
parse_pnpm() {
  awk '/^(packages|snapshots):/ {s=1; next} /^[^ ]/ {s=0} s && /^  [^ ]/' \
    | sed -E "s/^  //; s/^'//; s/'?:( .*)?$//; s|^/||; s/\(.*//" \
    | awk '/^(@[^\/@]+\/)?[^@]+@[0-9]/'
}
parse_npm() {
  jq -r '(.packages // {}) | to_entries[]
    | select(.key != "" and (.value.link | not) and .value.version != null
             and ((.value.resolved // "") | test("^https?://")))
    | "\(.key | sub(".*node_modules/"; ""))@\(.value.version)"' 2>/dev/null || true
}
parse_cargo() {
  awk 'function flush() { if (n != "" && s ~ /^"registry\+/) print n "@" v; n = v = s = "" }
       /^\[\[package\]\]/ {flush()} /^name = / {n=$3} /^version = / {v=$3} /^source = / {s=$3}
       END {flush()}' | tr -d '"'
}
parse_gosum() {
  awk 'NF >= 3 {v=$2; sub(/\/go\.mod$/, "", v); print $1 "@" v}'
}
parse_pytoml() { # uv.lock and poetry.lock: [[package]] blocks; skip editable/virtual/path/git sources
  awk 'function flush() { if (n != "" && s !~ /(editable|virtual|path|git|directory) *=/) print n "@" v; n = v = s = "" }
       /^\[\[package\]\]/ {flush()} /^name = / {n=$3} /^version = / {v=$3} /^source = / {s=$0}
       END {flush()}' | tr -d '"'
}
parse_requirements() {
  sed -E 's/[[:space:]]*#.*$//' \
    | awk 'match($0, /^[A-Za-z0-9._-]+(\[[^]]*\])?[[:space:]]*==[[:space:]]*[^ ;\\]+/) {
             s = substr($0, 1, RLENGTH); sub(/\[[^]]*\]/, "", s); gsub(/[[:space:]]/, "", s)
             sub(/==/, "@", s); print s }'
}

# A parser prints name@version. A leading "!" means the entry did not come from the registry the date would be asked of (a private or
# look-alike host, a fork): it is reported UNKNOWN without a lookup, since the registry's date for that name says nothing about it.
parse_yarn() { # yarn.lock v1 (resolved "https://...") and berry (resolution: "name@npm:x"); workspace, git and file entries skipped
  # The format is decided first, from the whole file. v1 counts an entry only when its resolved URL is exactly the registry's tarball for
  # the entry's own name and version (https://registry.yarnpkg.com/<name>/-/<base>-<version>.tgz, optionally #<sha>) and it has no
  # resolution line. Berry (a __metadata: block) counts an entry only when it has no resolved field and its resolution is exactly
  # name@npm:version (berry does not record which registry, so it is read as npm; an alias is "!"). Anything else is "!".
  local t berry=0
  t=$(cat)
  case "$t" in *$'\n__metadata:'*|__metadata:*) berry=1 ;; esac
  printf '%s\n' "$t" | awk -v berry="$berry" 'function flush(  b, u, w) {
         if (n != "" && v != "") {
           b = n; sub(/^.*\//, "", b); u = r; gsub(/"/, "", u); sub(/#[0-9a-f]*$/, "", u)
           if (!berry && q == "" && (u == "https://registry.yarnpkg.com/" n "/-/" b "-" v ".tgz" || u == "https://registry.npmjs.org/" n "/-/" b "-" v ".tgz")) print n "@" v
           else if (berry && r == "" && q == n "@npm:" v) print n "@" v
           else if (r ~ /^"?https?:/ || q ~ /@npm:/) print "!" n "@" v
         }
         n = v = r = q = ""
       }
       /^$/ { flush(); next }
       /^[^ #]/ && /:$/ { flush(); h = $0; sub(/:$/, "", h); gsub(/"/, "", h); sub(/,.*/, "", h)
                         i = match(h, /@[^@]*$/); n = (i > 1) ? substr(h, 1, i - 1) : h; next }
       /^  version:? / { v = $2; gsub(/"/, "", v) }
       /^  resolved / { r = $2 }
       /^  resolution:/ { q = $2; gsub(/"/, "", q) }
       END { flush() }'
}
parse_composer() {
  # Packagist's date is for the package of that name; it counts only for a package whose dist (and source, when given) is the GitHub repo of
  # that exact name, in a plain archive or repository URL: a URL with an encoded character, backslash, "@", query, fragment or "."/".." path
  # segment is not read; its URL must end in the lock's own reference, which the source's must equal. Any other source (a private repository, a fork, another host) is "!": UNKNOWN, to be checked by hand.
  jq -r 'def plain: test("%|\\\\|@|[?#]|/\\.\\.?(/|$)") | not;
    def repo(re): (. // "" | ascii_downcase) as $u | if ($u | plain) then (($u | capture(re)) // {r: ""}).r else "" end;
    def dist: repo("^https://(?:api\\.github\\.com/repos|codeload\\.github\\.com|github\\.com)/(?<r>[^/]+/[^/]+)/(?:zipball|tarball|archive|zip|tar\\.gz|legacy\\.zip|legacy\\.tar\\.gz)/[a-z0-9._/-]+$");
    def src: repo("^https://github\\.com/(?<r>[^/]+/[^/]+?)(?:\\.git)?$");
    [.packages[]?, ."packages-dev"[]?]
    | .[] | select(.name != null and ((.version // "") | test("^v?[0-9]")) and ((.dist.type // "") != "path"))
    | (.name | ascii_downcase) as $n
    | ((.dist.reference // "" | ascii_downcase) as $ref
       | $ref != "" and ((.dist.url // "" | ascii_downcase) | endswith("/" + $ref))
         and (.source.reference == null or (.source.reference | ascii_downcase) == $ref)) as $same
    | ($same and (.dist.url | dist) == $n and (.source.url == null or (.source.url | src) == $n)) as $ok
    | "\(if $ok then "" else "!" end)\(.name)@\(.version | ltrimstr("v"))"' 2>/dev/null || true
}
parse_gemfile() { # the GEM sections' specs (4-space lines); PATH and GIT sections skipped; a platform suffix dropped. A section counts as
                  # rubygems.org only when that is its single remote (a section with several sources can't say where a gem came from)
  awk 'function flush(  i, f) { f = (nr == 1 && remote ~ /^https:\/\/rubygems\.org\/?$/) ? "" : "!"
                                for (i = 1; i <= k; i++) print f buf[i]; k = 0; nr = 0; remote = ""; sect = "" }
       /^[A-Z]+$/ { flush(); sect = $0; next }
       /^$/ { flush(); next }
       sect == "GEM" && /^  remote:/ { nr++; remote = $2; next }
       sect == "GEM" && /^    [^ ]/ { v = $2; gsub(/[()]/, "", v); sub(/-.*/, "", v); buf[++k] = $1 "@" v }
       END { flush() }'
}
parse_nuget() {
  jq -r '[.dependencies[]? | to_entries[] | select(.value.type != "Project" and .value.resolved != null)
          | "\(.key)@\(.value.resolved)"] | unique[]' 2>/dev/null || true
}
parse_pipfile() {
  jq -r '[(.default // {}), (.develop // {})] | .[] | to_entries[]
    | select((.value.version // "") | startswith("=="))
    | "\(.key)@\(.value.version | ltrimstr("=="))"' 2>/dev/null || true
}
parse_swift() { # Package.resolved v1 (object.pins, repositoryURL) and v2 or v3 (pins, location); only pins at a version; the entry is the pinned revision (a file's version is only a claim)
  jq -r '(.pins // .object.pins // [])[]
    | select((.state.version // "") != "")
    | ((.location // .repositoryURL) | sub("\\.git$"; "") | sub("^https?://(www\\.)?github\\.com/"; "")) as $n
    | "\($n)@\(.state.revision // .state.version)"' 2>/dev/null || true
}
parse_gradlelock() { # gradle.lockfile: group:artifact:version=configurations
  awk -F'[:=]' '!/^#/ && NF >= 3 && $3 ~ /^[0-9]/ { print $1 ":" $2 "@" $3 }'
}
parse_gradlebuild() { # build.gradle and build.gradle.kts: 'group:artifact:version' strings with a literal version
  grep -oE "['\"][A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+:[0-9][A-Za-z0-9_.+-]*['\"]" 2>/dev/null | tr -d "'\"" \
    | awk -F: '{ print $1 ":" $2 "@" $3 }' || true
}
parse_pom() { # pom.xml: <dependency> and <plugin> with a literal version or a ${property} the same file sets; BOM-managed ones skipped
  need node   # no perl on the Linux targets (D66); Node is what steward itself runs on
  node -e '
    const x = require("fs").readFileSync(0, "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const p = {}, pm = /<properties>([\s\S]*?)<\/properties>/.exec(x);
    if (pm) for (const m of pm[1].matchAll(/<([\w.-]+)>\s*([^<]+?)\s*<\/\1>/g)) p[m[1]] = m[2];
    const val = (b, t) => { const m = new RegExp("<" + t + ">\\s*([^<]+?)\\s*</" + t + ">").exec(b); return m ? m[1] : undefined; };
    for (const m of x.matchAll(/<(dependency|plugin)>([\s\S]*?)<\/\1>/g)) {
      const b = m[2].replace(/<exclusions>[\s\S]*?<\/exclusions>/g, "");
      const g = val(b, "groupId") ?? (m[1] === "plugin" ? "org.apache.maven.plugins" : undefined), a = val(b, "artifactId");
      let v = val(b, "version");
      if (g === undefined || a === undefined || v === undefined) continue;
      v = v.replace(/\$\{([^}]+)\}/g, (all, k) => (k in p ? p[k] : all));
      if (/^[0-9]/.test(v)) console.log(g + ":" + a + "@" + v);
    }' 2>/dev/null || true
}
parse_actions() { # workflow files: uses: owner/repo[/path]@ref (a commit, tag or branch); local and docker:// uses have no owner/repo@ref
  grep -oE 'uses:[[:space:]]*[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(/[A-Za-z0-9_./-]+)?@[A-Za-z0-9_./-]+' 2>/dev/null \
    | sed -E 's/^uses:[[:space:]]*//' | sed -E 's|^([^/@]+/[^/@]+)(/[^@]*)?@|\1@|' || true
}
parse_docker() { # FROM lines: image@tag (latest when none); stages, scratch and ARG-built names skipped
  awk '{ u = toupper($1) }
       u == "FROM" { i = 2; while ($i ~ /^--/) i++; img = $i; a = ""
                     for (j = i + 1; j < NF; j++) if (toupper($j) == "AS") a = tolower($(j + 1))
                     if (img == "" || img ~ /\$/ || tolower(img) == "scratch" || (img in stage)) { if (a != "") stage[a] = 1; next }
                     if (a != "") stage[a] = 1
                     sub(/@sha256:.*/, "", img)
                     slash = 0; for (k = length(img); k > 0; k--) if (substr(img, k, 1) == "/") { slash = k; break }
                     colon = 0; for (k = length(img); k > slash; k--) if (substr(img, k, 1) == ":") { colon = k; break }
                     if (colon) print substr(img, 1, colon - 1) "@" substr(img, colon + 1); else print img "@latest" }'
}

kind_of() {
  case "$1" in
    .github/workflows/*.yml|.github/workflows/*.yaml|*/.github/workflows/*.yml|*/.github/workflows/*.yaml) echo actions; return ;;
  esac
  case "${1##*/}" in
    pnpm-lock.yaml|aube-lock.yaml) echo pnpm ;;
    package-lock.json|npm-shrinkwrap.json) echo npm ;;
    Cargo.lock) echo cargo ;;
    go.sum) echo gosum ;;
    uv.lock|poetry.lock) echo pytoml ;;
    requirements*.txt|*-requirements.txt|*_requirements.txt) echo requirements ;;
    yarn.lock) echo yarn ;;
    composer.lock) echo composer ;;
    Gemfile.lock) echo gemfile ;;
    packages.lock.json) echo nuget ;;
    Pipfile.lock) echo pipfile ;;
    Package.resolved) echo swift ;;
    gradle.lockfile) echo gradlelock ;;
    build.gradle|build.gradle.kts) echo gradlebuild ;;
    pom.xml) echo pom ;;
    Dockerfile|Dockerfile.*|*.Dockerfile|Containerfile|Containerfile.*) echo docker ;;
    *) echo "" ;;
  esac
}

# --- registry lookups: name version -> ISO timestamp, or "" -----------------------------------
date_npm() {
  local f
  f="$work/npm-$(printf '%s' "$1" | tr '/@' '__')"
  [ -s "$f" ] || curl -fsS "https://registry.npmjs.org/$(printf '%s' "$1" | sed 's|/|%2F|')" >"$f" 2>/dev/null || true
  jq -r --arg v "$2" '.time[$v] // empty' "$f" 2>/dev/null || true
}
date_crates() {
  sleep 1 # crates.io asks API clients for at most one request per second
  curl -fsS -A "$ua" "https://crates.io/api/v1/crates/$1/$2" 2>/dev/null | jq -r '.version.created_at // empty' 2>/dev/null || true
}
go_escape() { printf '%s' "$1" | sed 's/[A-Z]/!&/g' | tr '[:upper:]' '[:lower:]'; }
date_go() {
  curl -fsS "https://proxy.golang.org/$(go_escape "$1")/@v/$(go_escape "$2").info" 2>/dev/null \
    | jq -r '.Time // empty' 2>/dev/null || true
}
date_pypi() {
  curl -fsSL "https://pypi.org/pypi/$1/$2/json" 2>/dev/null \
    | jq -r '[.urls[].upload_time_iso_8601] | min // empty' 2>/dev/null || true
}

date_rubygems() {
  curl -fsS "https://rubygems.org/api/v2/rubygems/$1/versions/$2.json" 2>/dev/null | jq -r '.created_at // empty' 2>/dev/null || true
}
date_packagist() { # the p2 metadata lists every release with its time; a v prefix is dropped in the lock, so match both
  curl -fsSL "https://repo.packagist.org/p2/$1.json" 2>/dev/null \
    | jq -r --arg n "$1" --arg v "$2" '[.packages[$n][]? | select(.version == $v or .version == "v" + $v) | .time] | first // empty' 2>/dev/null || true
}
date_nuget() { # the registration leaf for one id and version; ids and versions are lower case in the URL
  local id ver
  id=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]'); ver=$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')
  curl -fsSL --compressed "https://api.nuget.org/v3/registration5-gz-semver2/$id/$ver.json" 2>/dev/null \
    | jq -r '.published // empty' 2>/dev/null || true
}
epoch_iso() { jq -rn --argjson ms "$1" '($ms / 1000) | floor | todate' 2>/dev/null || true; }
date_maven() { # Maven Central's search index keeps the upload time (milliseconds) of each group:artifact:version
  local g=${1%%:*} a=${1#*:} ms
  ms=$(curl -fsS "https://search.maven.org/solrsearch/select?q=g:%22$g%22+AND+a:%22$a%22+AND+v:%22$2%22&core=gav&rows=1&wt=json" 2>/dev/null \
    | jq -r '.response.docs[0].timestamp // empty' 2>/dev/null || true)
  [ -z "$ms" ] || epoch_iso "$ms"
}
date_docker() { # Docker Hub only (no host, or docker.io): the time the tag was last pushed. A moving tag (node:22) has a recent push even when
                # the version is old: that is what a Dockerfile change would pull in. Other registries have no public answer: UNKNOWN
  local img=$1 first repo
  first=${img%%/*}
  case "$img" in
    docker.io/*) repo=${img#docker.io/} ;;
    */*) case "$first" in *.*|*:*|localhost) return 0 ;; esac; repo=$img ;;
    *) repo="library/$img" ;;
  esac
  case "$repo" in library/*|*/*) ;; *) repo="library/$repo" ;; esac
  curl -fsS "https://hub.docker.com/v2/repositories/$repo/tags/$2" 2>/dev/null | jq -r '.tag_last_pushed // .last_updated // empty' 2>/dev/null || true
}
date_github() { # date_github OWNER/REPO REF: the commit date of a commit, tag or branch. The names come from a file under review, so they are
                # checked before they make a URL. GITHUB_TOKEN or GH_TOKEN raises the rate limit; it goes to curl as a config line on stdin,
                # never as an argument, so it is not in `ps` output
  local tok=${GITHUB_TOKEN:-${GH_TOKEN:-}} url out
  case "$1" in */*/*|*[!A-Za-z0-9_./-]*|/*|*/|*..*|.*/*|*/.) return 0 ;; esac
  case "$1" in */*) ;; *) return 0 ;; esac
  case "$2" in ''|*[!A-Za-z0-9_./+-]*|/*|*/|*//*|*..*) return 0 ;; esac
  url="https://api.github.com/repos/$1/commits/$2"
  if [ -n "$tok" ]; then
    out=$(printf 'header = "Authorization: Bearer %s"\n' "$tok" | curl -fsS --path-as-is -g -K - -H 'Accept: application/vnd.github+json' "$url" 2>/dev/null || true)
  else
    out=$(curl -fsS --path-as-is -g -H 'Accept: application/vnd.github+json' "$url" 2>/dev/null || true)
  fi
  printf '%s' "$out" | jq -r '.commit.committer.date // empty' 2>/dev/null || true
}
date_swift() { # GitHub packages only (owner/repo): the commit date of the tag, tried as the version and as v + version
  local d
  case "$1" in */*) ;; *) return 0 ;; esac
  case "$1" in *://*|*.*/*) return 0 ;; esac
  d=$(date_github "$1" "$2")
  [ -n "$d" ] || d=$(date_github "$1" "v$2")
  [ -z "$d" ] || printf '%s\n' "$d"
}
date_actions() { # a pinned commit, or a tag or branch (which moves: its date is its newest commit's)
  date_github "$1" "$2"
}

# --- --coverage: what a folder holds, and whether this script can age-check it ---------------
# One row per manifest or lockfile: ecosystem, path, status, note. Status: checked (read in full), partial (read, with the limits in the
# note), manual (not read: the note says where to look), covered (a manifest whose lockfile is checked), none (a manifest with no lockfile,
# so there is no pinned version to age-check). Nothing here touches the network.
coverage() {
  local root=$1 f rel base dir l eco status note found
  [ -d "$root" ] || die "no such folder: $root"
  root=${root%/}
  lock_beside() { # lock_beside DIR NAME... -> the first lockfile in DIR or the nearest folder above it (a workspace keeps one at its top)
    local d=$1; shift; local n
    while :; do
      for n in "$@"; do [ ! -e "$d/$n" ] || { printf '%s' "$n"; return 0; }; done
      [ "$d" != "$root" ] && [ "$d" != "/" ] && [ "$d" != "." ] || break
      d=${d%/*}
    done
    return 1
  }
  find "$root" -maxdepth 6 \( -name node_modules -o -name .git -o -name target -o -name vendor -o -name .venv -o -name Pods -o -name build -o -name dist \) -prune -o -type f -print 2>/dev/null | sort | {
    found=" "
    while IFS= read -r f; do
      rel=${f#"$root"/}; base=${f##*/}; dir=${f%/*}; eco="" status="" note=""
      case "$f" in
        */.github/workflows/*.yml|*/.github/workflows/*.yaml) eco=actions status=partial note="uses: pins by the commit date of their ref; a tag that moves shows its newest commit; GitHub rate limits apply" ;;
        *) case "$base" in
          pnpm-lock.yaml|aube-lock.yaml|package-lock.json|npm-shrinkwrap.json|yarn.lock) eco=node status=checked ;;
          package.json) eco=node
            if l=$(lock_beside "$dir" pnpm-lock.yaml aube-lock.yaml package-lock.json npm-shrinkwrap.json yarn.lock); then status=covered note="by $l"
            else status=none note="no lockfile: versions are ranges"; fi ;;
          Cargo.lock) eco=rust status=checked ;;
          Cargo.toml) eco=rust
            if l=$(lock_beside "$dir" Cargo.lock); then status=covered note="by $l"; else status=none note="no Cargo.lock"; fi ;;
          go.sum) eco=go status=checked ;;
          go.mod) eco=go
            if l=$(lock_beside "$dir" go.sum); then status=covered note="by $l"; else status=none note="no go.sum"; fi ;;
          uv.lock|poetry.lock|Pipfile.lock) eco=python status=checked ;;
          requirements*.txt|*-requirements.txt|*_requirements.txt) eco=python status=partial note="only == pins are read" ;;
          pyproject.toml) eco=python
            if l=$(lock_beside "$dir" uv.lock poetry.lock Pipfile.lock); then status=covered note="by $l"; else status=none note="no lockfile"; fi ;;
          composer.lock) eco=php status=checked ;;
          composer.json) eco=php
            if l=$(lock_beside "$dir" composer.lock); then status=covered note="by $l"; else status=none note="no composer.lock"; fi ;;
          Gemfile.lock) eco=ruby status=checked ;;
          Gemfile) eco=ruby
            if l=$(lock_beside "$dir" Gemfile.lock); then status=covered note="by $l"; else status=none note="no Gemfile.lock"; fi ;;
          packages.lock.json) eco=dotnet status=checked ;;
          *.csproj|*.fsproj|*.vbproj|Directory.Packages.props) eco=dotnet
            if l=$(lock_beside "$dir" packages.lock.json); then status=covered note="by $l"; else status=none note="no packages.lock.json (set RestorePackagesWithLockFile to get one)"; fi ;;
          Package.resolved) eco=swift status=partial note="GitHub packages at a version only" ;;
          Package.swift) eco=swift
            if l=$(lock_beside "$dir" Package.resolved); then status=covered note="by $l"; else status=none note="no Package.resolved"; fi ;;
          pom.xml) eco=jvm status=partial note="literal and same-file property versions; BOM-managed ones are not read" ;;
          gradle.lockfile) eco=jvm status=checked ;;
          build.gradle|build.gradle.kts) eco=jvm status=partial note="'group:artifact:version' strings with a literal version" ;;
          libs.versions.toml) eco=jvm status=manual note="version catalogs are not read; see ecosystems/jvm.md" ;;
          Dockerfile|Dockerfile.*|*.Dockerfile|Containerfile|Containerfile.*) eco=docker status=partial note="Docker Hub tags only; other registries are UNKNOWN" ;;
          docker-compose*.yml|docker-compose*.yaml|compose.yml|compose.yaml) eco=docker status=manual note="image: lines are not read; see ecosystems/actions-docker.md" ;;
        esac ;;
      esac
      [ -n "$eco" ] || continue
      printf '%s\t%s\t%s\t%s\n' "$eco" "$rel" "$status" "$note"
      case "$found" in *" $eco "*) ;; *) found="$found$eco " ;; esac
    done
    printf 'coverage: ecosystems found:%s\n' "${found% }" >&2
  }
}

if [ "$mode" = coverage ]; then coverage "$covdir"; exit 0; fi

# --- main ------------------------------------------------------------------------------------
total=0 under=0 unknown=0 seen=0
while IFS= read -r path; do
  [ -n "$path" ] || continue
  kind=$(kind_of "$path")
  [ -n "$kind" ] || continue
  seen=$((seen + 1))
  get_file "$mb" "$path" | "parse_$kind" | sort -u >"$work/old"
  get_file "$head" "$path" | "parse_$kind" | sort -u >"$work/new"
  comm -13 "$work/old" "$work/new" >"$work/added"
  while IFS= read -r nv; do
    [ -n "$nv" ] || continue
    foreign=""
    case "$nv" in '!'*) foreign=1; nv=${nv#!} ;; esac
    name=${nv%@*} ver=${nv##*@}
    d=""
    # names and versions of the newer readers come from a file under review: one with a character that could change a registry URL
    # is not looked up (UNKNOWN)
    case "$kind" in
      yarn|composer|gemfile|nuget|pipfile|pom|gradlelock|gradlebuild|docker|swift|actions)
        case "$nv" in *[!A-Za-z0-9._@/:+~%-]*|*..*) foreign=1 ;; esac ;;
    esac
    if [ -z "$foreign" ]; then
      case "$kind" in
        pnpm|npm) d=$(date_npm "$name" "$ver") ;;
        cargo) d=$(date_crates "$name" "$ver") ;;
        gosum) d=$(date_go "$name" "$ver") ;;
        pytoml|requirements|pipfile) d=$(date_pypi "$name" "$ver") ;;
        yarn) d=$(date_npm "$name" "$ver") ;;
        composer) d=$(date_packagist "$name" "$ver") ;;
        gemfile) d=$(date_rubygems "$name" "$ver") ;;
        nuget) d=$(date_nuget "$name" "$ver") ;;
        pom|gradlelock|gradlebuild) d=$(date_maven "$name" "$ver") ;;
        docker) d=$(date_docker "$name" "$ver") ;;
        swift) d=$(date_swift "$name" "$ver") ;;
        actions) d=$(date_actions "$name" "$ver") ;;
      esac
    fi
    total=$((total + 1))
    if [ -z "$d" ]; then
      flag=UNKNOWN age="?"; unknown=$((unknown + 1))
    else
      age=$(iso_age_days "$d")
      # Compare on the seconds-precision prefix; registries differ in fractional digits.
      if [ "$(printf '%.19s' "$d")" \> "$(printf '%.19s' "$cutoff")" ]; then
        flag=UNDER; under=$((under + 1))
      else
        flag=OK
      fi
    fi
    printf '%s\t%s\t%s\t%s\t%s\n' "$path" "$nv" "${d:--}" "$age" "$flag"
  done <"$work/added"
done <"$work/files"

printf 'lock-age: %s changed lockfile(s), %s new entries, %s UNDER (published after %s), %s UNKNOWN\n' \
  "$seen" "$total" "$under" "$cutoff" "$unknown" >&2
[ "$under" -eq 0 ]
