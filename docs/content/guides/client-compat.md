# Client Compatibility

awg-easy generates standard WireGuard configs plus AmneziaWG obfuscation
parameters in the `[Interface]` section. This page summarizes which client
software works with them and which parameter choices break which client.

## Clients

| Platform | Client                                                                                                                                       | Notes                                                                                                                                                                                                                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows  | [AmneziaWG Windows client](https://github.com/amnezia-vpn/amneziawg-windows-client)                                                          | v3.1.x supports all AWG 1.0–3.1 parameters. Config import is **strict**: unknown keys in `[Interface]` fail the import.                                                                                                                                                                                                         |
| Linux    | [kernel module](https://github.com/amnezia-vpn/amneziawg-linux-kernel-module) or [amneziawg-go](https://github.com/amnezia-vpn/amneziawg-go) | Module: build from the latest git (compat fixes land frequently; the Launchpad PPA key has been broken historically — prefer DKMS from source). On very new/uncommon kernels check the repo's open issues before committing to it; `amneziawg-go` userspace is the fallback (it is what the awg-easy server image itself uses). |
| Android  | [amneziawg-android](https://github.com/amnezia-vpn/amneziawg-android)                                                                        | Supports AWG 1.0–3.x. Import via `.conf`, QR code or `vpn://` link.                                                                                                                                                                                                                                                             |
| iOS      | AmneziaWG / Amnezia app                                                                                                                      | Import configs via Files/Share, not QR for full CPS templates.                                                                                                                                                                                                                                                                  |
| OpenWrt  | kmod-amneziawg / userspace                                                                                                                   | AWG 3.1 tunnels upstream have reported intermittent stalls (cycling the interface restores traffic) — keep the module updated and consider a watchdog that re-brings-up the interface.                                                                                                                                          |

Older clients (AWG 1.x era) simply do not know the 3.x keys
(`HeaderProtectionKey`, `RandomTrailers`, `DisableCookies`, …). awg-easy
**omits every 3.x parameter that is not explicitly set**, so a server with
3.x fields empty serves configs importable by any client since AWG 1.0. If
your fleet has old clients, leave the 3.x fields empty or roll out configs
in stages.

## Parameter rules enforced by awg-easy

These validations exist because specific clients misbehave outside the rules
(the AmneziaWG spec itself allows more):

- `H1–H4 ≤ 2147483647` — the wire format is uint32, but the Windows client
  validates magic headers as **int32**; values above 2^31-1 fail config
  import there. Values must also be distinct and > 4.
- `S1 + 56 ≠ S2` — otherwise a padded initiation packet and a padded response
  packet collide in size and the receiver cannot tell them apart.
- `S2 ≠ S4 + 4` — with `RandomTrailers` off, the Linux kernel module drops
  transport packets that end up exactly handshake-sized; this combination
  silently kills the whole session.
- With `HeaderProtectionKey` set, all of `S1–S4` must be ≥ 12 (the first 12
  bytes of each junk prefix are used as the cipher nonce).

## Client-side quirks worth knowing

- **PreUp/PostUp/PreDown/PostDown** on a client config are wg-quick-style
  hooks. `wg-quick` (Linux) and the Windows client run them (verified in the
  amneziawg-windows source); Apple and some third-party clients do not run
  them and some reject configs containing them. Leave them empty for mixed
  fleets.
- **IPv6 split routing**: if you route `::/0` but a client has no IPv6
  address, Windows clients may leak IPv6 Router Solicitations on the physical
  adapter (upstream issue). awg-easy assigns an IPv6 address to every client
  by default — keep it that way when routing `::/0`.
- **Wake-from-sleep reconnect** issues are periodically reported against the
  Windows client upstream; a `PersistentKeepalive` of ~25 s on the client
  reduces the window.
- Changing any obfuscation parameter on the server invalidates already
  downloaded configs — the UI flags clients whose parameter stamp differs
  from the current interface parameters; have users re-download.
