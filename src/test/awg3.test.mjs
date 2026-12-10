import { describe, expect, test } from 'vitest';

import * as serverTypes from '#server/utils/types';

// repository types need the Nuxt auto-imports materialised (see injection.test)
Object.assign(globalThis, serverTypes);
const { InterfaceUpdateSchema } =
  await import('#db/repositories/interface/types');
const {
  buildAwgLines,
  clientAwgParameters,
  interfaceAwgParameters,
  randomizeClientJunkParameters,
  awgStampedParamsDiffer,
} = await import('#server/utils/awg');

const { KeySchema, AwgRangeSchema } = serverTypes;

const baseIface = {
  jc: 8,
  jmin: 8,
  jmax: 80,
  s1: 50,
  s2: 85,
  s3: 0,
  s4: 0,
  h1: 1376979037,
  h2: 1283620850,
  h3: 917053776,
  h4: 696394151,
  i1: '<b 0x10>',
  i2: '',
  i3: '',
  i4: '',
  i5: '',
  j1: '',
  j2: '',
  j3: '',
  itime: 0,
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

const baseClient = {
  contentPaddingAddition: null,
  rekeyAfterTime: null,
  rekeyTimeout: null,
  rejectAfterTime: null,
  keepaliveTimeout: null,
  maxHandshakeAttempts: null,
  disableCookies: null,
};

describe('buildAwgLines (upstream #2804)', () => {
  test('skips null and empty values', () => {
    const lines = buildAwgLines({ A: null, B: '', C: 0, D: 5, E: 'x' });
    expect(lines).toEqual(['D = 5', 'E = x']);
  });

  test('booleans render as on/off, never true/false', () => {
    expect(buildAwgLines({ On: true, Off: false })).toEqual([
      'On = on',
      'Off = off',
    ]);
  });

  test('false is emitted (only null/empty are skipped)', () => {
    expect(buildAwgLines({ DisableCookies: false })).toEqual([
      'DisableCookies = off',
    ]);
  });
});

describe('interfaceAwgParameters', () => {
  test('legacy AWG 1.x output shape unchanged', () => {
    const lines = buildAwgLines(interfaceAwgParameters(baseIface));
    expect(lines[0]).toBe('Jc = 8');
    expect(lines).toContain('S1 = 50');
    expect(lines).toContain('S2 = 85');
    expect(lines).not.toContain('S3 = 0');
    expect(lines.some((l) => l.startsWith('I2'))).toBe(false);
    expect(lines.some((l) => l.startsWith('Itime'))).toBe(false);
  });

  test('3.x params appear when set', () => {
    const lines = buildAwgLines(
      interfaceAwgParameters({
        ...baseIface,
        headerProtectionKey: Buffer.alloc(32, 7).toString('base64'),
        rekeyAfterTime: '120',
        randomTrailers: true,
      })
    );
    expect(lines).toContain(
      'HeaderProtectionKey = ' + Buffer.alloc(32, 7).toString('base64')
    );
    expect(lines).toContain('RekeyAfterTime = 120');
    expect(lines).toContain('RandomTrailers = on');
  });
});

describe('clientAwgParameters', () => {
  test('legacy params mirror the interface exactly (no per-client junk)', () => {
    const lines = buildAwgLines(
      clientAwgParameters(baseIface, { ...baseClient })
    );
    expect(lines).toContain('Jc = 8');
    expect(lines).toContain('H1 = 1376979037');
    expect(lines).toContain('I1 = <b 0x10>');
  });

  test('per-client 3.x values override, null falls back to interface', () => {
    const iface = { ...baseIface, rekeyAfterTime: '120' };
    const own = buildAwgLines(
      clientAwgParameters(iface, { ...baseClient, rekeyAfterTime: '300' })
    );
    const inherit = buildAwgLines(clientAwgParameters(iface, baseClient));
    expect(own).toContain('RekeyAfterTime = 300');
    expect(own).not.toContain('RekeyAfterTime = 120');
    expect(inherit).toContain('RekeyAfterTime = 120');
  });

  test('HPK and RandomTrailers always come from the interface', () => {
    const iface = {
      ...baseIface,
      headerProtectionKey: Buffer.alloc(32, 7).toString('base64'),
      randomTrailers: true,
    };
    const lines = buildAwgLines(clientAwgParameters(iface, baseClient));
    expect(lines).toContain(
      'HeaderProtectionKey = ' + Buffer.alloc(32, 7).toString('base64')
    );
    expect(lines).toContain('RandomTrailers = on');
  });
});

describe('randomizeClientJunkParameters (P0zitiff4ik port)', () => {
  test('stays within protocol limits across many draws', () => {
    for (let i = 0; i < 100; i++) {
      const { jc, jmin, jmax } = randomizeClientJunkParameters();
      expect(jc).toBeGreaterThanOrEqual(1);
      expect(jc).toBeLessThanOrEqual(128);
      expect(jmin).toBeGreaterThanOrEqual(0);
      expect(jmin).toBeLessThanOrEqual(1279);
      expect(jmax).toBeGreaterThan(jmin);
      expect(jmax).toBeLessThanOrEqual(1280);
    }
  });

  test('client junk overrides the interface, null inherits', () => {
    const own = buildAwgLines(
      clientAwgParameters(baseIface, {
        ...baseClient,
        jc: 42,
        jmin: 10,
        jmax: 60,
      })
    );
    expect(own).toContain('Jc = 42');
    expect(own).not.toContain('Jc = 8');
    const inherit = buildAwgLines(clientAwgParameters(baseIface, baseClient));
    expect(inherit).toContain('Jc = 8');
    // S1 stays the interface value regardless of client junk
    expect(own).toContain('S1 = 50');
  });
});

describe('awgStampedParamsDiffer (stale-config stamping)', () => {
  test('same values posted back do not count as a change', () => {
    const current = { jc: 8, s1: 50, headerProtectionKey: null, h1: 5 };
    expect(
      awgStampedParamsDiffer(current, {
        jc: 8,
        s1: 50,
        headerProtectionKey: null,
        h1: 5,
      })
    ).toBe(false);
  });

  test('any stamped field change is detected', () => {
    const current = { jc: 8, s1: 50, headerProtectionKey: null };
    expect(awgStampedParamsDiffer(current, { jc: 9, s1: 50 })).toBe(true);
    expect(
      awgStampedParamsDiffer(current, { headerProtectionKey: 'AAAA' })
    ).toBe(true);
  });

  test('non-stamped fields and untouched stamped fields are ignored', () => {
    const current = { jc: 8, s1: 50, port: 51820 };
    // only a non-stamped field changed
    expect(awgStampedParamsDiffer(current, { port: 51900 })).toBe(false);
    // stamped field present but equal — the form posts everything back
    expect(awgStampedParamsDiffer(current, { jc: 8, s1: 50 })).toBe(false);
  });
});

describe('KeySchema — 32-byte canonical base64 (upstream #2804)', () => {
  const valid = Buffer.alloc(32, 7).toString('base64');

  test('accepts a real 32 byte key', () => {
    expect(KeySchema.safeParse(valid).success).toBe(true);
  });

  test('rejects wrong length and non-canonical base64', () => {
    expect(KeySchema.safeParse('aGVsbG8=').success).toBe(false);
    expect(KeySchema.safeParse(valid + '=').success).toBe(false);
    expect(KeySchema.safeParse('not base64!!').success).toBe(false);
  });

  test('rejects newline injection', () => {
    expect(KeySchema.safeParse('AAAA\nJc = 128').success).toBe(false);
  });

  test('null passes (not set)', () => {
    expect(KeySchema.safeParse(null).success).toBe(true);
  });
});

describe('AwgRangeSchema (uint16 range)', () => {
  test('single number and range accepted, canonicalized', () => {
    expect(AwgRangeSchema.parse(' 30 ')).toBe('30');
    expect(AwgRangeSchema.parse('30-90')).toBe('30-90');
    expect(AwgRangeSchema.parse('7-7')).toBe('7');
  });

  test('uint16 bounds', () => {
    expect(AwgRangeSchema.safeParse('0').success).toBe(true);
    expect(AwgRangeSchema.safeParse('65535').success).toBe(true);
    expect(AwgRangeSchema.safeParse('65536').success).toBe(false);
    expect(AwgRangeSchema.safeParse('1').success).toBe(true);
    expect(AwgRangeSchema.safeParse('90-30').success).toBe(false);
    expect(AwgRangeSchema.safeParse('abc').success).toBe(false);
    expect(AwgRangeSchema.safeParse('1.5').success).toBe(false);
  });
});

describe('InterfaceUpdateSchema — HPK requires S1-S4 >= 12 (#2804)', () => {
  const validKey = Buffer.alloc(32, 7).toString('base64');
  const base = {
    ipv4Cidr: '10.8.0.0/24',
    ipv6Cidr: 'fd42:4242:4242::0/64',
    mtu: 1420,
    port: 51820,
    device: 'wg0',
    enabled: true,
    firewallEnabled: false,
    paramsChangedAt: null,
    jc: 8,
    jmin: 8,
    jmax: 80,
    s1: 50,
    s2: 85,
    s3: 0,
    s4: 0,
    h1: 5,
    h2: 6,
    h3: 7,
    h4: 8,
    i1: '',
    i2: '',
    i3: '',
    i4: '',
    i5: '',
    j1: '',
    j2: '',
    j3: '',
    itime: 0,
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

  test('without HPK the small S3/S4 stay valid', () => {
    expect(InterfaceUpdateSchema.safeParse(base).success).toBe(true);
  });

  test('with HPK, S3/S4 below 12 are rejected with path', () => {
    const res = InterfaceUpdateSchema.safeParse({
      ...base,
      headerProtectionKey: validKey,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      const paths = res.error.issues.map((i) => i.path[0]);
      expect(paths).toContain('s3');
      expect(paths).toContain('s4');
    }
  });

  test('with HPK and all S >= 12 it passes', () => {
    expect(
      InterfaceUpdateSchema.safeParse({
        ...base,
        headerProtectionKey: validKey,
        s1: 50,
        s2: 85,
        s3: 12,
        s4: 15,
      }).success
    ).toBe(true);
  });

  // Windows client (amneziawg-windows-client) validates H1-H4 as int32, so
  // values above 2^31-1 fail config import there — server must not allow them.
  test('H above 2147483647 is rejected', () => {
    const res = InterfaceUpdateSchema.safeParse({ ...base, h1: 2147483648 });
    expect(res.success).toBe(false);
    expect(
      InterfaceUpdateSchema.safeParse({ ...base, h4: 2147483647 }).success
    ).toBe(true);
  });

  // amneziawg-linux-kernel-module drops exactly-handshake-sized transport
  // packets when RandomTrailers is off; S2 = S4 + 4 kills the session.
  test('S2 equal to S4 + 4 is rejected', () => {
    expect(
      InterfaceUpdateSchema.safeParse({ ...base, s4: 40, s2: 44 }).success
    ).toBe(false);
    expect(
      InterfaceUpdateSchema.safeParse({ ...base, s4: 40, s2: 45 }).success
    ).toBe(true);
  });
});
