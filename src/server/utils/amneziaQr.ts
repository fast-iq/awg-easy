import { deflateSync } from 'node:zlib';

import type { ClientType } from '#db/repositories/client/types';
import type { InterfaceType } from '#db/repositories/interface/types';

/**
 * QR payload for the Amnezia VPN mobile app.
 *
 * The app accepts a JSON document with a `containers` array; the
 * `amnezia-awg` container with `isThirdPartyConfig: true` tells it to import
 * a foreign (wg-easy style) AmneziaWG configuration. The JSON is then
 * zlib-deflated behind a 12-byte header and base64url-encoded — the format
 * the Amnezia app scans for in QR codes (reverse-engineered in the ne0x
 * awg-easy fork, commit "Fix: Amnezia QR config format").
 */

const AMNEZIA_QR_MAGIC = 0x07c00100;

type AwgExtras = Record<string, string>;

/**
 * The symmetric AWG parameters the Amnezia UI displays. Jc/Jmin/Jmax carry
 * the effective per-client values (own override or interface fallback), the
 * rest always mirror the interface.
 */
export function buildAwgExtras(
  iface: InterfaceType,
  client: ClientType
): AwgExtras {
  return {
    Jc: String(client.jc ?? iface.jc),
    Jmin: String(client.jmin ?? iface.jmin),
    Jmax: String(client.jmax ?? iface.jmax),
    S1: String(iface.s1),
    S2: String(iface.s2),
    H1: String(iface.h1),
    H2: String(iface.h2),
    H3: String(iface.h3),
    H4: String(iface.h4),
  };
}

export type AmneziaContainerParams = {
  configText: string;
  iface: InterfaceType;
  client: ClientType;
  host: string;
  port: number;
  dns: string[];
};

export function buildAmneziaContainer({
  configText,
  iface,
  client,
  host,
  port,
  dns,
}: AmneziaContainerParams) {
  const extras = buildAwgExtras(iface, client);

  // the app parses `last_config` as the source of truth (it is the full
  // client .conf with all AWG lines); the duplicated fields around it are
  // for the app's settings UI
  const lastConfig = {
    ...extras,
    client_ip: client.ipv4Address?.split('/')[0] ?? '',
    client_priv_key: client.privateKey ?? '',
    // seen in community import scripts; the app ignores its value
    client_pub_key: '0',
    psk_key: client.preSharedKey ?? '',
    server_pub_key: iface.publicKey,
    hostName: host,
    port,
    config: configText,
  };

  return {
    containers: [
      {
        container: 'amnezia-awg',
        awg: {
          isThirdPartyConfig: true,
          transport_proto: 'udp',
          port: String(port),
          ...extras,
          // IMPORTANT: string, not object — the app expects an embedded JSON
          last_config: JSON.stringify(lastConfig),
        },
      },
    ],
    defaultContainer: 'amnezia-awg',
    description: `Server ${client.name}`,
    hostName: host,
    dns1: dns[0] ?? '',
    dns2: dns[1] ?? '',
  };
}

/**
 * Header + zlib layout the Amnezia app QR scanner expects:
 * [0..3] magic/version, [4..7] deflated length + 4, [8..11] raw JSON length,
 * [12..] zlib stream.
 */
export function packAmneziaQr(jsonText: string): string {
  const plain = Buffer.from(jsonText, 'utf8');
  const deflated = deflateSync(plain);

  const header = Buffer.allocUnsafe(12);
  header.writeUInt32BE(AMNEZIA_QR_MAGIC, 0);
  header.writeUInt32BE(deflated.length + 4, 4);
  header.writeUInt32BE(plain.length, 8);

  return Buffer.concat([header, deflated]).toString('base64url');
}

export function buildAmneziaQrPayload(params: AmneziaContainerParams) {
  return packAmneziaQr(JSON.stringify(buildAmneziaContainer(params)));
}
