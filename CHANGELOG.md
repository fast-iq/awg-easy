# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [15.2.11] - 2026-12-16

### Security

- `semver@6: '>=6.3.2 <7'` pnpm override (Dependabot #41): node-semver ReDoS
  in range parsing. 6.3.1 was a transitive build-chain dep; the lock now
  resolves 6.3.2. 144/144 vitest.
- `.trivyignore`: three more node-tar IDs (140118/119/229) in the established
  base-image-npm-vendored batch — verified by a from-registry trivy scan that
  the flagged tar@7.5.22 lives at
  `/usr/local/lib/node_modules/npm/node_modules/tar` (npm's own copy inside
  node:24-alpine; npm@12 still vendors tar@^7.5.22, so this cannot be fixed
  by an npm upgrade and clears itself on the next base-image refresh).

## [15.2.10] - 2026-12-16

### Security

- Dockerfile: also pin `tar: '>=8.0.5'` via npm `overrides` in the final
  stage. The libsql/vue `npm install --no-save` on top of `.output/server`
  resolves deps fresh (npm ignores pnpm's lockfile), so it re-added vulnerable
  node-tar 7.5.22 under `/app/server/node_modules` even though the pnpm tree
  only contained 8.0.5 — which kept tripping the Trivy HIGH gate.

## [15.2.9] - 2026-12-10

### Security

- Dependency overrides: global `tar: '>=8.0.5'` in `pnpm-workspace.yaml`.
  The previous `tar@7.5.1` selector matched only that exact request, so a new
  7.5.22 (requested as `^7.5.13` by giget@3) slipped into the image and
  re-triggered the Trivy HIGH gate (CVE-2026-140118/119/229). All tar
  consumers are build-chain only (nitropack/giget/node-pre-gyp); the runtime
  image contains no tar code, so forcing the 8.x major is safe.

## [15.2.8] - 2026-12-10

### Added

- `docs/content/guides/client-compat.md` — client compatibility guide: which
  client (Windows/Linux kernel module/userspace awg-go/Android/iOS/OpenWrt)
  supports which AWG feature set, quirks (hooks, IPv6 split routing,
  wake-from-sleep) and why the parameter rules below exist.

### Fixed

- Interface validation now refuses parameter values known to break official
  clients: `H1-H4 > 2147483647` (Windows client checks magic headers as
  int32 — such configs fail import there) and `S2 = S4 + 4` (Linux kernel
  module drops exactly-handshake-sized transport packets with
  `RandomTrailers` off — silent session death). First-run generator was
  always inside the safe ranges; this closes the manual-entry hole.
## [15.2.3] - 2026-12-05

### Added

- `POST /notify/report?key=...` — forensic report upload endpoint for awg-watchdog
  routers (raw tar.gz body ≤10 MB, key = sha256(botToken+":awg-report") first 16
  hex chars), forwarded to Telegram via sendDocument. Key shown in
  Admin → General (report upload key block) when Telegram is configured.
## [15.2.2] - 2026-12-04

### Added

- Telegram/webhook notifications for client presence: `client.connected` and `client.disconnected` events (online = handshake within 10 min, evaluated in the 1-minute cron; boot pass seeds silently, no flood after restarts). Per-client throttled like enable/disable; new event chips in Admin → General.

## [15.2.1] - 2026-12-04

### Fixed

- QR codes are never encoded denser than version 30: a full CPS config (multi-KB `I1` decoy template) produced an unreadable v40 code, ZXing handed the app garbled text and the AmneziaWG client reported "unknown section in Config" for a valid config. `server/utils/qr.ts` now compacts or drops decoy templates for the QR only — the downloaded `.conf` and `vpn://` links stay byte-exact (8854f57)
- Startup log noise: SSE snapshot polling and the per-minute traffic sampler no longer print one stack trace per failure while the WireGuard interface is still coming up — a single warning on the failing transition plus a recovery line

## [15.1.0] - 2025-07-01

### Added

- Added Ukrainian language (#1906)
- Add French language (#1924)
- docs for caddy example (#1939)
- add docs on how to add/update translation (be26db6)
- Add german translations (#1889)
- feat: Add Traditional Chinese (zh-HK) i18n Support (#1988)
- Add Chinese Simplified (#1990)
- Add option to disable ipv6 (#1951)

### Fixed

- Updated container launch commands (#1989)
- update screenshot (962bfa2)

### Changed

- Updated dependencies

## [15.0.0] - 2025-05-28

We're super excited to announce v15!
This update is an entire rewrite to make it even easier to set up your own VPN.

### Breaking Changes

As the whole setup has changed, we recommend to start from scratch. And import your existing configs.

### Major Changes

- Almost all Environment variables removed
- New and Improved UI
- API Basic Authentication
- Added Docs
- Incrementing Version -> Semantic Versioning
- CIDR Support
- IPv6 Support
- Changed API Structure
- SQLite Database
- Deprecated Dockerless Installations
- Added Docker Volume Mount (`/lib/modules`)
- Removed ARMv6 support
- Connections over HTTP require setting the `INSECURE` env var
- Changed license from CC BY-NC-SA 4.0 to AGPL-3.0-only
- Added 2FA using TOTP
- Improved mobile support
- CLI
- Replaced `nightly` with `edge`

## [14.0.0] - 2024-09-04

### Major changes

- `PASSWORD` has been replaced by `PASSWORD_HASH`
