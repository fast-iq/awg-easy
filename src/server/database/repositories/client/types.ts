import type { InferSelectModel } from 'drizzle-orm';
import z from 'zod';
import { isIP } from 'node:net';

import type { client } from './schema';

export type ClientType = InferSelectModel<typeof client>;

export type ClientNextIpType = Pick<ClientType, 'ipv4Address' | 'ipv6Address'>;

export type CreateClientType = Omit<
  ClientType,
  'createdAt' | 'updatedAt' | 'id'
>;

export type UpdateClientType = Omit<
  CreateClientType,
  'privateKey' | 'publicKey' | 'preSharedKey' | 'userId' | 'interfaceId'
>;

const name = z
  .string({ message: t('zod.client.name') })
  .min(1, t('zod.client.name'))
  .pipe(safeStringRefine)
  .pipe(controlStringRefine);

const expiresAt = z
  .string({ message: t('zod.client.expiresAt') })
  .min(1, t('zod.client.expiresAt'))
  .refine((v) => !Number.isNaN(new Date(v).getTime()), {
    message: t('zod.client.expiresAt'),
  })
  .pipe(safeStringRefine)
  .nullable();

const address4 = z
  .string({ message: t('zod.client.address4') })
  .min(1, { message: t('zod.client.address4') })
  .pipe(safeStringRefine)
  .pipe(controlStringRefine)
  .refine((v) => isIP(v) === 4, { message: t('zod.client.address4') });

const address6 = z
  .string({ message: t('zod.client.address6') })
  .min(1, { message: t('zod.client.address6') })
  .pipe(safeStringRefine)
  .pipe(controlStringRefine)
  .refine((v) => isIP(v) === 6, { message: t('zod.client.address6') });

const filter = z.string().pipe(safeStringRefine).optional();

const serverAllowedIps = z
  .array(AddressSchema, {
    message: t('zod.client.serverAllowedIps'),
  })
  .refine((ips) => ips.every((ip) => isValidRouteTarget(ip)), {
    message: t('zod.interface.cidrValid'),
  });

export const ClientCreateSchema = z.object({
  name: name,
  expiresAt: expiresAt,
});

export type ClientCreateType = z.infer<typeof ClientCreateSchema>;

const sort = z.enum(['asc', 'desc']).optional();

export const ClientQuerySchema = z.object({
  filter: filter,
  sort,
});

export type ClientQueryType = z.infer<typeof ClientQuerySchema>;

export const ClientUpdateSchema = schemaForType<UpdateClientType>()(
  z.object({
    name: name,
    enabled: EnabledSchema,
    expiresAt: expiresAt,
    ipv4Address: address4,
    ipv6Address: address6,
    preUp: HookSchema,
    postUp: HookSchema,
    preDown: HookSchema,
    postDown: HookSchema,
    allowedIps: AllowedIpsSchema.nullable(),
    serverAllowedIps: serverAllowedIps,
    firewallIps: FirewallIpsSchema.nullable(),
    // AmneziaWG 3.x per-client parameters (upstream #2804)
    contentPaddingAddition: AwgRangeSchema,
    rekeyAfterTime: AwgRangeSchema,
    rekeyTimeout: AwgRangeSchema,
    rejectAfterTime: AwgRangeSchema,
    keepaliveTimeout: AwgRangeSchema,
    maxHandshakeAttempts: AwgRangeSchema,
    disableCookies: z.boolean().nullable(),
    jc: z
      .number()
      .int()
      .min(1, { message: 'Jc must be between 1 and 128' })
      .max(128, { message: 'Jc must be between 1 and 128' })
      .nullable(),
    jmin: z
      .number()
      .int()
      .min(0, { message: 'Jmin must be between 0 and 1279' })
      .max(1279, { message: 'Jmin must be between 0 and 1279' })
      .nullable(),
    jmax: z
      .number()
      .int()
      .min(1, { message: 'Jmax must be between 1 and 1280' })
      .max(1280, { message: 'Jmax must be between 1 and 1280' })
      .nullable(),
    mtu: MtuSchema,
    persistentKeepalive: PersistentKeepaliveSchema,
    serverEndpoint: AddressSchema.nullable(),
    dns: DnsSchema.nullable(),
  })
);

// TODO: investigate if coerce is bad
const clientId = z.coerce.number({ message: t('zod.client.id') });

export const ClientGetSchema = z.object({
  clientId: clientId,
});

export type ClientCreateFromExistingType = Pick<
  ClientType,
  | 'name'
  | 'ipv4Address'
  | 'ipv6Address'
  | 'privateKey'
  | 'preSharedKey'
  | 'publicKey'
  | 'enabled'
>;
