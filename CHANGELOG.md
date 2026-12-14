# Changelog

All notable changes to workstation-steward. From 0.1.0 on, release-please writes each release's section from the
Conventional Commit titles of the pull requests merged since the one before it (D46).

## [0.18.0](https://github.com/pacphi/workstation-steward/compare/v0.17.0...v0.18.0) (2026-12-14)


### Features

* **brief:** say when a Node security release is out ([#189](https://github.com/pacphi/workstation-steward/issues/189)) ([b96de3a](https://github.com/pacphi/workstation-steward/commit/b96de3a7b755eef2338b540402d7849a8123d8dc))
* **pr-consolidation:** age-check more lockfiles, and say what a repo holds that it can't read ([#190](https://github.com/pacphi/workstation-steward/issues/190)) ([9be03b7](https://github.com/pacphi/workstation-steward/commit/9be03b7c8b2c7397af79a7a2a3aacbc42cb0be77))


### Bug Fixes

* **brief:** don't offer to finish a repin the release channel has already moved past ([#186](https://github.com/pacphi/workstation-steward/issues/186)) ([36a1abd](https://github.com/pacphi/workstation-steward/commit/36a1abd45372335f83d14f3f270bcb3273b45755))


### Tests

* run just test against the example instance; make the hostname test machine-independent ([#191](https://github.com/pacphi/workstation-steward/issues/191)) ([6a6cf79](https://github.com/pacphi/workstation-steward/commit/6a6cf79634a107614af08c6098237cd1828e6f96))

## [0.17.0](https://github.com/pacphi/workstation-steward/compare/v0.16.0...v0.17.0) (2026-12-14)


### Features

* **ai-tooling:** qualify stock AQE 3.15.27 with no patches ([#184](https://github.com/pacphi/workstation-steward/issues/184)) ([69162fa](https://github.com/pacphi/workstation-steward/commit/69162fafed1060d96741401e262a3c838398ac0a))


### Bug Fixes

* **ai-tooling:** fix and check each Codex server's script path per project, by policy ([#178](https://github.com/pacphi/workstation-steward/issues/178)) ([8ed11bb](https://github.com/pacphi/workstation-steward/commit/8ed11bbb3ca152cb825b248cc61076296f221d41))
* **ai-tooling:** move Brain's Codex plugin with the mise pin, as one gated step ([#177](https://github.com/pacphi/workstation-steward/issues/177)) ([358eb45](https://github.com/pacphi/workstation-steward/commit/358eb45f9310e2ce8a703070f3bac0a3a7cc3d26))
* **ai-tooling:** move what a tool's move leaves behind, for tools that opt in, with a plan and an undo ([#179](https://github.com/pacphi/workstation-steward/issues/179)) ([ca87040](https://github.com/pacphi/workstation-steward/commit/ca87040644b9e5d09591cda986fb0950ae33467f))
* **ai-tooling:** record Brain KB signatures and check Brain health in drift ([#176](https://github.com/pacphi/workstation-steward/issues/176)) ([7e2ac45](https://github.com/pacphi/workstation-steward/commit/7e2ac45981f9e0479a955f94052dd565725769e8))


### Documentation

* **examples:** the AI tooling add-on's tools and more, commented out, with what each needed ([#172](https://github.com/pacphi/workstation-steward/issues/172)) ([9c90c1d](https://github.com/pacphi/workstation-steward/commit/9c90c1daf6fe5653a10f8121cccef6c64f033b54))

## [0.16.0](https://github.com/pacphi/workstation-steward/compare/v0.15.0...v0.16.0) (2026-12-10)


### Features

* **updaters:** an [[updater]] that follows a mise pin, and Brain's hooks as the first (D110) ([#170](https://github.com/pacphi/workstation-steward/issues/170)) ([18753f4](https://github.com/pacphi/workstation-steward/commit/18753f492e97a0e3201202d0820d8618e1e63587))

## [0.15.0](https://github.com/pacphi/workstation-steward/compare/v0.14.0...v0.15.0) (2026-12-09)


### Features

* **projects:** AQE 3.15.25 outcome hooks in the onboarding profile ([#168](https://github.com/pacphi/workstation-steward/issues/168)) ([99db97f](https://github.com/pacphi/workstation-steward/commit/99db97f7c28eb144ae8be785b3943456018bd884))

## [0.14.0](https://github.com/pacphi/workstation-steward/compare/v0.13.0...v0.14.0) (2026-12-09)


### Features

* **ai-tooling:** retire the AQE bootstrap patch from 3.15.25; stores are repaired instead ([#167](https://github.com/pacphi/workstation-steward/issues/167)) ([8ae428a](https://github.com/pacphi/workstation-steward/commit/8ae428a83942091d372bdc595640e84d4caa8a2b))
* **release:** the chat-history-cleanup skill as a release zip, and Cast Off's path to it (D108) ([#159](https://github.com/pacphi/workstation-steward/issues/159)) ([706ac2e](https://github.com/pacphi/workstation-steward/commit/706ac2e4694ae8c0b5dcf88dbe959f9c63614c53))


### Bug Fixes

* **sc:** cover a pinned release's exact-pinned dependencies in the install-hybrids cutoff ([#165](https://github.com/pacphi/workstation-steward/issues/165)) ([7348c2e](https://github.com/pacphi/workstation-steward/commit/7348c2ea8a5113f8c9325980bbe62ffd9bbc99f9))
* **skills:** name the machine by its ComputerName in the skill audit ([#163](https://github.com/pacphi/workstation-steward/issues/163)) ([efc3238](https://github.com/pacphi/workstation-steward/commit/efc32388d9313b6fd75a95e73eaecbf77cd10d48))

## [0.13.0](https://github.com/pacphi/workstation-steward/compare/v0.12.2...v0.13.0) (2026-12-03)


### Features

* **skills:** chat-history-cleanup, a yearly claude.ai chat history cleanup (D107) ([#156](https://github.com/pacphi/workstation-steward/issues/156)) ([9091a85](https://github.com/pacphi/workstation-steward/commit/9091a8531baacb4b3a8b7dd42bde5585be9407d7))

## [0.12.2](https://github.com/pacphi/workstation-steward/compare/v0.12.1...v0.12.2) (2026-12-01)


### Bug Fixes

* **projects:** discovery skips SwiftPM's .build folder ([#154](https://github.com/pacphi/workstation-steward/issues/154)) ([c9a67fb](https://github.com/pacphi/workstation-steward/commit/c9a67fb4df3b50c64eab88b61e8a89240be8d033))

## [0.12.1](https://github.com/pacphi/workstation-steward/compare/v0.12.0...v0.12.1) (2026-12-01)


### Bug Fixes

* **skill-audit:** skills named inside a recommendation stay in the line ([#152](https://github.com/pacphi/workstation-steward/issues/152)) ([eeaa350](https://github.com/pacphi/workstation-steward/commit/eeaa3509039ae33ef43513bf6f70d2c1fbcc7534))

## [0.12.0](https://github.com/pacphi/workstation-steward/compare/v0.11.0...v0.12.0) (2026-12-01)


### Features

* **skills:** project-files-cleanup skill for Claude project files (D97) ([#138](https://github.com/pacphi/workstation-steward/issues/138)) ([ca43ebb](https://github.com/pacphi/workstation-steward/commit/ca43ebbf43102e2ec497d4d4961b042a3ed85033))
* **skills:** skill-audit skill: every AI tool's skills on one page (D106) ([#149](https://github.com/pacphi/workstation-steward/issues/149)) ([23c65c7](https://github.com/pacphi/workstation-steward/commit/23c65c7d52f5f28e5e0415956f4591b20a1c6af7))

## [0.11.0](https://github.com/pacphi/workstation-steward/compare/v0.10.1...v0.11.0) (2026-12-01)


### Features

* a dated [[updater]] gates a tool that installs itself, Claude Code first (D72) ([#96](https://github.com/pacphi/workstation-steward/issues/96)) ([c87c669](https://github.com/pacphi/workstation-steward/commit/c87c669a3b2702273a86c3c9b7df555ff5077e17))
* apt upgrades through sudo at your terminal, or handed over and finished with --resume (parity 1b) ([#102](https://github.com/pacphi/workstation-steward/issues/102)) ([ad725e4](https://github.com/pacphi/workstation-steward/commit/ad725e467e8a08ae99e7b0956730e5955ab422fd))
* apt's oldest and newest rows with Mint and LMDE, every row in CI from one list, and linux-test --e2e (parity 1c) ([#103](https://github.com/pacphi/workstation-steward/issues/103)) ([9f80e41](https://github.com/pacphi/workstation-steward/commit/9f80e41b181a3a74fb7ea2df7ac9ab4d379529c8))
* dnf upgrades through sudo at your terminal, pinned to the exact build, with apt's way back (parity dnf 1b) ([#113](https://github.com/pacphi/workstation-steward/issues/113)) ([764eb97](https://github.com/pacphi/workstation-steward/commit/764eb97bd3629f00e6f892aad2c678648553421b))
* know the Linux distribution and family, and host.toml's families key (parity 0.1) ([#84](https://github.com/pacphi/workstation-steward/issues/84)) ([3766b1d](https://github.com/pacphi/workstation-steward/commit/3766b1d54d05f4119f81a47c4eed1fd3913de53b))
* **linux:** kept packages, the way back to the exact build on every distro (D88) ([#120](https://github.com/pacphi/workstation-steward/issues/120)) ([48205fc](https://github.com/pacphi/workstation-steward/commit/48205fc77460f58dd4a34a05779f7d9050794206))
* **linux:** Milestone 2 for apt, dnf and zypper: browsers, vendored Node, distrusted roots, apps, Flatpak and Snap (parity 2.1 to 2.4) ([#142](https://github.com/pacphi/workstation-steward/issues/142)) ([e6e3f96](https://github.com/pacphi/workstation-steward/commit/e6e3f96254f5772b366a5614c2c4a3cbd9db2224))
* OS updates on the Debian family, read-only, and apt done (parity 1e) ([#108](https://github.com/pacphi/workstation-steward/issues/108)) ([62d9303](https://github.com/pacphi/workstation-steward/commit/62d93030e56b2b2e5b6f9df8df53fb98adb98401))
* **os-updates:** Fedora restart, newer release and end of support (dnf 1e, D84) ([#115](https://github.com/pacphi/workstation-steward/issues/115)) ([edc568d](https://github.com/pacphi/workstation-steward/commit/edc568d0adc45abdecd713d8ded30e753c1b8bf3))
* package sources with one contract; the plan and the audit judge them in one place (parity 0.2) ([#86](https://github.com/pacphi/workstation-steward/issues/86)) ([a7b197d](https://github.com/pacphi/workstation-steward/commit/a7b197dd77bcdfd4a7e8a59ce7071c76e7038781))
* **sc:** [[hold]] keeps one named tool where it is until a date (D93) ([#131](https://github.com/pacphi/workstation-steward/issues/131)) ([9871e67](https://github.com/pacphi/workstation-steward/commit/9871e67513e92c643807df8edd09881abf7d46ab))
* **sc:** OS updates on openSUSE (zypper 1e, D98); Leap 16.1 row; Tumbleweed ARM e2e and zypper 1d results ([#139](https://github.com/pacphi/workstation-steward/issues/139)) ([f0e5775](https://github.com/pacphi/workstation-steward/commit/f0e5775545709cb9b72d88a6a963df3482b8e4cc))
* **sc:** the audit reads Cursor Agent's newest version, held to the gate (D96) ([#134](https://github.com/pacphi/workstation-steward/issues/134)) ([87c635e](https://github.com/pacphi/workstation-steward/commit/87c635ec44144b49e3d44bebe9d8c428d7d917dc))
* **sc:** the audit reads Hermes Agent's own update check (D95) ([#133](https://github.com/pacphi/workstation-steward/issues/133)) ([2924680](https://github.com/pacphi/workstation-steward/commit/29246804a939535b538d4838203c8a19e9094121))
* steward sc vulns-fix and steward sc isolate: fix what can be fixed, switch off what can't (D70) ([#93](https://github.com/pacphi/workstation-steward/issues/93)) ([7c06f7b](https://github.com/pacphi/workstation-steward/commit/7c06f7b505cf3c67f84dc30137d4a3bfb461c679))
* steward sc vulns: known vulnerabilities in what the steward installs, with the coverage it could read (D69) ([#92](https://github.com/pacphi/workstation-steward/issues/92)) ([89aece0](https://github.com/pacphi/workstation-steward/commit/89aece0a4860de68790d177b81795f22293e2c30))
* test each Linux distribution locally, in throwaway containers (parity 0.9) ([#87](https://github.com/pacphi/workstation-steward/issues/87)) ([28c552c](https://github.com/pacphi/workstation-steward/commit/28c552c323e4d6442c4e9a0845c65ece6330f293))
* the apt source, read-only: Debian, Ubuntu and Mint packages dated and judged by the gate (parity 1a) ([#101](https://github.com/pacphi/workstation-steward/issues/101)) ([b767c6d](https://github.com/pacphi/workstation-steward/commit/b767c6d124f224cea00e79f4ee59c83fbcdb5877))
* the dnf source, read-only: Fedora packages dated by Bodhi and judged by the gate (parity dnf 1a) ([#112](https://github.com/pacphi/workstation-steward/issues/112)) ([b232f22](https://github.com/pacphi/workstation-steward/commit/b232f229e3e8605811e2968f966a58f4ce6cd87c))
* the install check as a matrix from a ref, on the Mac and every Linux row (parity 1d) ([#107](https://github.com/pacphi/workstation-steward/issues/107)) ([d243db6](https://github.com/pacphi/workstation-steward/commit/d243db6b3725871b512910cc9507bfb019ed8cc4))
* the steward runs on Linux with apt, dnf and zypper ("say it", D104) ([#143](https://github.com/pacphi/workstation-steward/issues/143)) ([227b51c](https://github.com/pacphi/workstation-steward/commit/227b51c6d6a5b5b707a71fdb9ee94aa9662ce391))
* **tools:** just pin-mise &lt;version&gt; pins mise in the workflows and matrix.json (D94) ([#132](https://github.com/pacphi/workstation-steward/issues/132)) ([288593c](https://github.com/pacphi/workstation-steward/commit/288593c774a59e11f1f296dcb68da41d58ca376f))
* **zypper:** Leap upgrade through the sudo hand-off, rollback with --oldpackage (parity zypper 1b, D86) ([#118](https://github.com/pacphi/workstation-steward/issues/118)) ([944d54a](https://github.com/pacphi/workstation-steward/commit/944d54ac6f494c6d7578cccaac6def048c8a0716))
* **zypper:** read-only source for openSUSE Leap, dated by patch issue time (parity zypper 1a, D85) ([#117](https://github.com/pacphi/workstation-steward/issues/117)) ([69852c0](https://github.com/pacphi/workstation-steward/commit/69852c0eddcfedd0beceabcc7d8f006386e5b583))
* **zypper:** Tumbleweed on ARM, the live ports snapshot gated by its publish time (D91) ([#129](https://github.com/pacphi/workstation-steward/issues/129)) ([779028e](https://github.com/pacphi/workstation-steward/commit/779028e5d45ecf28580d3109a22345b91b132aab))
* **zypper:** Tumbleweed snapshot mode on x86_64 (D90) ([#126](https://github.com/pacphi/workstation-steward/issues/126)) ([8acceca](https://github.com/pacphi/workstation-steward/commit/8accecacbe2da0d34910d4df7fecba6232cc0885))


### Bug Fixes

* a machine without Homebrew or an app folder no longer fails the audit; the tests run on Linux too (parity 0.8) ([#100](https://github.com/pacphi/workstation-steward/issues/100)) ([897a3af](https://github.com/pacphi/workstation-steward/commit/897a3af6d45b6e497265621ef783fa84f402ecc6))
* distrusted roots found on Linux too: the family's system bundle, Linuxbrew's and Node's (parity 0.5) ([#90](https://github.com/pacphi/workstation-steward/issues/90)) ([66384b8](https://github.com/pacphi/workstation-steward/commit/66384b84d3671d13e0edc45d587ce119acd8d794))
* **hybrids:** dependencies wait out the gate too (npm --before); read npm 12's time array (D89) ([#123](https://github.com/pacphi/workstation-steward/issues/123)) ([3d762b3](https://github.com/pacphi/workstation-steward/commit/3d762b36d9fd100fa2fd5e3a6176636da48e7e1f))
* indicators of compromise on Linux and macOS alike: /proc on Linux, environment markers apart, a coverage line, never a clean that couldn't look (parity 0.4) ([#89](https://github.com/pacphi/workstation-steward/issues/89)) ([83eadbc](https://github.com/pacphi/workstation-steward/commit/83eadbc82fa69a9e76aee756de2a6f321c4dcd81))
* steward doctor per platform: Linux's own prerequisites and install hints, sudo never run (parity 0.6) ([#91](https://github.com/pacphi/workstation-steward/issues/91)) ([2323030](https://github.com/pacphi/workstation-steward/commit/2323030b90e4fc000dbb557f98dae49121d0df0e))
* the doctor names a mise tool missing from your own toolchain, instead of an install that won't stick ([#95](https://github.com/pacphi/workstation-steward/issues/95)) ([361274b](https://github.com/pacphi/workstation-steward/commit/361274b0a4fa5699becb5fb87dc1c3ebe8cee5a3))
* the engine speaks of this machine, lists only what applies here, and names RuVector's add-on for its platform (parity 0.7) ([#97](https://github.com/pacphi/workstation-steward/issues/97)) ([c8a39d8](https://github.com/pacphi/workstation-steward/commit/c8a39d81e15b9b56ea697b5149df40660e62f1a0))
* the engine's shell runs on macOS, GNU and busybox alike; perl and lsof no longer needed (parity 0.3) ([#88](https://github.com/pacphi/workstation-steward/issues/88)) ([1de68ce](https://github.com/pacphi/workstation-steward/commit/1de68ce56ee4aecd1fc0d127ff3d297d4e94c519))


### Documentation

* the film's Act IV, Storm warnings, and commands shown whole ([#94](https://github.com/pacphi/workstation-steward/issues/94)) ([deb91d2](https://github.com/pacphi/workstation-steward/commit/deb91d2f77518f859da973b9f4c3d52c849d1bc6))

## [0.10.1](https://github.com/pacphi/workstation-steward/compare/v0.10.0...v0.10.1) (2026-10-31)


### Bug Fixes

* the session hook says how it raised a step, and a mention nobody saw comes back ([#80](https://github.com/pacphi/workstation-steward/issues/80)) ([d9ece23](https://github.com/pacphi/workstation-steward/commit/d9ece23b4bc2914fe2c7e4e250c3c28363f2df5d))


### Documentation

* the film as the GitHub Pages site, with the pilot that comes aboard ([#77](https://github.com/pacphi/workstation-steward/issues/77)) ([df2f0aa](https://github.com/pacphi/workstation-steward/commit/df2f0aaa465ac8654ff7a38b1e5bfb700c6c320d))

## [0.10.0](https://github.com/pacphi/workstation-steward/compare/v0.9.0...v0.10.0) (2026-10-31)


### Features

* a smaller command surface: tiers, groups, old names, and an eight-command help (D60) ([#72](https://github.com/pacphi/workstation-steward/issues/72)) ([7cbb381](https://github.com/pacphi/workstation-steward/commit/7cbb38122e44d991d6a7e35dcf022c2de8e371a4))
* bare steward shows the briefing: one process, the one next step, about 8x faster ([#69](https://github.com/pacphi/workstation-steward/issues/69)) ([eb5f50f](https://github.com/pacphi/workstation-steward/commit/eb5f50fc9d14a39fc099cae04c443a201b2356c8))
* bundled commands: ai fix, fleet tidy, projects apply and upgrade, one yes for all (D61) ([#73](https://github.com/pacphi/workstation-steward/issues/73)) ([74b2a9f](https://github.com/pacphi/workstation-steward/commit/74b2a9f10189c03cad1f0ef9bcbc03f220bd3cdb))
* steward brief names the one next step, read from disk without the network ([#62](https://github.com/pacphi/workstation-steward/issues/62)) ([ac8862c](https://github.com/pacphi/workstation-steward/commit/ac8862c3a6c20fad33d5c0fc01dd0495bde86c8a))
* steward brief refreshes its view in the background, read-only; nothing changes on its own (D57) ([#65](https://github.com/pacphi/workstation-steward/issues/65)) ([1ed2378](https://github.com/pacphi/workstation-steward/commit/1ed2378ac274eb51ce13737c6fc8760b1258a3cd))
* steward fix works the list, and the fix skill drives it (D59) ([#71](https://github.com/pacphi/workstation-steward/issues/71)) ([62f2c20](https://github.com/pacphi/workstation-steward/commit/62f2c20dc9669f7c6ec9ce4fb0ad48061987a37e))
* the engine labels who takes each step; [autonomy] and --unattended (D58) ([#70](https://github.com/pacphi/workstation-steward/issues/70)) ([d538fb0](https://github.com/pacphi/workstation-steward/commit/d538fb0ebad27c97733b2a5e9533fb6c1ed3b619))
* the steward plugin's session-start hook hands Claude the briefing, once, then quiet (D48) ([#67](https://github.com/pacphi/workstation-steward/issues/67)) ([52869fc](https://github.com/pacphi/workstation-steward/commit/52869fcbe5812330c2048bc5fe470ac8f44b761c))


### Bug Fixes

* docs match the shipped command surface; help and briefing wording ([#75](https://github.com/pacphi/workstation-steward/issues/75)) ([a0796c9](https://github.com/pacphi/workstation-steward/commit/a0796c95c6f44f72b79f75323de745b02ae5561d))
* progress everywhere, so no command looks hung ([#66](https://github.com/pacphi/workstation-steward/issues/66)) ([56f4619](https://github.com/pacphi/workstation-steward/commit/56f461981c62737b400b7b1561fd5f60f567052f))
* promote.sh refuses what a stopped run left behind, and runs with no AQE stores ([#63](https://github.com/pacphi/workstation-steward/issues/63)) ([d40c229](https://github.com/pacphi/workstation-steward/commit/d40c229abaa6381dc51df80d16d14bfa84902356))
* three writers get the plan, yes, backup, receipt and way back every writer has (D62) ([#74](https://github.com/pacphi/workstation-steward/issues/74)) ([d717968](https://github.com/pacphi/workstation-steward/commit/d717968baeb4ea27965b4027138e13e843a6a104))

## [0.9.0](https://github.com/pacphi/workstation-steward/compare/v0.8.1...v0.9.0) (2026-10-30)


### Features

* steward review and the banner show what the release-age gate holds back (D56) ([#59](https://github.com/pacphi/workstation-steward/issues/59)) ([df4a84c](https://github.com/pacphi/workstation-steward/commit/df4a84ca8d01f6f4366bef78cfac740cfb3b2cdd))


### Bug Fixes

* onboarding recognizes AQE 3.15.12 and 3.15.16 vendor files; the defaults follow the qualified release ([#60](https://github.com/pacphi/workstation-steward/issues/60)) ([e6be10e](https://github.com/pacphi/workstation-steward/commit/e6be10e48ad889933caca7da861aa99648c8c086))

## [0.8.1](https://github.com/pacphi/workstation-steward/compare/v0.8.0...v0.8.1) (2026-10-30)


### Maintenance

* rebuild known-units after qualifying ruflo 3.63.4 ([#55](https://github.com/pacphi/workstation-steward/issues/55)) ([8e68db1](https://github.com/pacphi/workstation-steward/commit/8e68db13580a8abe926e9f966ea7acf57907b7a7))

## [0.8.0](https://github.com/pacphi/workstation-steward/compare/v0.7.0...v0.8.0) (2026-10-30)


### Features

* ai drift flags a per-project tool switched on at user level ([#51](https://github.com/pacphi/workstation-steward/issues/51)) ([2f81309](https://github.com/pacphi/workstation-steward/commit/2f81309e1699664306db93e67c7a001af6b196d2))


### Bug Fixes

* config sync pulls and finishes a send around local edits git can combine ([#54](https://github.com/pacphi/workstation-steward/issues/54)) ([3fd47f3](https://github.com/pacphi/workstation-steward/commit/3fd47f3fe3162a588a83aac0b59e27f8a9b3f79c))
* sc upgrade reports a failed tool and exits non-zero, and verifies once ([#52](https://github.com/pacphi/workstation-steward/issues/52)) ([d65db84](https://github.com/pacphi/workstation-steward/commit/d65db84cb0bd94dca05f9e6c50766340f7a31dc3))

## [0.7.0](https://github.com/pacphi/workstation-steward/compare/v0.6.0...v0.7.0) (2026-10-29)


### Features

* weekly upstream watch for shipped key pins, and the maintainer runbook (D52) ([#50](https://github.com/pacphi/workstation-steward/issues/50)) ([210c2bc](https://github.com/pacphi/workstation-steward/commit/210c2bc3ae16f2dad0adf528d9c69357f81f6dec))


### Documentation

* the supply-chain animation shows declared updaters (D52) ([#48](https://github.com/pacphi/workstation-steward/issues/48)) ([e3a8ac0](https://github.com/pacphi/workstation-steward/commit/e3a8ac09af039f56ef1c9559ed0a2e330eec11b2))

## [0.6.0](https://github.com/pacphi/workstation-steward/compare/v0.5.0...v0.6.0) (2026-10-29)


### Features

* release classes and declared updaters, Brain's knowledge base the first (D52) ([#44](https://github.com/pacphi/workstation-steward/issues/44)) ([77b7ef2](https://github.com/pacphi/workstation-steward/commit/77b7ef283070746cf24c9dd0fdd799b6a16cf58b))

## [0.5.0](https://github.com/pacphi/workstation-steward/compare/v0.4.1...v0.5.0) (2026-10-29)


### Features

* /steward-maintain, the maintainer's routine after a merge as a project skill (D53) ([#42](https://github.com/pacphi/workstation-steward/issues/42)) ([c8ab031](https://github.com/pacphi/workstation-steward/commit/c8ab03110ca07124218ce402ffba768176d4b4ef))

## [0.4.1](https://github.com/pacphi/workstation-steward/compare/v0.4.0...v0.4.1) (2026-10-29)


### Bug Fixes

* steward review reads the projects behind again; config sync names new and deleted files ([#38](https://github.com/pacphi/workstation-steward/issues/38)) ([7efc537](https://github.com/pacphi/workstation-steward/commit/7efc537aacfef762376b8e0b09b938a73c294e0d))


### Documentation

* a curated, commented-out tool collection in the example mise config ([#40](https://github.com/pacphi/workstation-steward/issues/40)) ([01fb41b](https://github.com/pacphi/workstation-steward/commit/01fb41b9db3c9bc0155e1b904b22ad615af9e90d))

## [0.4.0](https://github.com/pacphi/workstation-steward/compare/v0.3.2...v0.4.0) (2026-10-29)


### Features

* steward sc audit shows its findings in columns, grouped by what to do (D51) ([#36](https://github.com/pacphi/workstation-steward/issues/36)) ([55368c2](https://github.com/pacphi/workstation-steward/commit/55368c25f5f333de4e07484e1dfc57e8a8dc5838))


### Bug Fixes

* an app is no longer compared with another product's cask of the same name ([#37](https://github.com/pacphi/workstation-steward/issues/37)) ([70b9400](https://github.com/pacphi/workstation-steward/commit/70b940062cf7f0a006fc675a7870c6729a407520))
* steward review lists each finding once, under the command that fixes it ([#34](https://github.com/pacphi/workstation-steward/issues/34)) ([d2cb56c](https://github.com/pacphi/workstation-steward/commit/d2cb56c86b5243ed8d009b785e3a56c9c9a4640a))

## [0.3.2](https://github.com/pacphi/workstation-steward/compare/v0.3.1...v0.3.2) (2026-10-29)


### Bug Fixes

* drift and onboarding catch npx launchers with no version, not only [@latest](https://github.com/latest) ([#32](https://github.com/pacphi/workstation-steward/issues/32)) ([e4a0475](https://github.com/pacphi/workstation-steward/commit/e4a04750dbae489ca7cb399682e0536ab8c628d9))

## [0.3.1](https://github.com/pacphi/workstation-steward/compare/v0.3.0...v0.3.1) (2026-10-29)


### Bug Fixes

* steward fleet sync and config sync no longer mistake a leftover REBASE_HEAD for a rebase ([#30](https://github.com/pacphi/workstation-steward/issues/30)) ([d03362e](https://github.com/pacphi/workstation-steward/commit/d03362ecc132e367e7cd00dbacb85e219fb8d1a8))

## [0.3.0](https://github.com/pacphi/workstation-steward/compare/v0.2.2...v0.3.0) (2026-10-29)


### Features

* steward config sync brings your config repo level with GitHub ([#26](https://github.com/pacphi/workstation-steward/issues/26)) ([e19b8e2](https://github.com/pacphi/workstation-steward/commit/e19b8e26ec735e6b1ce8e08064f6203e6d6998f9))
* steward config sync sends this Mac's changes as a pull request ([#28](https://github.com/pacphi/workstation-steward/issues/28)) ([6bcf891](https://github.com/pacphi/workstation-steward/commit/6bcf891610a7f19730aa769321ed3580e74a4bc5))
* the steward knows where your config repo stands (banner, steward config, review) ([#24](https://github.com/pacphi/workstation-steward/issues/24)) ([89657d8](https://github.com/pacphi/workstation-steward/commit/89657d8008f0f5f2b73368ad90422afd377833b1))

## [0.2.2](https://github.com/pacphi/workstation-steward/compare/v0.2.1...v0.2.2) (2026-10-28)


### Bug Fixes

* path arguments from your folder, no hard-coded fleet root, app versions and repo names read right ([#22](https://github.com/pacphi/workstation-steward/issues/22)) ([0ddd85a](https://github.com/pacphi/workstation-steward/commit/0ddd85aec4722667f44314502eb7fad40d359aba))


### Documentation

* a skills README with install, what to ask, and four Claude Code sessions ([#23](https://github.com/pacphi/workstation-steward/issues/23)) ([45547f2](https://github.com/pacphi/workstation-steward/commit/45547f264cae8be7d5fb3334b732889c690a5810))
* an animated everyday task on each area page ([#20](https://github.com/pacphi/workstation-steward/issues/20)) ([2f87d1c](https://github.com/pacphi/workstation-steward/commit/2f87d1ca1f1765718995747752d75578434825b4))
* keep your config in a private Git repo, with an animated walkthrough ([#19](https://github.com/pacphi/workstation-steward/issues/19)) ([b0f70c1](https://github.com/pacphi/workstation-steward/commit/b0f70c1bc939c344f2bedceb9177bd9aa6c5a402))

## [0.2.1](https://github.com/pacphi/workstation-steward/compare/v0.2.0...v0.2.1) (2026-10-28)


### Bug Fixes

* a fresh Mac's first steps: version before init, sc link, verify without the AI tools, the young npm name ([#16](https://github.com/pacphi/workstation-steward/issues/16)) ([b967279](https://github.com/pacphi/workstation-steward/commit/b967279ad71fe6b294d34a05ada1814d7540e146))


### Documentation

* a README that shows the steward working: five animated terminals, the promises with their mechanisms, a guided quick start ([#17](https://github.com/pacphi/workstation-steward/issues/17)) ([ce57a84](https://github.com/pacphi/workstation-steward/commit/ce57a844cd93c338af3d1fea461c571cca830857))

## [0.2.0](https://github.com/pacphi/workstation-steward/compare/v0.1.0...v0.2.0) (2026-10-28)


### Features

* **skills:** install the steward plugin with `steward skills install` and from `steward init` (D48) ([#11](https://github.com/pacphi/workstation-steward/issues/11)) ([511a8d2](https://github.com/pacphi/workstation-steward/commit/511a8d2d4aef04d15b8a8d3bf5cfdfc508062baa))
* **skills:** one skills/ folder as the steward plugin, self-contained, no symlinks (D48) ([#10](https://github.com/pacphi/workstation-steward/issues/10)) ([82c2d73](https://github.com/pacphi/workstation-steward/commit/82c2d73d3b1b01419125091922cf418bdbbcfa31))


### Continuous Integration

* release only when what users get changes (D47) ([#9](https://github.com/pacphi/workstation-steward/issues/9)) ([98a7a98](https://github.com/pacphi/workstation-steward/commit/98a7a981f969eb57e22d6ea94ccc373564ce8666))

## 0.1.0 (2026-10-28)


### Features

* releases through release-please and npm Trusted Publishing, behind a publish guard (D46) ([#3](https://github.com/pacphi/workstation-steward/issues/3)) ([4607b68](https://github.com/pacphi/workstation-steward/commit/4607b68e8caabac0ac1b1bf63bc401f2f2a6e05c))
* workstation-steward, the engine (initial public commit) ([9f2bfd5](https://github.com/pacphi/workstation-steward/commit/9f2bfd57b8133034c30d0f5ef87979b7f608567a))


### Continuous Integration

* the first release is 0.1.0 (release-please initial-version) ([#5](https://github.com/pacphi/workstation-steward/issues/5)) ([fffd5c4](https://github.com/pacphi/workstation-steward/commit/fffd5c49fa5abddb27ce58513ae43edcdedc452f))

## [Before 0.1.0] Private development, 2026-10-21 to 2026-10-27

The steward was built in a private repository before this one existed, and that history stays private. The
decisions it took are in [docs/architecture.md](docs/architecture.md#decisions). Its 82 pull requests, by kind, oldest first:

### Features

* Mise-managed toolchain as source of record
* Manage the Renovate CLI as an npm: tool
* Host policy with on-demand audit-host and host-upgrade
* Version the PR-consolidation skill and rollout brief
* Pr-consolidation v2: polyglot, Dependabot + Renovate
* Protect Ruflo state and the qualified install (P1)
* Read-only AI-tooling drift and project registry (P3)
* Area skills and runbooks (P4)
* Load the area skills in this repo; four read-only commands
* Steward.toml for locations and discovery (D10)
* `just ai repin` for version-pinned launchers (D11, D12)
* Repin tracked files whose pins are only local edits (D13); permission-only refs
* `just projects decide` records the owner's decisions (5a, D14)
* Soak before prune (soak_days) and a launcher-target check in drift (D20)
* Per-tool profiles, stack detection and profile-check; npx ask guard (5a steps 2–3, D21–D27)
* Onboard plan, apply with backups and rollback, AQE transport install, drift checks (5a steps 4–6)
* Onboard --replace-older for known older AQE hook forms; profile-check reads relative store paths
* Onboard --fix-keep-off sets keep-off values a project breaks
* Git ignore and plugin store guards; this repo's .gitignore grouped and commented (D28, D29)
* Onboard --remove-unpinned removes the Ruflo-family @latest launchers (5b, D30)
* Offboard takes AI tools out of a project with none (D31)
* Externalize install roots, tool folders and policy numbers, with defaults
* AQE qualification kit; qualify and promote 3.15.12-local.1; Brain CLI 4.7.17 (D32)
* Start-here guide, just review, and a weekly Steward review issue
* Bare aqe, aqe-mcp and agentic-qe run the shared runtime; stock AQE stays managed (D33)
* Just fleet sync and prune-merged bring checkouts level after merges (D34)
* Just sc tool-age checks the age of every package a new npm: tool version pulls in
* Just doctor checks what the machine needs; --install plans and asks (D35)
* Just ai timeouts turns hook timeouts written in milliseconds into seconds (D36)
* Brain's destructive ruvnet_cli_run asks before it runs; its server launches the stable node (D37)
* Mise itself updates through the steward, age-gated, with a backup and rollback (D38)
* The engine reads policy from an instance; AI tooling and projects are opt-in add-ons (D39, readiness R1)
* The public face: examples/ as a complete instance, neutral citations, LICENSE, SECURITY, CONTRIBUTING, macOS tests (D39, readiness R2)
* The steward client and npm package, alongside just (D40, readiness R3a)
* Two channels: steward runs a pinned release, steward-dev the clone (D41)
* The cutover: user commands are `steward …`; the root justfile keeps only developer tasks (D41)
* The private parts move out of what goes public: archive/, owner/, export and leak-check (D39, readiness R4a)
* The Renovate rules as a preset; the engine repo pins its actions by commit SHA (D39, D40, readiness R4c)
* Shared safety data ships as engine defaults under your host.toml; an unreadable config format is refused (D40, readiness R3b)
* Steward projects reconcile brings the steward's copies in step with a promoted AI tool version (D42, readiness R5b)
* Steward check, review and the banner list the projects a Ruflo or AQE promotion left behind (D42, F2)
* Reconcile recognizes unedited copies of published Ruflo, claude-flow and AQE releases in projects set up before the steward (D42, F3)
* The host audit as checks and providers, beside the Bash audit; platforms keys in host.toml (D43, readiness R5c PR 1)
* Steward sc audit runs the Node checks, after the Bash and Node audits printed identical output on the same Mac (D43, readiness R5c PR 2)
* Steps with a spinner and live timer, aligned rows and a summary table; the audit is the first user (D44)
* Biome and the TypeScript checker over the JavaScript, in just lint and on every PR (D45)
* Steward sc plan and upgrade plan through the providers; the Bash audit and upgrade are retired (D43, readiness R5c PR 3)

### Bug Fixes

* Test the binary mise resolves; warn on stale PATH
* Match mise npm tools by depName; add the 0.x/major rule
* Refuse while launchers point into removable installs (D11)
* Links into prunable installs and Ruflo memory hooks count as pinned
* Scan AQE hook shims and the AQE runtime's start scripts for version pins
* Drift judges a project's bare aqe-mcp server by what a fresh shell runs (D33)
* The Tests workflow runs green on a clean Mac (install step, AI-install tests skip with a reason)
* The soak list counts what onboard and reconcile receipts changed, and names the project

### Documentation

* Record the 2026-10-21 Node security migration (PRs, issues, follow-ups)
* Handoff prompt for the next session
* AGENTS.md as the durable rulebook
* Rename to workstation-steward
* Archive the 2026-10 rollout records cited by the skill
* History of the 2026-10-21..23 toolchain, dependency and security work
* Lessons from the sindri LTS work
* AI tooling ownership and qualification recipe (2026-10-24 record)
* Short titles, with revision and revised date as badges under them
* The lifecycle across releases: install, upgrade, config migration, project reconcile, adding tools (D40)
* The public docs read as the engine's, not one machine's (D39, readiness R4b)
* Upstream fixes and reconciliation for the AI tooling: the three layers, retiring patches, reconcile's scope (D42)
* What reconcile does to a project, in plain words, in the docs and above every plan; leak-check matches private terms as whole names

### Refactoring

* Four-area layout, `just sc` module, docs taxonomy (P2)
* --rollback <receipt> on the command itself; one backup folder per run

### Tests

* Cover pre-existing npm: tools and token CLIs; docs: durable post-merge sync kit
* Stand-ins for the AI tool installs, so the onboarding and offboarding tests run on CI (readiness R5a)

### Maintenance

* Upgrade 12 tools within the 3-day gate
* Host-upgrade 2026-10-24 (14 tools past the 3-day gate)
* Owner's decisions for every project (D14); worktrees follow their parent (D15)
* Consolidate 7 Renovate PRs; re-lock stale platform entries; lock check on every PR
* Update dependency gh to latest
* Markdownlint and lychee, run locally (just docs, just links) and on every PR
* Update dependency npm:@xai-official/grok to v1.0.70
* The private repo was renamed; mise 2026.10.18's lock normalization
* Host.toml keeps only what's yours; the shared policy comes from the engine's defaults (D40)
* Remove the four security exceptions that expired on 2026-10-25
