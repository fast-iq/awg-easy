import type { InferSelectModel } from 'drizzle-orm';
import z from 'zod';
import isCidr from 'is-cidr';
import type { wgInterface } from './schema';

export type InterfaceType = InferSelectModel<typeof wgInterface>;

export type InterfaceCreateType = Omit<
  InterfaceType,
  'createdAt' | 'updatedAt'
>;

export type InterfaceUpdateType = Omit<
  InterfaceCreateType,
  'name' | 'createdAt' | 'updatedAt' | 'privateKey' | 'publicKey'
>;

const device = z
  .string({ message: t('zod.interface.device') })
  .min(1, t('zod.interface.device'))
  // kernel WireGuard interface name limit
  .regex(/^[A-Za-z0-9_.-]{1,15}$/, t('zod.interface.device'))
  .pipe(safeStringRefine);

const cidr4 = z
  .string({ message: t('zod.interface.cidr') })
  .min(1, { message: t('zod.interface.cidr') })
  .refine((value) => isCidr.v4(value), {
    message: t('zod.interface.cidrValid'),
  })
  .pipe(safeStringRefine);

const cidr6 = z
  .string({ message: t('zod.interface.cidr') })
  .min(1, { message: t('zod.interface.cidr') })
  .refine((value) => isCidr.v6(value), {
    message: t('zod.interface.cidrValid'),
  })
  .pipe(safeStringRefine);

/* eslint-disable @typescript-eslint/no-unused-vars */
// Constants from amneziawg-go validation
const MAX_SEGMENT_SIZE = 65535; // Default (1 << 16) - 1
const MESSAGE_INITIATION_SIZE = 148;
const MESSAGE_RESPONSE_SIZE = 92;

// Amnezia documentation constraints (assuming MTU = 1280)
const MTU = 1280;
const S1_MAX_MTU = MTU - MESSAGE_INITIATION_SIZE; // 1132
const S2_MAX_MTU = MTU - MESSAGE_RESPONSE_SIZE; // 1188

export const InterfaceUpdateSchema = schemaForType<InterfaceUpdateType>()(
  z
    .object({
      ipv4Cidr: cidr4,
      ipv6Cidr: cidr6,
      mtu: MtuSchema,
      port: PortSchema,
      device: device,
      enabled: EnabledSchema,
      firewallEnabled: EnabledSchema,
      // AmneziaWG obfuscation parameters
      // Constraints based on Amnezia documentation:
      // Jc: 1 ≤ Jc ≤ 128 (recommended 4-12)
      // Jmin: Jmax > Jmin < 1280 (recommended 8)
      // Jmax: Jmin < Jmax ≤ 1280 (recommended 80)
      // S1: S1 ≤ 1132, S1 + 56 ≠ S2 (recommended 15-150)
      // S2: S2 ≤ 1188 (recommended 15-150)
      // H1-H4: > 4 and unique (recommended 5 to 2147483647)
      jc: z
        .number()
        .int()
        .min(1, { message: 'Jc must be between 1 and 128' })
        .max(128, { message: 'Jc must be between 1 and 128' }),
      jmin: z
        .number()
        .int()
        .min(0, { message: 'Jmin must be between 0 and 1279' })
        .max(MTU - 1, { message: `Jmin must be between 0 and ${MTU - 1}` }),
      jmax: z
        .number()
        .int()
        .min(1, { message: `Jmax must be between 1 and ${MTU}` })
        .max(MTU, { message: `Jmax must be between 1 and ${MTU}` }),
      s1: z
        .number()
        .int()
        .min(0, { message: `S1 must be between 0 and ${S1_MAX_MTU}` })
        .max(S1_MAX_MTU, {
          message: `S1 must be between 0 and ${S1_MAX_MTU}`,
        }),
      s2: z
        .number()
        .int()
        .min(0, { message: `S2 must be between 0 and ${S2_MAX_MTU}` })
        .max(S2_MAX_MTU, {
          message: `S2 must be between 0 and ${S2_MAX_MTU}`,
        }),
      // Magic headers must be > 4 to enable obfuscation.
      // Upper bound is 2^31-1 even though the wire format is uint32:
      // the Windows client validates H1-H4 as int32 (upstream issue), so
      // values above 2147483647 break config import there.
      h1: z
        .number()
        .int()
        .min(5, { message: 'H1 must be > 4 to enable obfuscation' })
        .max(2147483647, { message: 'H1 must be <= 2147483647' }),
      h2: z
        .number()
        .int()
        .min(5, { message: 'H2 must be > 4 to enable obfuscation' })
        .max(2147483647, { message: 'H2 must be <= 2147483647' }),
      h3: z
        .number()
        .int()
        .min(5, { message: 'H3 must be > 4 to enable obfuscation' })
        .max(2147483647, { message: 'H3 must be <= 2147483647' }),
      h4: z
        .number()
        .int()
        .min(5, { message: 'H4 must be > 4 to enable obfuscation' })
        .max(2147483647, { message: 'H4 must be <= 2147483647' }),
      // AmneziaWG 1.5 parameters
      s3: z
        .number()
        .int()
        .min(0, { message: `S3 must be between 0 and ${S1_MAX_MTU}` })
        .max(S1_MAX_MTU, {
          message: `S3 must be between 0 and ${S1_MAX_MTU}`,
        }),
      s4: z
        .number()
        .int()
        .min(0, { message: `S4 must be between 0 and ${S2_MAX_MTU}` })
        .max(S2_MAX_MTU, {
          message: `S4 must be between 0 and ${S2_MAX_MTU}`,
        }),
      // I1-I5: Special junk packets (hex format like <b 0x...>)
      i1: z
        .string()
        .max(10000, { message: 'I1 packet too large (max 10000 chars)' }),
      i2: z
        .string()
        .max(10000, { message: 'I2 packet too large (max 10000 chars)' }),
      i3: z
        .string()
        .max(10000, { message: 'I3 packet too large (max 10000 chars)' }),
      i4: z
        .string()
        .max(10000, { message: 'I4 packet too large (max 10000 chars)' }),
      i5: z
        .string()
        .max(10000, { message: 'I5 packet too large (max 10000 chars)' }),
      // J1-J3: Junk packet scheduling
      j1: z.string().max(1000, { message: 'J1 too large (max 1000 chars)' }),
      j2: z.string().max(1000, { message: 'J2 too large (max 1000 chars)' }),
      j3: z.string().max(1000, { message: 'J3 too large (max 1000 chars)' }),
      // Itime: Interval time (0-2147483647)
      itime: z
        .number()
        .int()
        .min(0, { message: 'Itime must be >= 0' })
        .max(2147483647, { message: 'Itime must be <= 2147483647' }),
      // AmneziaWG 3.x (upstream #2804)
      headerProtectionKey: KeySchema,
      contentPaddingAddition: AwgRangeSchema,
      rekeyAfterTime: AwgRangeSchema,
      rekeyTimeout: AwgRangeSchema,
      rejectAfterTime: AwgRangeSchema,
      keepaliveTimeout: AwgRangeSchema,
      maxHandshakeAttempts: AwgRangeSchema,
      randomTrailers: z.boolean().nullable(),
      disableCookies: z.boolean().nullable(),
      paramsChangedAt: z.number().nullable(),
    })
    .refine((data) => data.jmax > data.jmin, {
      message: 'Jmax must be > Jmin',
      path: ['jmax'],
    })
    .refine((data) => data.s1 + 56 !== data.s2, {
      message: 'S1 + 56 must not equal S2',
      path: ['s2'],
    })
    .refine((data) => data.s2 !== data.s4 + 4, {
      // amneziawg-linux-kernel-module drops transport packets that end up
      // exactly handshake-sized when RandomTrailers is off — with S2 = S4 + 4
      // the whole session dies on Linux clients (upstream issue).
      message: 'S2 must not equal S4 + 4',
      path: ['s2'],
    })
    .refine(
      (data) => {
        // All magic headers must be distinct
        const headers = [data.h1, data.h2, data.h3, data.h4];
        const uniqueHeaders = new Set(headers);
        return uniqueHeaders.size === 4;
      },
      {
        message: 'All magic headers (H1-H4) must be distinct values',
        path: ['h1'],
      }
    )
    .superRefine((data, ctx) => {
      // Header protection uses the first 12 bytes of every junk prefix as
      // the cipher nonce, so all four junk sizes must be at least that big.
      if (data.headerProtectionKey === null) return;

      for (const junk of ['s1', 's2', 's3', 's4'] as const) {
        const size = data[junk];

        if (size < 12) {
          ctx.addIssue({
            code: 'custom',
            path: [junk],
            message: t('zod.interface.headerProtectionJunkSize'),
          });
        }
      }
    })
);

export type InterfaceCidrUpdateType = {
  ipv4Cidr: string;
  ipv6Cidr: string;
};

export const InterfaceCidrUpdateSchema =
  schemaForType<InterfaceCidrUpdateType>()(
    z.object({
      ipv4Cidr: cidr4,
      ipv6Cidr: cidr6,
    })
  );
