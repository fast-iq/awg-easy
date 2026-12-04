import { describe, expect, test } from 'vitest';

import { CPS_PROFILES, genCpsProfile } from '#server/utils/cps';

const H_UINT32_MAX = 0xffffffff;

/** first <b 0x...> hex block of a template */
function firstHexBlock(template) {
  const m = /^<b 0x([0-9a-f]+)>/.exec(template);
  return m ? m[1] : null;
}

function allHexBlocks(template) {
  return [...template.matchAll(/<b 0x([0-9a-f]*)>/g)].map((m) => m[1]);
}

describe('CPS profile generator', () => {
  const prefixes = {
    quic_initial: /^c[0-3]/, // long-header flag bits
    tls_client_hello: /^160301/, // TLS record: handshake, legacy version
    dtls: /^16fefd/, // DTLS 1.x record header
    sip: /^5245474953544552/, // ASCII "REGISTER"
    dns_query: /^[0-9a-f]{4}0100/, // random txid + standard-query flags
    wireguard_noise: /^01000000/, // Noise_IK message pattern 01 00 00 00
  };

  for (const profile of CPS_PROFILES) {
    test(`${profile}: structurally valid output`, () => {
      for (let n = 0; n < 20; n++) {
        const p = genCpsProfile(profile, { intensity: 'medium' });

        // decoy templates start with the right protocol bytes
        const hex = firstHexBlock(p.i1);
        expect(hex, `i1 hex block for ${profile}`).not.toBeNull();
        expect(hex).toMatch(prefixes[profile]);

        // every embedded hex blob is even-length and the whole template is
        // a sequence of parser-supported tags (amneziawg-go device/obf.go)
        for (const block of allHexBlocks(p.i1)) {
          expect(block.length % 2).toBe(0);
        }
        expect(p.i1).toMatch(/^((<b 0x[0-9a-f]*>)|<t>|<r \d+>|<rc \d+>)+$/);

        // sizes within uint16-ish interface limits
        expect(p.jc).toBeGreaterThanOrEqual(1);
        expect(p.jc).toBeLessThanOrEqual(128);
        expect(p.jmin).toBeGreaterThanOrEqual(0);
        expect(p.jmax).toBeGreaterThan(p.jmin);
        expect(p.jmax).toBeLessThanOrEqual(1280);
        expect(p.s1).toBeGreaterThanOrEqual(0);
        expect(p.s4).toBeGreaterThanOrEqual(0);

        // magic headers: single values, unique, uint32, ordered bands
        const h = [p.h1, p.h2, p.h3, p.h4];
        for (const v of h) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThan(0);
          expect(v).toBeLessThanOrEqual(H_UINT32_MAX);
        }
        expect(new Set(h).size).toBe(4);
        expect(p.h1).toBeLessThan(p.h2);
        expect(p.h2).toBeLessThan(p.h3);
        expect(p.h3).toBeLessThan(p.h4);

        // all five decoys present and below the interface schema length cap
        for (const iKey of ['i1', 'i2', 'i3', 'i4', 'i5']) {
          expect(p[iKey].length).toBeGreaterThan(0);
          expect(p[iKey].length).toBeLessThan(10000);
        }
      }
    });
  }

  test('intensity scales the decoy sizes', () => {
    const sample = (intensity) => {
      let total = 0;
      for (let n = 0; n < 40; n++) {
        const p = genCpsProfile('tls_client_hello', { intensity });
        total += p.i1.length + p.i2.length + p.i3.length;
      }
      return total;
    };
    const low = sample('low');
    const high = sample('high');
    // random overlap is possible per-sample; aggregate over 40 draws is stable
    expect(high).toBeGreaterThan(low);
  });

  test('mimicAll puts the protocol decoy into every slot', () => {
    const p = genCpsProfile('dtls', { mimicAll: true });
    for (const iKey of ['i1', 'i2', 'i3', 'i4', 'i5']) {
      expect(firstHexBlock(p[iKey])).toMatch(/^16fefd/);
    }
  });

  test('custom host caps the <rc> SNI length at 64', () => {
    const longHost = 'a'.repeat(200);
    const p = genCpsProfile('tls_client_hello', { host: longHost });
    const rc = /<rc (\d+)>/.exec(p.i1);
    expect(rc).not.toBeNull();
    expect(Number(rc[1])).toBeLessThanOrEqual(64);
  });

  test('endpoints stay compatible with the interface zod limits', () => {
    // i1-i5 templates are stored in string columns capped at 10000 chars
    for (const profile of CPS_PROFILES) {
      for (const intensity of ['low', 'medium', 'high']) {
        const p = genCpsProfile(profile, { intensity, mimicAll: true });
        for (const iKey of ['i1', 'i2', 'i3', 'i4', 'i5']) {
          expect(p[iKey].length).toBeLessThan(10000);
        }
      }
    }
  });
});
