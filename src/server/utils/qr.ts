/**
 * Scan-reliability-aware QR encoding for client configs.
 *
 * A QR version is the module grid size (v1 = 21×21, vN = 17N + 4). Phones can
 * reliably scan roughly up to version 30 (134×134 modules) off a laptop
 * screen; denser codes (a 2.9 KB full config lands on v40, ECC low) are
 * misread surprisingly often — ZXing then hands the app a garbled string and
 * the config parser reports "unknown section in Config", which is deeply
 * confusing because nothing is wrong with the config itself.
 *
 * So instead of emitting unreadable QRs we degrade the payload in two steps,
 * keeping obfuscation intact as long as possible:
 *   1. full config as-is;
 *   2. compact decoy templates — I1-I5 replaced with a short, valid TLS-like
 *      pattern. Junk sizes (jc/jmin/jmax), paddings and magic headers are
 *      untouched, so the client still jitters and pads packets; only the
 *      mimicry fidelity of the first bytes drops for QR-imported clients.
 *      (Decoy templates are sender-local — they never need to match the
 *      server, so any valid template works.)
 *   3. last resort: strip I1-I5 entirely.
 * The download-file and `vpn://` link always carry the full-fidelity config.
 */

import { encodeQR } from 'qr';

const QR_ECC_LEVELS = ['high', 'medium', 'quartile', 'low'] as const;
type QrEcc = (typeof QR_ECC_LEVELS)[number];

/**
 * Byte-mode capacity at QR version 30 (max we treat as reliably scannable),
 * ISO/IEC 18004 Table 7. Data that fits here is guaranteed to encode at
 * version ≤ 30 with that ECC level.
 */
const V30_BYTE_CAPACITY: Record<QrEcc, number> = {
  high: 691,
  medium: 1321,
  quartile: 971,
  low: 1698,
};

/** Short valid decoy template: TLS record-ish bytes + tag + random filler. */
const COMPACT_DECOY_TEMPLATE = '<b 0x16030102000001000000000000><t><r 64>';

/**
 * Legacy ECC cascade with no version cap (used by the Amnezia container QR,
 * whose payload is zlib-compressed and usually stays well under v30 anyway).
 */
export function tryEncodeQrSvg(data: string): string | null {
  for (const ecc of QR_ECC_LEVELS) {
    try {
      return encodeQR(data, 'svg', { ecc, scale: 2, encoding: 'byte' });
    } catch {
      // capacity overflow — try a weaker error correction level
    }
  }
  return null;
}

function encodeScanable(data: string): string | null {
  const byteLength = Buffer.byteLength(data, 'utf8');
  for (const ecc of QR_ECC_LEVELS) {
    if (byteLength <= V30_BYTE_CAPACITY[ecc]) {
      return encodeQR(data, 'svg', { ecc, scale: 2, encoding: 'byte' });
    }
  }
  return null;
}

/** I1-I5 decoy templates are sender-local decoration — safe to compact or drop. */
export function compactDecoys(config: string): string {
  return config.replace(
    /^(I[1-5]) = .*$/gm,
    (_m, key: string) => `${key} = ${COMPACT_DECOY_TEMPLATE}`
  );
}

export function stripDecoys(config: string): string {
  return config.replace(/^I[1-5] = .*$/gm, '');
}

export type QrSelection = {
  svg: string;
  /** Which fidelity made it into the QR. */
  mode: 'full' | 'compact' | 'stripped';
};

/**
 * Pick the highest-fidelity payload that still encodes into a reliably
 * scannable QR (version ≤ 30), or null if even the stripped config is too big.
 */
export function pickQrPayload(config: string): QrSelection | null {
  const full = encodeScanable(config);
  if (full !== null) {
    return { svg: full, mode: 'full' };
  }
  const compact = encodeScanable(compactDecoys(config));
  if (compact !== null) {
    return { svg: compact, mode: 'compact' };
  }
  const stripped = encodeScanable(stripDecoys(config));
  if (stripped !== null) {
    return { svg: stripped, mode: 'stripped' };
  }
  return null;
}
