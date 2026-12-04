---
title: AmneziaWG
---

Experimental support for AmneziaWG can be enabled by setting the `EXPERIMENTAL_AWG` environment variable to `true`. This feature is still under development and may change in future releases.

AmneziaWG adds multi-level transport-layer obfuscation by:

- Modifying packet headers
- Randomizing handshake message sizes
- Disguising traffic to resemble popular UDP protocols

These measures make it harder for third parties to analyze or identify your traffic, enhancing both privacy and security.

When enabled, wg-easy will automatically detect whether the AmneziaWG kernel module is available. If it is not, it falls back to the **amneziawg-go userspace daemon** (bundled in the image, started automatically by `awg-quick`; requires the `/dev/net/tun` device, which the provided `docker-compose.yml` maps into the container). Only if neither is available — or when forced — will it use the standard WireGuard module.

To override this automatic detection, set the `OVERRIDE_AUTO_AWG` environment variable. By default, this variable is unset.

Possible values:

- `awg` — Force use of AmneziaWG
- `wg` — Force use of standard WireGuard

To be able to connect to wg-easy if AmneziaWG is enabled, you must have a AmneziaWG-compatible client.

Android:

- [AmneziaWG](https://play.google.com/store/apps/details?id=org.amnezia.awg) - Official Client
- [WG Tunnel](https://play.google.com/store/apps/details?id=com.zaneschepke.wireguardautotunnel) - Third Party Client

iOS and macOS:

- [AmneziaWG](https://apps.apple.com/us/app/amneziawg/id6478942365) - Official Client

Windows:

- [AmneziaWG](https://github.com/amnezia-vpn/amneziawg-windows-client/releases) - Official Client

## AmneziaWG 3.x parameters

Admin → Interface exposes the AWG 3.x parameters: `HeaderProtectionKey`,
`ContentPaddingAddition`, `RekeyAfterTime`, `RekeyTimeout`,
`RejectAfterTime`, `KeepaliveTimeout`, `MaxHandshakeAttempts`,
`RandomTrailers` and `DisableCookies`. Each accepts a single number or an
inclusive range (`30` or `30-90`, bounds 0-65535); unset parameters are
omitted from the config and keep the kernel defaults.

- `HeaderProtectionKey` is a 32-byte base64 key that encrypts packet
  headers. It must be **identical on both ends** — the panel copies it into
  every client config automatically. It requires the junk sizes S1-S4 to be
  at least 12 (validated on save, because its cipher uses the first 12 bytes
  of each junk prefix as a nonce).
- `RandomTrailers` must also match on both sides and is copied to clients.
- The remaining parameters are per-client on the client page (empty =
  inherit the value from the server interface). `DisableCookies` only
  affects its own side of the tunnel.

Note: changing any of these values does not affect already-generated
configs until the client re-downloads it — clients with a stale config
will fail to handshake when `HeaderProtectionKey` changes.

## Per-client junk randomization

While AmneziaWG is active, newly created clients receive their own random
`Jc`, `Jmin` and `Jmax` junk-train values (Jc 1-128, Jmin 0-1279, Jmax =
Jmin+1-1280). These parameters are sender-side only, so clients may differ
from the server — the values de-correlate client traffic from pattern
analysis. Clients created earlier (or with empty values) keep inheriting
the interface settings; symmetric parameters (S1-S4, H1-H4, header
protection) are never randomized per client.

## QR code for the Amnezia app

The client QR dialog has a second tab, **Amnezia app QR**. It encodes a JSON
container (`container: "amnezia-awg"` with `isThirdPartyConfig: true`) packed
as zlib data behind the 12-byte header the Amnezia VPN app scans for — so
the config can be imported into Amnezia directly instead of pasting the
`.conf` text. The classic `wg://` QR remains available for generic
WireGuard clients.

If the container exceeds QR capacity (very large decoy templates), the
endpoint automatically drops the sender-side `I1`-`I5` decoys from the
embedded config — this never breaks the handshake.

Note: the container embeds the client private key and PSK, exactly like the
plain config download — treat the QR image as a secret.

## "Config may be outdated" badge

The server records the moment its obfuscation parameters or key pair
changed (`params_changed_at`). If a client has not handshaked since that
moment, its card shows an amber **"Config may be outdated"** hint — this is
the first thing to check when a client stops connecting after you rotated
AWG parameters: re-download its QR/.conf and reconnect. The hint clears
itself as soon as the client handshakes with the new config. On a plain
WireGuard server (no AWG) it only appears after an interface key rotation,
which also legitimately breaks all existing clients.

## CPS obfuscation profiles

"Junk" parameters can be more than random noise: the **CPS profiles**
generator (Admin → Interface → CPS obfuscation profiles) fills the AWG
fields with a coherent set whose decoy packets (`I1`-`I5`) imitate real
protocol traffic — QUIC Initial, TLS 1.3 ClientHello, DTLS handshake, SIP
REGISTER, DNS queries or a raw Noise_IK initiation. Deep packet inspection
then sees plausible UDP/443 payloads instead of shapeless bytes.

The generator produces everything at once: magic headers (`H1`-`H4`) in
non-overlapping bands, size prefixes (`S1`-`S4`), the junk train
(`Jc`/`Jmin`/`Jmax`) and the decoy templates, built around a pool of popular
hostnames (the decoy SNI has the length of a real domain; you can pin your
own host). **Intensity** scales decoy sizes; _Mimic with all 5 decoys_
repeats the protocol pattern in every slot instead of using unstructured
fillers for `I2`-`I5`.

Nothing is applied until you press **Save** — the button only fills the form
so you can review the values first. Both ends must then use the same set:
existing clients need to re-download their config (the outdated-config badge
will point at them). The templates use the extended tag syntax
(`<b 0x…>`, `<t>`, `<r N>`, `<rc N>`) supported by AmneziaWG 2.x/3.x
clients — old AWG 1.x apps will fail to parse them, so update clients before
switching on a profile.

## Sharing via `vpn://` link

The **Amnezia** tab in the client QR dialog has a _Copy Amnezia link_
button. It produces a `vpn://…` deep link containing the same packed
container as the Amnezia QR — handy where scanning a QR is inconvenient
(messengers, welcome texts). The link embeds the client private key and
PSK, so treat it exactly like the QR: a secret that is handed to the
device owner only.

### QR scannability

A full CPS config (~2.9 KB) would need a version-40 QR code (177×177 modules),
which phone cameras misread off a screen — the AmneziaWG app then shows a
misleading "unknown section in Config" error for a perfectly valid config.
The panel therefore never encodes QR codes denser than version 30: if the
full config does not fit, the decoy templates `I1`-`I5` are replaced in the
QR with a short generic TLS-like template (junk sizes, paddings and magic
headers are kept, so the client still obfuscates traffic — only the mimicry
fidelity of the first bytes is reduced). The downloaded `.conf` file and the
`vpn://` share link always contain the full-fidelity config — prefer them
for clients that must exactly match the generated profile.
