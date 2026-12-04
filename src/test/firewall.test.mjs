import { describe, expect, test } from 'vitest';

import {
  generateRuleArgs,
  normalizePrefix,
  parseFirewallEntry,
  routedReplyFamilies,
  sanitizeComment,
} from '#server/utils/firewall';
import { FirewallIpsSchema } from '#server/utils/types';

describe('parseFirewallEntry (upstream #2418)', () => {
  test('plain IPv4', () => {
    expect(parseFirewallEntry('10.0.0.1')).toEqual({
      ip: '10.0.0.1',
      destPort: undefined,
      protocol: 'both',
    });
  });

  test('CIDR', () => {
    expect(parseFirewallEntry('10.0.0.0/24').ip).toBe('10.0.0.0/24');
  });

  test('IP with port, no protocol', () => {
    const p = parseFirewallEntry('192.168.1.5:443');
    expect(p).toMatchObject({ ip: '192.168.1.5', destPort: 443 });
  });

  test('IP with port and protocol', () => {
    const p = parseFirewallEntry('192.168.1.5:53/udp');
    expect(p).toMatchObject({
      ip: '192.168.1.5',
      destPort: 53,
      protocol: 'udp',
    });
  });

  test('bracketed IPv6 with port', () => {
    const p = parseFirewallEntry('[2001:db8::1]:443');
    expect(p).toMatchObject({ ip: '2001:db8::1', destPort: 443 });
  });

  test('bracketed bare IPv6', () => {
    expect(parseFirewallEntry('[::1]').ip).toBe('::1');
  });
});

describe('generateRuleArgs', () => {
  test('protocol both expands to tcp+udp rules', () => {
    const rules = generateRuleArgs(
      '10.8.0.2',
      parseFirewallEntry('10.0.0.5:443'),
      'c1'
    );
    expect(rules).toHaveLength(2);
    expect(rules[0]).toContain('-s 10.8.0.2 -d 10.0.0.5 -p tcp --dport 443');
    expect(rules[1]).toContain('-p udp --dport 443');
    expect(rules[0]).toContain('-m comment --comment "c1"');
    expect(rules[0].endsWith(' -j ACCEPT')).toBe(true);
  });
});

describe('sanitizeComment', () => {
  test('strips shell/iptables-dangerous characters', () => {
    const c = sanitizeComment(1, 'ev`il"; x=$(poweroff)');
    expect(c).not.toContain('`');
    expect(c).not.toContain('"');
    expect(c).not.toContain('$');
    expect(c).not.toContain(';');
    // ':' is stripped too by the conservative allow-list
    expect(c.startsWith('awg-easy1')).toBe(true);
  });

  test('max 64 chars', () => {
    expect(sanitizeComment(2, 'x'.repeat(200)).length).toBeLessThanOrEqual(64);
  });
});

describe('normalizePrefix (#2940 iptables -s needs canonical network)', () => {
  test('canonicalizes IPv4 CIDR host bits', () => {
    expect(normalizePrefix('10.0.0.5/24')).toBe('10.0.0.0/24');
  });

  test('canonicalizes IPv6 CIDR', () => {
    expect(normalizePrefix('2001:db8::1/64')).toBe('2001:db8::/64');
  });

  test('bare address passes through', () => {
    expect(normalizePrefix('192.168.9.9')).toBe('192.168.9.9');
  });
});

describe('routedReplyFamilies (#2940)', () => {
  const gw = (over = {}) => ({
    ipv4Address: '10.8.0.2',
    ipv6Address: 'fd00::2',
    serverAllowedIps: ['192.168.5.0/24'],
    ...over,
  });

  test('detects IPv4 routed sites', () => {
    expect(routedReplyFamilies([gw()], true)).toEqual(new Set(['IPv4']));
  });

  test('IPv6 sites skipped when IPv6 disabled', () => {
    expect(
      routedReplyFamilies(
        [gw({ serverAllowedIps: ['2001:db8:5::/64'] })],
        false
      ).size
    ).toBe(0);
  });

  test('client own tunnel address is not a routed site', () => {
    expect(
      routedReplyFamilies([gw({ serverAllowedIps: ['10.8.0.2'] })], true).size
    ).toBe(0);
  });

  test('mixed families', () => {
    expect(
      routedReplyFamilies(
        [gw({ serverAllowedIps: ['192.168.5.0/24', '2001:db8:5::/64'] })],
        true
      )
    ).toEqual(new Set(['IPv4', 'IPv6']));
  });
});

describe('FirewallIpsSchema (#2418 validation)', () => {
  test('accepts documented formats', () => {
    expect(
      FirewallIpsSchema.safeParse([
        '10.0.0.1',
        '10.0.0.0/24',
        '1.2.3.4:443',
        '1.2.3.4:53/udp',
        '[2001:db8::1]:443/tcp',
        '[::1]',
      ]).success
    ).toBe(true);
  });

  test('rejects garbage and impossible ports', () => {
    for (const bad of [
      ['abc'],
      ['999.1.1.1'],
      ['1.2.3.4:0'],
      ['1.2.3.4:70000'],
      ['10.0.0.0/24/tcp'], // protocol requires a port
      ['1.2.3.4:443/http'],
      ['10.0.0.0/24,10.0.1.0/24'],
    ]) {
      expect(FirewallIpsSchema.safeParse(bad).success, bad[0]).toBe(false);
    }
  });
});
