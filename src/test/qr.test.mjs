import { describe, expect, test } from 'vitest';

import { compactDecoys, pickQrPayload, stripDecoys } from '#server/utils/qr';

/** realistic CPS config: one ~2.4 KB I1 decoy template pushes it to ~2.9 KB (QR v40) */
function hugeConfig() {
  const hex = 'a1b2'.repeat(600); // 2400 hex chars
  return [
    '[Interface]',
    'PrivateKey = a'.repeat(1) + 'B'.repeat(42) + '=',
    'Address = 10.8.0.2/32',
    'MTU = 1420',
    'Jc = 6',
    'Jmin = 22',
    'Jmax = 899',
    'S1 = 18',
    'H1 = 1766754999',
    `I1 = <b 0x${hex}><rc 16><r 48><t>`,
    '[Peer]',
    'PublicKey = S2aQ/4IQHu6THECAKFq4t5PKwVl4xYpc2DnvJrjy20Q=',
    'AllowedIPs = 0.0.0.0/0',
    'Endpoint = 157.228.151.236:51820',
  ].join('\n');
}

function smallConfig() {
  return [
    '[Interface]',
    'PrivateKey = x',
    'Address = 10.8.0.2/32',
    '[Peer]',
    'PublicKey = y',
  ].join('\n');
}

describe('compactDecoys', () => {
  test('keeps keys and non-decoy lines, swaps templates for a compact valid one', () => {
    const out = compactDecoys(hugeConfig());
    expect(out).toContain('Jc = 6');
    expect(out).toContain('Jmax = 899');
    expect(out).toContain('Endpoint = 157.228.151.236:51820');
    const i1 = /^I1 = (.*)$/m.exec(out)[1];
    // joined-tag chain, known builders only, even-length hex
    expect(i1).toMatch(/^(<[a-z]+ ?[0-9a-z]*>)+$/);
    const hex = /^<b 0x([0-9a-f]+)>/.exec(i1)[1];
    expect(hex.length % 2).toBe(0);
    expect(out.length).toBeLessThan(hugeConfig().length / 2);
  });
});

describe('stripDecoys', () => {
  test('removes all I1-I5 lines', () => {
    const out = stripDecoys(`${hugeConfig()}\nI5 = <t>`);
    expect(out).not.toMatch(/^I[1-5] /m);
    expect(out).toContain('Jc = 6');
  });
});

describe('pickQrPayload', () => {
  test('small configs keep full fidelity', () => {
    const sel = pickQrPayload(smallConfig());
    expect(sel.mode).toBe('full');
    expect(sel.svg).toContain('<svg');
  });

  test('medium configs (within ECC-medium v30 capacity) stay full', () => {
    const config = `${smallConfig()}\n# ${'z'.repeat(1000)}`;
    const sel = pickQrPayload(config);
    expect(sel.mode).toBe('full');
  });

  test('CPS-sized configs degrade to compact decoys, not to v40', () => {
    const config = hugeConfig();
    expect(config.length).toBeGreaterThan(2500);
    const sel = pickQrPayload(config);
    expect(sel.mode).toBe('compact');
    expect(sel.svg).toContain('<svg');
  });

  test('configs that cannot fit even stripped return null', () => {
    const monster = `${smallConfig()}\n${'A'.repeat(4000)}`;
    expect(pickQrPayload(monster)).toBeNull();
  });
});
