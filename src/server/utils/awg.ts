import { randomInt } from 'node:crypto';

import type { ClientType } from '#db/repositories/client/types';
import type { InterfaceType } from '#db/repositories/interface/types';

const JUNK_JC_MIN = 1;
const JUNK_JC_MAX = 128;
const JUNK_JMIN_MIN = 0;
const JUNK_JMIN_MAX = 1279;
const JUNK_JMAX_MAX = 1280;

/**
 * Per-client junk-train values within AmneziaWG's supported limits
 * (P0zitiff4ik port; Jc/Jmin/Jmax are sender-side, so randomizing them
 * de-correlates clients without breaking the handshake).
 */
export function randomizeClientJunkParameters(): Pick<
  ClientType,
  'jc' | 'jmin' | 'jmax'
> {
  const jmin = randomInt(JUNK_JMIN_MIN, JUNK_JMIN_MAX + 1);

  return {
    jc: randomInt(JUNK_JC_MIN, JUNK_JC_MAX + 1),
    jmin,
    jmax: randomInt(jmin + 1, JUNK_JMAX_MAX + 1),
  };
}

/**
 * A parameter written as `Key = value` into a configuration section.
 * `null`/empty means "not set" and is left out entirely (upstream #2804).
 */
type AwgParameters = Record<string, string | number | boolean | null>;

/**
 * amneziawg-tools parses booleans with `parse_bool`, which only accepts
 * `on`, `off` or a plain number — not `true` / `false`.
 */
function formatBoolean(value: boolean) {
  return value ? 'on' : 'off';
}

export function buildAwgLines(parameters: AwgParameters) {
  const lines: string[] = [];

  for (const [key, value] of Object.entries(parameters)) {
    if (typeof value === 'boolean') {
      lines.push(`${key} = ${formatBoolean(value)}`);
      continue;
    }

    if (!value) continue;

    lines.push(`${key} = ${value}`);
  }

  return lines;
}

/** Obfuscation parameters for the server's own interface */
export function interfaceAwgParameters(iface: InterfaceType): AwgParameters {
  return {
    Jc: iface.jc,
    Jmin: iface.jmin,
    Jmax: iface.jmax,
    S1: iface.s1,
    S2: iface.s2,
    S3: iface.s3,
    S4: iface.s4,
    H1: iface.h1,
    H2: iface.h2,
    H3: iface.h3,
    H4: iface.h4,
    I1: iface.i1,
    I2: iface.i2,
    I3: iface.i3,
    I4: iface.i4,
    I5: iface.i5,
    J1: iface.j1,
    J2: iface.j2,
    J3: iface.j3,
    Itime: iface.itime,
    HeaderProtectionKey: iface.headerProtectionKey,
    ContentPaddingAddition: iface.contentPaddingAddition,
    RekeyAfterTime: iface.rekeyAfterTime,
    RekeyTimeout: iface.rekeyTimeout,
    RejectAfterTime: iface.rejectAfterTime,
    KeepaliveTimeout: iface.keepaliveTimeout,
    MaxHandshakeAttempts: iface.maxHandshakeAttempts,
    RandomTrailers: iface.randomTrailers,
    DisableCookies: iface.disableCookies,
  };
}

/**
 * Interface fields whose change invalidates already-downloaded client
 * configs (junk/obfuscation parameters and 3.x additions). Server key-pair
 * rotation is stamped separately in updateKeyPair().
 */
export const AWG_STAMPED_FIELDS = [
  'jc',
  'jmin',
  'jmax',
  's1',
  's2',
  's3',
  'h1',
  'h2',
  'h3',
  'h4',
  'i1',
  'i2',
  'i3',
  'i4',
  'i5',
  'j1',
  'j2',
  'j3',
  'itime',
  'headerProtectionKey',
  'contentPaddingAddition',
  'rekeyAfterTime',
  'rekeyTimeout',
  'rejectAfterTime',
  'keepaliveTimeout',
  'maxHandshakeAttempts',
  'randomTrailers',
  'disableCookies',
] as const;

/**
 * True when the partial update changes at least one stamped field's actual
 * value (updates POST the whole form back, so key presence is not enough).
 * String comparison normalises Date/number/null shapes from drizzle.
 */
export function awgStampedParamsDiffer(
  current: Partial<InterfaceType>,
  data: object
): boolean {
  const d = data as Record<string, unknown>;
  return AWG_STAMPED_FIELDS.some(
    (field) => field in d && String(current[field]) !== String(d[field])
  );
}

/**
 * Obfuscation parameters for a client's [Interface] block.
 *
 * S1-S4/H1-H4 (and the AWG 3.x HeaderProtectionKey/RandomTrailers) must be
 * identical on both ends of the tunnel, so they always come from the
 * interface. Jc/Jmin/Jmax are sender-side junk-train values: a client may
 * carry its own random values, null inherits the interface (de-correlation
 * port from P0zitiff4ik). The remaining AWG 3.x parameters are per-client
 * with interface fallback (upstream #2804).
 */
export function clientAwgParameters(
  iface: InterfaceType,
  client: ClientType
): AwgParameters {
  return {
    Jc: client.jc ?? iface.jc,
    Jmin: client.jmin ?? iface.jmin,
    Jmax: client.jmax ?? iface.jmax,
    S1: iface.s1,
    S2: iface.s2,
    S3: iface.s3,
    S4: iface.s4,
    H1: iface.h1,
    H2: iface.h2,
    H3: iface.h3,
    H4: iface.h4,
    I1: iface.i1,
    I2: iface.i2,
    I3: iface.i3,
    I4: iface.i4,
    I5: iface.i5,
    J1: iface.j1,
    J2: iface.j2,
    J3: iface.j3,
    Itime: iface.itime,
    HeaderProtectionKey: iface.headerProtectionKey,
    ContentPaddingAddition:
      client.contentPaddingAddition ?? iface.contentPaddingAddition,
    RekeyAfterTime: client.rekeyAfterTime ?? iface.rekeyAfterTime,
    RekeyTimeout: client.rekeyTimeout ?? iface.rekeyTimeout,
    RejectAfterTime: client.rejectAfterTime ?? iface.rejectAfterTime,
    KeepaliveTimeout: client.keepaliveTimeout ?? iface.keepaliveTimeout,
    MaxHandshakeAttempts:
      client.maxHandshakeAttempts ?? iface.maxHandshakeAttempts,
    RandomTrailers: iface.randomTrailers,
    DisableCookies: client.disableCookies ?? iface.disableCookies,
  };
}
