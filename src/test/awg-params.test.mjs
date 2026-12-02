// generateAwgObfuscationParams is imported straight from the source module
// (pure TS, no nitro context) so the real generator is under test.
import { expect, test } from 'vitest';
import { generateAwgObfuscationParams } from '../server/utils/awg-params';

const MTU = 1280;
const S1_MAX_MTU = MTU - 148;
const S2_MAX_MTU = MTU - 92;

test('jmax always greater than jmin', () => {
  for (let i = 0; i < 5000; i++) {
    const p = generateAwgObfuscationParams();
    expect(p.jmax).toBeGreaterThan(p.jmin);
  }
});

test('s2 never equals s1 + 56 (initiation/response size collision)', () => {
  for (let i = 0; i < 5000; i++) {
    const p = generateAwgObfuscationParams();
    expect(p.s2).not.toBe(p.s1 + 56);
  }
});

test('sizes respect MTU limits', () => {
  for (let i = 0; i < 5000; i++) {
    const p = generateAwgObfuscationParams();
    expect(p.s1).toBeLessThanOrEqual(S1_MAX_MTU);
    expect(p.s2).toBeLessThanOrEqual(S2_MAX_MTU);
    expect(p.jc).toBeGreaterThanOrEqual(4);
    expect(p.jmax).toBeLessThanOrEqual(MTU);
  }
});

test('magic headers h1-h4 are pairwise distinct', () => {
  for (let i = 0; i < 500; i++) {
    const { h1, h2, h3, h4 } = generateAwgObfuscationParams();
    expect(new Set([h1, h2, h3, h4]).size).toBe(4);
  }
});
