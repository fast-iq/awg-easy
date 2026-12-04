import { sql, relations } from 'drizzle-orm';
import { int, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { oneTimeLink, user, wgInterface } from '../../schema';

/** null means use value from userConfig */

export const client = sqliteTable('clients_table', {
  id: int().primaryKey({ autoIncrement: true }),
  userId: int('user_id')
    .notNull()
    .references(() => user.id, {
      onDelete: 'restrict',
      onUpdate: 'cascade',
    }),
  interfaceId: text('interface_id')
    .notNull()
    .references(() => wgInterface.name, {
      onDelete: 'cascade',
      onUpdate: 'cascade',
    }),
  name: text().notNull(),
  ipv4Address: text('ipv4_address').notNull().unique(),
  ipv6Address: text('ipv6_address').notNull().unique(),
  preUp: text('pre_up').default('').notNull(),
  postUp: text('post_up').default('').notNull(),
  preDown: text('pre_down').default('').notNull(),
  postDown: text('post_down').default('').notNull(),
  privateKey: text('private_key').notNull(),
  publicKey: text('public_key').notNull(),
  preSharedKey: text('pre_shared_key').notNull(),
  expiresAt: text('expires_at'),
  allowedIps: text('allowed_ips', { mode: 'json' }).$type<string[]>(),
  serverAllowedIps: text('server_allowed_ips', { mode: 'json' })
    .$type<string[]>()
    .notNull(),
  // Server-enforced firewall allow-list (null/empty = fall back to allowedIps)
  firewallIps: text('firewall_ips', { mode: 'json' }).$type<string[] | null>(),
  // AmneziaWG 3.x per-client parameters (upstream wg-easy #2804).
  // HeaderProtectionKey and RandomTrailers must match the server and are
  // therefore only configurable on the interface.
  contentPaddingAddition: text('content_padding_addition'),
  rekeyAfterTime: text('rekey_after_time'),
  rekeyTimeout: text('rekey_timeout'),
  rejectAfterTime: text('reject_after_time'),
  keepaliveTimeout: text('keepalive_timeout'),
  maxHandshakeAttempts: text('max_handshake_attempts'),
  disableCookies: int('disable_cookies', { mode: 'boolean' }),
  // per-client junk train overrides (null = inherit the interface value);
  // Jc/Jmin/Jmax are sender-side, so clients may differ from the server
  jc: int(),
  jmin: int(),
  jmax: int(),
  persistentKeepalive: int('persistent_keepalive').notNull(),
  mtu: int().notNull(),
  dns: text({ mode: 'json' }).$type<string[]>(),
  serverEndpoint: text('server_endpoint'),
  enabled: int({ mode: 'boolean' }).notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(CURRENT_TIMESTAMP)`)
    .$onUpdate(() => sql`(CURRENT_TIMESTAMP)`),
});

export const clientsRelations = relations(client, ({ one }) => ({
  oneTimeLink: one(oneTimeLink, {
    fields: [client.id],
    references: [oneTimeLink.id],
  }),
  user: one(user, {
    fields: [client.userId],
    references: [user.id],
  }),
  interface: one(wgInterface, {
    fields: [client.interfaceId],
    references: [wgInterface.name],
  }),
}));
