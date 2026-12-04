import { describe, expect, test } from 'vitest';

import * as serverTypes from '#server/utils/types';

// Repository type modules rely on Nuxt server auto-imports (t, safeStringRefine,
// …) that only exist inside nitro — materialise them before dynamic import.
Object.assign(globalThis, serverTypes);
const { ClientUpdateSchema } = await import('#db/repositories/client/types');

const { AddressSchema, controlStringRefine } = serverTypes;

describe('controlStringRefine (upstream #2669)', () => {
  test('rejects control characters', () => {
    expect(controlStringRefine.safeParse('evil\nvalue').success).toBe(false);
    expect(controlStringRefine.safeParse('evil\x00value').success).toBe(false);
    expect(controlStringRefine.safeParse('evil\x7fvalue').success).toBe(false);
    expect(controlStringRefine.safeParse('plain value').success).toBe(true);
  });

  test('AddressSchema rejects newline injection', () => {
    expect(AddressSchema.safeParse('10.0.0.1\nPrivateKey = leak').success).toBe(
      false
    );
  });
});

describe('client address4/address6 (upstream #2669)', () => {
  test('address4 must be a valid IPv4', () => {
    expect(
      ClientUpdateSchema.shape.ipv4Address.safeParse('999.1.1.1').success
    ).toBe(false);
    expect(
      ClientUpdateSchema.shape.ipv4Address.safeParse('10.8.0.5').success
    ).toBe(true);
  });

  test('address6 must be a valid IPv6', () => {
    expect(
      ClientUpdateSchema.shape.ipv6Address.safeParse('10.8.0.5').success
    ).toBe(false);
    expect(
      ClientUpdateSchema.shape.ipv6Address.safeParse('fd00::1:1').success
    ).toBe(true);
  });

  test('name rejects control characters (config/filename injection)', () => {
    expect(
      ClientUpdateSchema.shape.name.safeParse('evil\nAllowedIPs = 0.0.0.0/0')
        .success
    ).toBe(false);
    expect(ClientUpdateSchema.shape.name.safeParse('good name').success).toBe(
      true
    );
  });
});
