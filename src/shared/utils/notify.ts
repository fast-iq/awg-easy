/**
 * Outbound notification settings + pure decision/formatting helpers.
 * Shared: server (notifier) and UI (admin form). Delivery itself lives in
 * server/utils/notifier.ts. Keep this module dependency-free so it is
 * unit-testable.
 */

export type NotifyConfigType = {
  enabled: boolean;
  /** Telegram bot token "123456:ABC-..." (optional channel) */
  telegramBotToken: string;
  /** chat id: number or "@channelname" */
  telegramChatId: string;
  /** generic webhook: JSON POST (optional channel) */
  webhookUrl: string;
  /** audit actions to push; '*' = everything */
  events: string[];
};

export const NOTIFY_DEFAULT_CONFIG: NotifyConfigType = {
  enabled: false,
  telegramBotToken: '',
  telegramChatId: '',
  webhookUrl: '',
  events: ['login_failed', 'monitor.block_status_changed'],
};

/**
 * Actions worth pushing out of band. Kept a subset of AUDIT_ACTIONS —
 * routine CRUD noise stays in the audit page only.
 */
export const NOTIFY_EVENT_KEYS = [
  'login_failed',
  'login',
  'client.connected',
  'client.disconnected',
  'client.created',
  'client.deleted',
  'client.enabled',
  'client.disabled',
  'user.created',
  'user.deleted',
  'user.password_changed',
  'admin.interface_restarted',
  'admin.migration_imported',
  'monitor.block_status_changed',
] as const;

/** true when the action should leave the box (config-gated, never throws) */
export function shouldNotify(
  config: NotifyConfigType | null,
  action: string
): boolean {
  if (!config || !config.enabled) return false;
  const hasTelegram =
    config.telegramBotToken.trim() !== '' &&
    config.telegramChatId.trim() !== '';
  const hasWebhook = config.webhookUrl.trim() !== '';
  if (!hasTelegram && !hasWebhook) return false;
  return config.events.includes('*') || config.events.includes(action);
}

/** plain-text message for Telegram/webhook; safe for any entry shape */
export function formatNotifyText(entry: {
  action: string;
  username: string;
  target?: string;
  ip?: string;
  ts?: string;
}): string {
  const lines = [`[awg-easy] ${entry.action}`];
  if (entry.username) lines.push(`user: ${entry.username}`);
  if (entry.target) lines.push(`target: ${entry.target}`);
  if (entry.ip) lines.push(`ip: ${entry.ip}`);
  if (entry.ts) lines.push(`time: ${entry.ts}`);
  const text = lines.join('\n');
  // Telegram hard limit is 4096; keep headroom
  return text.length > 3900 ? `${text.slice(0, 3900)}…` : text;
}

/** webhook JSON body */
export function buildWebhookPayload(entry: {
  action: string;
  username: string;
  target?: string;
  ip?: string;
  ts?: string;
  details?: Record<string, unknown> | null;
}) {
  return {
    action: entry.action,
    username: entry.username,
    target: entry.target ?? '',
    ip: entry.ip ?? '',
    ts: entry.ts ?? '',
    details: entry.details ?? null,
  };
}

/** strict-ish config check for the API layer (kept dependency-free) */
export function isNotifyConfig(value: unknown): value is NotifyConfigType {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.enabled === 'boolean' &&
    typeof v.telegramBotToken === 'string' &&
    typeof v.telegramChatId === 'string' &&
    typeof v.webhookUrl === 'string' &&
    Array.isArray(v.events) &&
    v.events.every((e) => typeof e === 'string')
  );
}

/** webhook must be a plain http(s) URL (no file:, data:, javascript:) */
export function isSafeWebhookUrl(url: string): boolean {
  if (url.trim() === '') return true; // empty = channel disabled
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
