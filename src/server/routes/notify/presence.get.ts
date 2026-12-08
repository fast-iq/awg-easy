import { timingSafeEqual } from 'node:crypto';
import { reportUploadKey } from '../../utils/reportKey';
import {
  PRESENCE_ONLINE_WINDOW_MS,
  presenceCounters,
} from '../../utils/WireGuard';
import { notifyGate } from '../../utils/notifier';

/**
 * GET /notify/presence?key=<reportKey> — read-only presence diagnostics for
 * remote debugging (same derived key as the report upload endpoint; no
 * secrets are ever returned — the events list and booleans only).
 */
export default defineEventHandler(async (event) => {
  const config = await Database.general.getNotifyConfig();
  const token = config?.telegramBotToken.trim() ?? '';
  if (token === '') {
    throw createError({ statusCode: 503, message: 'telegram not configured' });
  }
  const expected = reportUploadKey(token);
  const given = String(getQuery(event).key ?? '');
  if (
    given.length !== expected.length ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(given))
  ) {
    throw createError({ statusCode: 401, message: 'invalid key' });
  }

  let dump: Awaited<ReturnType<typeof wg.dump>> | null = [];
  let dumpError: string | null = null;
  try {
    const iface = await Database.interfaces.get();
    dump = await wg.dump(iface.name);
  } catch (err) {
    dump = null;
    dumpError = err instanceof Error ? err.message : String(err);
  }
  const byKey = new Map((dump ?? []).map((e) => [e.publicKey, e]));
  const clients = await Database.clients.getAll();
  const now = Date.now();
  const presence = clients.map((c) => {
    const e = byKey.get(c.publicKey);
    const ago =
      e?.latestHandshakeAt != null ? now - e.latestHandshakeAt.getTime() : null;
    return {
      name: c.name,
      enabled: c.enabled,
      lastHandshakeAgoS: ago === null ? null : Math.round(ago / 1000),
      online: ago !== null && ago < PRESENCE_ONLINE_WINDOW_MS,
    };
  });

  const [connectedGate, disconnectedGate] = await Promise.all([
    notifyGate('client.connected'),
    notifyGate('client.disconnected'),
  ]);

  return {
    uptimeS: Math.round(process.uptime()),
    presenceWindowS: PRESENCE_ONLINE_WINDOW_MS / 1000,
    notify: {
      enabled: config?.enabled ?? false,
      telegram: token !== '' && (config?.telegramChatId.trim() ?? '') !== '',
      webhook: (config?.webhookUrl.trim() ?? '') !== '',
      events: config?.events ?? [],
    },
    gates: { connected: connectedGate, disconnected: disconnectedGate },
    cron: {
      ...presenceCounters,
      lastTickAgoS: presenceCounters.lastTickAt
        ? Math.round((now - presenceCounters.lastTickAt) / 1000)
        : null,
    },
    dumpError,
    presence,
  };
});
