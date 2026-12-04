import type { ClientType } from '#db/repositories/client/types';
import type { InterfaceType } from '#db/repositories/interface/types';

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
 * Obfuscation parameters for a client's [Interface] block.
 *
 * This fork keeps the legacy semantics for the AWG 1.x parameters: the
 * clients mirror the server interface values exactly (clients have no own
 * junk columns). The AWG 3.x additions are per-client and fall back to the
 * interface value when unset. HeaderProtectionKey and RandomTrailers must be
 * identical on both ends of the tunnel and are therefore always interface
 * values (upstream #2804).
 */
export function clientAwgParameters(
  iface: InterfaceType,
  client: ClientType
): AwgParameters {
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
