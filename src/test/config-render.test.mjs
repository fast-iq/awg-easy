import { describe, expect, test } from 'vitest';

// wgHelper resolves WG_ENV via Nuxt auto-imports at module init; force the
// AWG code path with an override so no subprocess detection runs in tests.
Object.assign(globalThis, await import('#server/utils/template'));

globalThis.WG_ENV = {
  INSECURE: false,
  PORT: '51821',
  DISABLE_IPV6: false,
  DISABLE_VERSION_CHECK: true,
  OVERRIDE_AUTO_AWG: 'awg',
  EXPERIMENTAL_AWG: true,
};

const { wg } = await import('#server/utils/wgHelper');

const iface = {
  id: 'wg0',
  privateKey: 'IFACEPRIV==',
  publicKey: 'SERVERPUB==',
  port: 51820,
  ipv4Cidr: '10.8.0.0/24',
  ipv6Cidr: 'fd00:beef::/64',
  listenPort: 51820,
  mtu: 1420,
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
  i1: 'junk',
  i2: '',
  i3: '',
  i4: '',
  i5: '',
  j1: 0,
  j2: 0,
  j3: 0,
  itime: 0,
  firewallEnabled: false,
  headerProtectionKey: null,
  contentPaddingAddition: null,
  rekeyAfterTime: null,
  rekeyTimeout: null,
  rejectAfterTime: null,
  keepaliveTimeout: null,
  maxHandshakeAttempts: null,
  randomTrailers: null,
  disableCookies: null,
};

const hooks = { preUp: '', postUp: '', preDown: '', postDown: '' };

const userConfig = {
  host: 'example.com',
  port: 51820,
  defaultDns: ['1.1.1.1'],
  defaultAllowedIps: ['0.0.0.0/0'],
};

const client = {
  id: 1,
  name: 'phone',
  privateKey: 'CLIENTPRIV==',
  publicKey: 'CLIENTPUB==',
  preSharedKey: 'PSK==',
  ipv4Address: '10.8.0.2',
  ipv6Address: 'fd00:beef::2',
  mtu: 1420,
  persistentKeepalive: 25,
  dns: null,
  allowedIps: null,
  serverEndpoint: null,
  preUp: null,
  postUp: null,
  preDown: null,
  postDown: null,
  jc: 42,
  jmin: 10,
  jmax: 60,
  contentPaddingAddition: null,
  rekeyAfterTime: null,
  rekeyTimeout: null,
  rejectAfterTime: null,
  keepaliveTimeout: null,
  maxHandshakeAttempts: null,
  disableCookies: null,
};

describe('wg config rendering (AWG path)', () => {
  test('server interface config renders AWG lines verbatim', () => {
    const conf = wg.generateServerInterface(iface, hooks);
    expect(conf).toContain('Jc = 8');
    expect(conf).toContain('S1 = 50');
    expect(conf).toContain('H1 = 5');
    // regression: `${{ line }}` used to interpolate an object literal
    expect(conf).not.toContain('[object Object]');
  });

  test('client config applies per-client junk override', () => {
    const conf = wg.generateClientConfig(iface, userConfig, client);
    expect(conf).toContain('Jc = 42');
    expect(conf).not.toContain('Jc = 8');
    expect(conf).toContain('S1 = 50');
    expect(conf).toContain('Endpoint = example.com:51820');
    expect(conf).not.toContain('[object Object]');
  });

  test('client without junk overrides inherits the interface', () => {
    const conf = wg.generateClientConfig(iface, userConfig, {
      ...client,
      jc: null,
      jmin: null,
      jmax: null,
    });
    expect(conf).toContain('Jc = 8');
  });
});
