import { isIP } from 'node:net';
import type { ZodSchema } from 'zod';
import z from 'zod';
import type { H3Event, EventHandlerRequest } from 'h3';
import isCidr from 'is-cidr';
import { roles } from '#shared/utils/permissions';

export type ID = number;

/**
 * return the string as is
 *
 * used for i18n ally
 */
export const t = (v: string) => v;

export const safeStringRefine = z
  .string()
  .refine(
    (v) => v !== '__proto__' && v !== 'constructor' && v !== 'prototype',
    { message: t('zod.stringMalformed') }
  );

function hasControlChars(str: string) {
  // eslint-disable-next-line no-control-regex
  return /[\x00-\x1F\x7F]/.test(str);
}

/**
 * Rejects control characters (NUL, newline, ESC, DEL, …). Values validated
 * with this end up interpolated into generated files and shell commands
 * (`wg-quick`, `ip route`, `awg syncconf`) — a control character there is a
 * config/shell injection primitive (upstream #2669). NOT for hooks, where
 * newlines are legitimate.
 */
export const controlStringRefine = z
  .string()
  .refine((v) => !hasControlChars(v), { message: t('zod.stringMalformed') });

/**
 * Default routes must never be delegated to a single peer.
 */
const BLOCKED_ROUTE_TARGETS = new Set(['0.0.0.0/0', '::/0']);

/**
 * Accepts a CIDR block or a bare IPv4/IPv6 address — both are valid
 * WireGuard AllowedIPs / `ip route` targets. Used for Server Allowed IPs,
 * which end up in shell commands (`ip route replace`), so it must be strict.
 */
export const isValidRouteTarget = (v: string): boolean =>
  !BLOCKED_ROUTE_TARGETS.has(v) &&
  (isCidr(v) !== 0 || isCidr(`${v}/32`) !== 0 || isCidr(`${v}/128`) !== 0);

/**
 * Single AllowedIPs entry: a bare IPv4/IPv6 address or a CIDR block.
 * Anything else (comma-joined lists, hostnames, `ip:port`, stray
 * whitespace) corrupts the generated WireGuard config and our
 * `ip route replace` calls — upstream #2864.
 */
export const isAddressOrCidr = (v: string): boolean =>
  isIP(v) !== 0 || isCidr(v) !== 0;

/**
 * WireGuard public/private key: 32 bytes base64 (44 chars ending with '=')
 */
export const WireGuardKeySchema = z
  .string({ message: t('zod.stringMalformed') })
  .regex(/^[A-Za-z0-9+/]{43}=$/, t('zod.stringMalformed'));

export const EnabledSchema = z.boolean({ message: t('zod.enabled') });

export const MtuSchema = z
  .number({ message: t('zod.mtu') })
  // min for IPv6 is 1280, but we allow lower for IPv4
  .min(1024, { message: t('zod.mtu') })
  .max(9000, { message: t('zod.mtu') });

export const PortSchema = z
  .number({ message: t('zod.port') })
  .min(1, { message: t('zod.port') })
  .max(65535, { message: t('zod.port') });

export const PersistentKeepaliveSchema = z
  .number({ message: t('zod.persistentKeepalive') })
  .min(0, t('zod.persistentKeepalive'))
  .max(65535, t('zod.persistentKeepalive'));

export const AddressSchema = z
  .string({ message: t('zod.address') })
  .min(1, { message: t('zod.address') })
  .pipe(safeStringRefine)
  .pipe(controlStringRefine);

export const DnsSchema = z.array(AddressSchema, { message: t('zod.dns') });

// Each entry is a single IP or CIDR — comma-joined or non-address entries
// break the generated config and the shell route commands (upstream #2864)
const AllowedIpEntrySchema = AddressSchema.refine(isAddressOrCidr, {
  message: t('zod.allowedIpsInvalid'),
});

export const AllowedIpsSchema = z
  .array(AllowedIpEntrySchema, { message: t('zod.allowedIps') })
  .min(1, { message: t('zod.allowedIps') });

// Per-client firewall entries (upstream #2418): IP, CIDR, IP:port,
// [IPv6]:port, each optionally suffixed with /tcp or /udp. These values
// reach iptables arguments, so the format is checked strictly.
const FirewallIpEntrySchema = z
  .string({ message: t('zod.client.firewallIps') })
  .refine(
    (entry) => {
      const hasProto = /\/(tcp|udp)$/i.test(entry);
      const stripped = entry.replace(/\/(tcp|udp)$/i, '');

      // /tcp and /udp are only meaningful together with a port
      if (hasProto && !/:\d+$/.test(stripped)) {
        return false;
      }

      // plain IP or CIDR
      if (isIP(stripped) !== 0 || isCidr(stripped) !== 0) {
        return true;
      }

      // bracketed IPv6 without port: [::1]
      const bracketed = stripped.match(/^\[(.+)\]$/);
      if (bracketed && bracketed[1]) {
        return isIP(bracketed[1]) !== 0 || isCidr(bracketed[1]) !== 0;
      }

      // IP:port (IPv4:port or [IPv6]:port)
      const withPort = stripped.match(/^(.+):(\d+)$/);
      if (withPort && withPort[1] && withPort[2]) {
        const cleanIp = withPort[1].replace(/^\[|\]$/g, '');
        const port = Number.parseInt(withPort[2], 10);
        return (
          (isIP(cleanIp) !== 0 || isCidr(cleanIp) !== 0) &&
          port >= 1 &&
          port <= 65535
        );
      }

      return false;
    },
    { message: t('zod.client.firewallIpsInvalid') }
  );

export const FirewallIpsSchema = z.array(FirewallIpEntrySchema, {
  message: t('zod.client.firewallIps'),
});

// --- AmneziaWG 3.x parameter validation (upstream wg-easy #2804) ---

const RANGE_REGEX = /^(\d+)(?:-(\d+))?$/;

function parseRange(value: string) {
  const match = RANGE_REGEX.exec(value);
  if (!match) return null;

  const lower = Number(match[1]);
  const upper = match[2] === undefined ? lower : Number(match[2]);

  if (!Number.isSafeInteger(lower) || !Number.isSafeInteger(upper)) return null;

  return { lower, upper };
}

/**
 * AmneziaWG accepts either a single number or an inclusive `lower-upper`
 * range for several parameters (`u32_range_from_string` /
 * `u16_range_from_string` in amneziawg-tools). Out-of-range values are
 * silently truncated by the parser, so they are rejected here instead.
 */
function rangeSchema(min: number, max: number) {
  return z
    .string()
    .pipe(safeStringRefine)
    .pipe(controlStringRefine)
    .transform((v) => v.replace(/\s+/g, ''))
    .refine(
      (v) => {
        const range = parseRange(v);
        if (!range) return false;

        return (
          range.lower >= min && range.upper <= max && range.lower <= range.upper
        );
      },
      { message: t('zod.generic.validNumberRange') }
    )
    .transform((v) => {
      const range = parseRange(v);
      if (!range) return v; // refine already rejected it

      return range.lower === range.upper
        ? `${range.lower}`
        : `${range.lower}-${range.upper}`;
    })
    .nullable();
}

/**
 * AWG 3.0+ uint16 range parameters: ContentPaddingAddition, RekeyAfterTime,
 * RekeyTimeout, RejectAfterTime, KeepaliveTimeout, MaxHandshakeAttempts.
 */
export const AwgRangeSchema = rangeSchema(0, 65535);

/** Length of a WireGuard-style key in bytes */
const KEY_LENGTH = 32;

/**
 * A 32 byte key in canonical base64 (AWG 3.0+ HeaderProtectionKey).
 * Strictly checked: control characters are rejected and the value must
 * round-trip through base64, so it can never inject config lines.
 */
export const KeySchema = z
  .string()
  .pipe(safeStringRefine)
  .pipe(controlStringRefine)
  .refine(
    (v) => {
      const key = Buffer.from(v, 'base64');

      return key.length === KEY_LENGTH && key.toString('base64') === v;
    },
    { message: t('zod.keyMalformed') }
  )
  .nullable();

export const FileSchema = z.object({
  file: z.string({ message: t('zod.file') }),
});

export const HookSchema = z
  .string({ message: t('zod.hook') })
  .pipe(safeStringRefine);

export const schemaForType =
  <T>() =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <S extends z.ZodType<T, any, any>>(arg: S) => {
    return arg;
  };

export function validateZod<T>(
  schema: ZodSchema<T>,
  event: H3Event<EventHandlerRequest>
) {
  return async (data: unknown) => {
    try {
      return await schema.parseAsync(data);
    } catch (error) {
      let message = 'Unexpected Error';
      if (error instanceof z.ZodError) {
        try {
          const t = await useTranslation(event);

          message = error.issues
            .map((v) => {
              let m = v.message;

              if (t) {
                let newMessage = null;
                if (v.message.startsWith('zod.')) {
                  switch (v.code) {
                    case 'too_small':
                      switch (v.origin) {
                        case 'string':
                          newMessage = t('zod.generic.stringMin', [
                            t(v.message),
                            v.minimum,
                          ]);
                          break;
                        case 'number':
                          newMessage = t('zod.generic.numberMin', [
                            t(v.message),
                            v.minimum,
                          ]);
                          break;
                      }
                      break;
                    case 'too_big':
                      switch (v.origin) {
                        case 'string':
                          newMessage = t('zod.generic.stringMax', [
                            t(v.message),
                            v.maximum,
                          ]);
                          break;
                        case 'number':
                          newMessage = t('zod.generic.numberMax', [
                            t(v.message),
                            v.maximum,
                          ]);
                          break;
                      }
                      break;
                    case 'invalid_type': {
                      if (v.input === null || v.input === undefined) {
                        newMessage = t('zod.generic.required', [
                          v.path.join('.'),
                        ]);
                      } else {
                        switch (v.expected) {
                          case 'string':
                            newMessage = t('zod.generic.validString', [
                              t(v.message),
                            ]);
                            break;
                          case 'boolean':
                            newMessage = t('zod.generic.validBoolean', [
                              t(v.message),
                            ]);
                            break;
                          case 'number':
                            newMessage = t('zod.generic.validNumber', [
                              t(v.message),
                            ]);
                            break;
                          case 'array':
                            newMessage = t('zod.generic.validArray', [
                              t(v.message),
                            ]);
                            break;
                        }
                      }
                      break;
                    }
                  }
                }
                if (newMessage) {
                  m = newMessage;
                } else {
                  m = t(v.message);
                }
              }

              return m;
            })
            .join('; ');
        } catch {
          message = error.issues
            .map((v) => {
              const path = v.path.join('.') || 'form';
              if (v.code === 'too_small') {
                return `${path}: ${v.message} (min ${v.minimum})`;
              }
              if (v.code === 'invalid_type') {
                return v.input === null || v.input === undefined
                  ? `${path}: ${v.message} (required)`
                  : `${path}: ${v.message} (expected ${v.expected})`;
              }
              return `${path}: ${v.message}`;
            })
            .join('; ');
        }
        console.warn(`Validation failed (${event.path}): ${message}`);
      } else if (error instanceof Error) {
        message = `${message}: ${error.message}`;
        console.error(`Validation failed (${event.path}): ${message}`);
      }
      const err = new Error(message);
      if (error instanceof Error) {
        err.cause = error;
      }
      throw err;
    }
  };
}

/**
 * exhaustive check
 */
export function assertUnreachable(_: never): never {
  throw new Error("Didn't expect to get here");
}

const adminUsername = z
  .string({ message: t('zod.user.username') })
  .min(2, t('zod.user.username'))
  .pipe(safeStringRefine);

const adminPassword = z
  .string({ message: t('zod.user.password') })
  .min(10, t('zod.user.password'))
  .pipe(safeStringRefine);

const adminName = z
  .string({ message: t('zod.user.name') })
  .min(1, t('zod.user.name'))
  .pipe(safeStringRefine);

const adminEmail = z
  .string({ message: t('zod.user.email') })
  .min(5, t('zod.user.email'))
  .email({ message: t('zod.user.emailInvalid') })
  .pipe(safeStringRefine)
  .nullable();

const adminRole = z.union([z.literal(roles.ADMIN), z.literal(roles.CLIENT)], {
  message: t('zod.user.role'),
});

export const UserAdminIdSchema = z.object({
  userId: z.coerce.number({ message: t('zod.user.id') }),
});

export const UserAdminCreateSchema = z.object({
  username: adminUsername,
  password: adminPassword,
  role: adminRole,
});

export const UserAdminUpdateSchema = z.object({
  name: adminName,
  email: adminEmail,
  role: adminRole,
  enabled: EnabledSchema,
  // optional: absent or empty string means "keep current password"
  password: adminPassword.optional().or(z.literal('')),
});
