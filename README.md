# AmneziaWG Easy

---

> [!IMPORTANT]
>
> Since v15.2+ the image **bundles [amneziawg-go](https://github.com/amnezia-vpn/amneziawg-go)** (userspace implementation of the AmneziaWG protocol). Obfuscation (Jc/Jmin/Jmax, S1/S2, H1–H4, I1–I5) works out of the box **without a kernel module** — just make sure `/dev/net/tun` is available and passed into the container (`devices: - /dev/net/tun:/dev/net/tun`, as in the shipped compose files / `install.sh`).
>
> Selection order at startup: **amneziawg kernel module → amneziawg-go (userspace) → plain WireGuard**. The kernel module is optional (slightly better performance), install it only if you want it: [amneziawg-linux-kernel-module](https://github.com/amnezia-vpn/amneziawg-linux-kernel-module), instructions for Ubuntu 24.x: [ubuntu24 guide](docs/content/guides/ubuntu24.md).
>
> Note: switching a running server to AmneziaWG mode (module or userspace) requires clients to **re-download their configs** and use an AmneziaWG client app.

> [!IMPORTANT]
>
> С версии v15.2+ в образ встроена **userspace-реализация AmneziaWG (amneziawg-go)** — обфускация работает **без модуля ядра**, нужен только доступ к `/dev/net/tun` (в комплектных compose-файлах и `install.sh` он уже проброшен).
>
> Порядок выбора при старте: **модуль ядра amneziawg → amneziawg-go (userspace) → чистый WireGuard**. Модуль ядра опционален (чуть быстрее), инструкции: [amneziawg-linux-kernel-module](https://github.com/amnezia-vpn/amneziawg-linux-kernel-module) и [ubuntu24 guide](docs/content/guides/ubuntu24ru.md).
>
> Важно: после перевода сервера в AmneziaWG-режим клиенты нужно **перекачать** (старые конфиги без Jc/H1–H4 не подключатся) и использовать приложение AmneziaWG.

[![Build & Publish latest Image](https://github.com/fast-iq/awg-easy/actions/workflows/deploy.yml/badge.svg?branch=production)](https://github.com/fast-iq/awg-easy/actions/workflows/deploy.yml)
[![Lint](https://github.com/fast-iq/awg-easy/actions/workflows/lint.yml/badge.svg?branch=main)](https://github.com/fast-iq/awg-easy/actions/workflows/lint.yml)
[![GitHub Stars](https://img.shields.io/github/stars/fast-iq/awg-easy)](https://github.com/fast-iq/awg-easy/stargazers)
[![License](https://img.shields.io/github/license/fast-iq/awg-easy)](LICENSE)
[![GitHub Release](https://img.shields.io/github/v/release/fast-iq/awg-easy)](https://github.com/fast-iq/awg-easy/releases/latest)

You have found the easiest way to install & manage AmneziaWG on any Linux host!

<!-- TOOD: update screenshot -->
[![awg-easy Screenshot](./assets/screenshot.png "awg-easy Screenshot")](./assets/screenshot.png "awg-easy Screenshot")
[![awg-easy Screenshot2](./assets/screenshot2.png "awg-easy Screenshot2")](./assets/screenshot2.png "awg-easy Screenshot2")

## AmneziaWG Support
- AmneziaWG obfuscation parameters support (Jc, Jmin, Jmax, S1-S4, H1-H4, I1-I5, J1-J3, Itime)
- Parameter constraints validation and random generation on first run, every install will be unique
- Kernel module **or** built-in `amneziawg-go` userspace fallback — obfuscation works on hosts without the module (`/dev/net/tun` required)
- Adaptive UI theme that detects AmneziaWG vs WireGuard and switches branding accordingly
- Fallback to standard WireGuard only when both the module and userspace binary are unusable

This project is a fork of [wg-easy](https://github.com/wg-easy/wg-easy)

## Features
- All-in-one: AmneziaWG + Web UI.
- Easy installation, simple to use — incl. one-command installer `install.sh` for a bare Debian 13 / Ubuntu host.
- List, create, edit, delete, enable & disable clients.
- Show a client's QR code.
- Download a client's configuration file.
- Statistics for which clients are connected.
- Tx/Rx charts for each connected client, persistent per-client traffic totals.
- Site-to-site: route whole LANs behind a client (`serverAllowedIps` + automatic routes), see [guide](docs/content/guides/site-to-site.md).
- Multiple admin/user accounts with role-based permissions (2FA support).
- Audit log of every action + Telegram / generic-webhook notifications on chosen events.
- Server IP block-risk monitor (registry-based, per /24) with an in-UI dashboard.
- One-click database backup download.
- One Time Links, client expiration, Gravatar support.
- Prometheus + JSON metrics support.
- IPv6 support, CIDR support.
- Automatic Light / Dark Mode, Multilanguage Support (15 locales: English, Русский, 简体中文 and others).

> [!NOTE]
> To better manage documentation for this project, it has its own site here: [https://fast-iq.github.io/awg-easy/latest](https://fast-iq.github.io/awg-easy/latest)

- [Getting Started](https://fast-iq.github.io/awg-easy/latest/getting-started/)
- [Basic Installation](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/basic-installation/)
- [Caddy](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/caddy/)
- [Traefik](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/traefik/)
- [Podman](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/podman-nft/)
- [AdGuard Home](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/adguard/)

> [!NOTE]
> If you want to migrate from the old version to the new version, you can find the migration guide here: [Migration Guide](https://fast-iq.github.io/awg-easy/latest/advanced/migrate/)

## Installation

Two release channels: `ghcr.io/fast-iq/awg-easy:edge` — built on every merge to `main` (recommended, always current), `:latest` — published on version releases only. Images are built for `linux/amd64` and `linux/arm64` (no 32-bit ARM).

### One-command install (recommended)

On a bare **Debian 13 / Ubuntu** host (amd64/arm64), as root:

```shell
curl -fsSL https://raw.githubusercontent.com/fast-iq/awg-easy/main/install.sh | sudo bash
```

The installer is idempotent — re-running it updates the container. It detects OS/architecture, installs Docker + Compose, upgrades packages (skip with `--no-upgrade`), enables IP forwarding, opens UFW ports if the firewall is active, writes the compose file to `/etc/docker/containers/awg-easy` (an existing file with your edits is kept), passes `/dev/net/tun` for userspace AmneziaWG and runs a health check against the Web UI when done. Flags: `--build` (build the image from a checkout instead of pulling), `--tag edge|latest|<tag>`, `--dir <compose-dir>`.

The panel listens on port **51821** (plain HTTP by default — the installer sets `INSECURE=true` so sessions work without TLS). Put a TLS reverse proxy (Caddy/Traefik) in front for internet-facing deployments and set `INSECURE=false` — see the [reverse-proxy docs](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/basic-installation/#setup-reverse-proxy); without a proxy, follow the [reverse-proxyless guide](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/reverse-proxyless/).

### Manual Docker Compose install

1. Install Docker if needed: `curl -sSL https://get.docker.com | sh`
2. Follow the detailed [Basic Installation](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/basic-installation/) guide (compose file incl. `devices: /dev/net/tun`).

You can also install AmneziaWG Easy with the [docker run command](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/docker-run/) or via [podman](https://fast-iq.github.io/awg-easy/latest/examples/tutorials/podman-nft/).

## Repository layout & development

The app lives in [`src/`](https://github.com/fast-iq/awg-easy/tree/main/src) (Nuxt 3 + Vue 3 + Tailwind CSS 4 + Pinia + Drizzle ORM/libSQL); docs live in [`docs/`](https://github.com/fast-iq/awg-easy/tree/main/docs) (mkdocs). Root `package.json` only wires dev shortcuts.

### Prerequisites

- Docker
- Node.js **24** with corepack enabled (`pnpm@12` is pinned via `packageManager`)
- Visual Studio Code (optional)

### Dev Server

This starts the development server with docker

```shell
pnpm dev
```

### Checks (run inside `src/`)

| Command | Purpose |
|---|---|
| `pnpm typecheck` | nuxt typecheck (vue-tsc) |
| `pnpm lint` | eslint |
| `pnpm format:check` / `pnpm format` | prettier |
| `pnpm test` / `pnpm test:coverage` | vitest (+ coverage gate) |
| `pnpm check:all` | typecheck + lint + format + build |

### Update Auto Imports

If you add something that should be auto-importable and VSCode complains, run:

```shell
cd src
pnpm install
cd ..
```

### Test Cli

This starts the cli with docker

```shell
pnpm cli:dev
```

## Donate

Are you enjoying this project? Consider donating.

Founder of wg-easy: [Buy Emile a beer!](https://github.com/sponsors/WeeJeWel) 🍻

Previous awg-easy maintainer: [Buy kaaax0815 a coffee!](https://github.com/sponsors/kaaax0815) ☕

## License

This project is licensed under the AGPL-3.0-only License - see the [LICENSE](LICENSE) file for details

This project is not affiliated, associated, authorized, endorsed by, or in any way officially connected with Jason A. Donenfeld, ZX2C4 or Edge Security

"WireGuard" and the "WireGuard" logo are registered trademarks of Jason A. Donenfeld
