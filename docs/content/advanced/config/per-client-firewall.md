---
title: Per-Client Firewall
---

The per-client firewall enforces network access on the **server** with
iptables, so clients cannot bypass it by editing their local configuration.
This is different from "Allowed IPs", which only tells the client which
traffic to route into the tunnel.

## Enabling

Admin → Interface → "Per-Client Firewall" checkbox. The toggle fails with a
clear error if `iptables` (or `ip6tables` when IPv6 is enabled) is not
available, or if the kernel conntrack REPLY match cannot be verified while
site-to-site subnets are configured.

Rules are rebuilt automatically on every configuration save and on startup.
When the toggle is off, the custom `WG_CLIENTS` chain is removed.

## Per-client rules

Each client has an optional "Firewall Allowed IPs" list:

- If set, it replaces the client's Allowed IPs for server-side filtering.
- If empty, the client's Allowed IPs (or the global default) are used.

Supported entry formats:

| Format                | Meaning                          |
| --------------------- | -------------------------------- |
| `10.10.0.3`           | all traffic to this IP           |
| `10.10.0.0/24`        | all traffic to this subnet       |
| `192.168.1.5:443`     | TCP+UDP port 443 on that address |
| `192.168.1.5:443/tcp` | TCP port 443 only                |
| `[2001:db8::1]:443`   | IPv6 address with port           |

Anything not matched by the per-client allow-list is dropped in the FORWARD
chain (`WG_CLIENTS`). Reply (ESTABLISHED) traffic from clients is **not**
affected — only new outbound sessions from the tunnel are filtered.

## Site-to-site note

For clients acting as site gateways (Server Allowed IPs), reply packets
originate from inside the routed subnet, not from the peer's tunnel address.
The firewall automatically inserts ESTABLISHED/REPLY allowances for these
subnets, so site-to-site access keeps working while filtering is on.

## Caveats

- The container needs `NET_ADMIN` (already required for WireGuard).
- There is no per-client opt-out switch: a client with an empty firewall list
  is still filtered by its Allowed IPs. To exempt one client completely,
  make its Allowed IPs `0.0.0.0/0` (and `::/0` when IPv6 is enabled), or
  disable the global toggle.
- This feature does not affect traffic between two VPN clients directly
  unless client-to-client forwarding goes through the FORWARD chain.
