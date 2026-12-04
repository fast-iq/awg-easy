import { describe, expect, test } from 'vitest';

import {
  AllowedIpsSchema,
  isAddressOrCidr,
  isValidRouteTarget,
} from '#server/utils/types';

describe('AllowedIpsSchema (upstream #2864)', () => {
  test('accepts plain IPs and CIDRs', () => {
    expect(
      AllowedIpsSchema.safeParse([
        '10.0.0.1',
        '10.0.0.0/24',
        '0.0.0.0/0',
        '2001:db8::1',
        '2001:db8::/64',
        '::/0',
      ]).success
    ).toBe(true);
  });

  test('rejects comma-joined entries', () => {
    expect(
      AllowedIpsSchema.safeParse(['10.0.0.0/24,10.0.1.0/24']).success
    ).toBe(false);
  });

  test('rejects whitespace-padded entries', () => {
    expect(AllowedIpsSchema.safeParse([' 10.0.0.0/24']).success).toBe(false);
    expect(AllowedIpsSchema.safeParse(['10.0.0.0/24 ']).success).toBe(false);
  });

  test('rejects non-address entries', () => {
    expect(AllowedIpsSchema.safeParse(['example.com']).success).toBe(false);
    expect(AllowedIpsSchema.safeParse(['10.0.0.0/33']).success).toBe(false);
    expect(AllowedIpsSchema.safeParse(['10.0.0.1:443']).success).toBe(false);
  });

  test('rejects an empty list', () => {
    expect(AllowedIpsSchema.safeParse([]).success).toBe(false);
  });
});

describe('isAddressOrCidr', () => {
  test('bare v4/v6 and CIDRs pass, garbage fails', () => {
    expect(isAddressOrCidr('10.8.0.2')).toBe(true);
    expect(isAddressOrCidr('fe80::1')).toBe(true);
    expect(isAddressOrCidr('10.8.0.0/24')).toBe(true);
    expect(isAddressOrCidr('999.1.1.1')).toBe(false);
    expect(isAddressOrCidr('10.0.0.')).toBe(false);
  });
});

describe('isValidRouteTarget', () => {
  test('rejects default routes', () => {
    expect(isValidRouteTarget('0.0.0.0/0')).toBe(false);
    expect(isValidRouteTarget('::/0')).toBe(false);
  });

  test('accepts bare v6 (regression: only /32 was appended before)', () => {
    expect(isValidRouteTarget('2001:db8::1')).toBe(true);
    expect(isValidRouteTarget('2001:db8::/64')).toBe(true);
    expect(isValidRouteTarget('192.168.8.0/24')).toBe(true);
    expect(isValidRouteTarget('abc')).toBe(false);
    expect(isValidRouteTarget('192.168.1.0/99')).toBe(false);
  });
});
