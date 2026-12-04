import { inflateSync } from 'node:zlib';

import { describe, expect, test } from 'vitest';

const { buildAmneziaContainer, buildAmneziaQrPayload, packAmneziaQr } =
  await import('#server/utils/amneziaQr');

const iface = {
  publicKey: 'SERVERPUB==',
  jc: 8,
  jmin: 8,
  jmax: 80,
  s1: 50,
  s2: 85,
  s3: 0,
  h1: 5,
  h2: 6,
  h3: 7,
  h4: 8,
};

const client = {
  name: 'phone',
  id: 1,
  privateKey: 'CLIENTPRIV==',
  preSharedKey: 'PSK==',
  ipv4Address: '10.8.0.2/32',
  jc: undefined,
  jmin: undefined,
  jmax: undefined,
};

const params = {
  configText: '[Interface]\nPrivateKey = CLIENTPRIV==\nJc = 8\n',
  iface,
  client,
  host: 'example.com',
  port: 51820,
  dns: ['1.1.1.1', '9.9.9.9'],
};

describe('buildAmneziaContainer', () => {
  const container = buildAmneziaContainer(params);
  const awg = container.containers[0].awg;

  test('amnezia-awg container with third-party flag', () => {
    expect(container.containers[0].container).toBe('amnezia-awg');
    expect(container.defaultContainer).toBe('amnezia-awg');
    expect(awg.isThirdPartyConfig).toBe(true);
    expect(awg.transport_proto).toBe('udp');
    expect(container.hostName).toBe('example.com');
    expect(container.dns1).toBe('1.1.1.1');
    expect(container.dns2).toBe('9.9.9.9');
  });

  test('extras are strings and follow the junk fallback chain', () => {
    expect(awg.Jc).toBe('8');
    expect(awg.S1).toBe('50');
    expect(awg.H1).toBe('5');
    const own = buildAmneziaContainer({
      ...params,
      client: { ...client, jc: 42, jmin: 10, jmax: 60 },
    });
    expect(own.containers[0].awg.Jc).toBe('42');
    expect(own.containers[0].awg.Jmin).toBe('10');
  });

  test('last_config is an embedded JSON string, not an object', () => {
    expect(typeof awg.last_config).toBe('string');
    const last = JSON.parse(awg.last_config);
    expect(last.client_priv_key).toBe('CLIENTPRIV==');
    expect(last.client_ip).toBe('10.8.0.2');
    expect(last.psk_key).toBe('PSK==');
    expect(last.server_pub_key).toBe('SERVERPUB==');
    expect(last.hostName).toBe('example.com');
    expect(last.port).toBe(51820);
    expect(last.config).toContain('PrivateKey = CLIENTPRIV==');
  });
});

describe('packAmneziaQr', () => {
  test('header layout and zlib round-trip', () => {
    const json = JSON.stringify({ hello: 'мир' });
    const packed = Buffer.from(packAmneziaQr(json), 'base64url');

    expect(packed.readUInt32BE(0)).toBe(0x07c00100);
    const deflatedLen = packed.readUInt32BE(4) - 4;
    const plainLen = packed.readUInt32BE(8);
    expect(plainLen).toBe(Buffer.byteLength(json, 'utf8'));

    const deflated = packed.subarray(12, 12 + deflatedLen);
    expect(inflateSync(deflated).toString('utf8')).toBe(json);
  });

  test('payload builder composes container + pack', () => {
    const payload = buildAmneziaQrPayload(params);
    const packed = Buffer.from(payload, 'base64url');
    expect(packed.readUInt32BE(0)).toBe(0x07c00100);
    const json = inflateSync(packed.subarray(12)).toString('utf8');
    expect(JSON.parse(json).defaultContainer).toBe('amnezia-awg');
  });
});
