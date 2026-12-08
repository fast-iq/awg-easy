import {
  buildWebhookPayload,
  formatNotifyText,
  shouldNotify,
  type NotifyConfigType,
} from '#shared/utils/notify';

/**
 * Outbound audit-event notifications (Telegram bot + generic webhook).
 *
 * Fire-and-forget like audit itself: a delivery failure must never break or
 * leak into the operation that triggered it. Config lives in
 * general_table.notify_config; the decision/format logic is pure and lives in
 * shared/utils/notify (unit-tested).
 */

/** re-read the stored config at most this often (admin edits are rare) */
const CONFIG_TTL_MS = 30_000;

/** per-action push cooldown — a brute-force wall must not flood Telegram */
const THROTTLE_MS = 5 * 60_000;

/**
 * Events that are distinct per target client: five clients flipped (or five
 * clients coming online) must produce five pushes. Login-style events keep a
 * single global cooldown (their target is attacker-controlled → flood risk).
 */
const PER_TARGET_ACTIONS = new Set([
  'client.enabled',
  'client.disabled',
  'client.connected',
  'client.disconnected',
]);

let cachedConfig: NotifyConfigType | null = null;
let cachedConfigAt = 0;
const lastPushAt = new Map<string, number>();

async function loadConfig(): Promise<NotifyConfigType | null> {
  const now = Date.now();
  if (now - cachedConfigAt < CONFIG_TTL_MS) return cachedConfig;
  cachedConfigAt = now;
  try {
    cachedConfig = await Database.general.getNotifyConfig();
  } catch (err) {
    console.warn('Notification config load failed:', err);
  }
  return cachedConfig;
}

/** forget the cached config so a just-saved form applies immediately */
export function invalidateNotifyConfigCache() {
  cachedConfigAt = 0;
}

async function sendTelegram(config: NotifyConfigType, text: string) {
  const res = await fetch(
    `https://api.telegram.org/bot${config.telegramBotToken.trim()}/sendMessage`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.telegramChatId.trim(),
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!res.ok) {
    // Telegram explains the problem in the JSON body ("Bad Request: chat
    // not found", "Forbidden: bot is not a member...", ...) — surface it in
    // the test result. never include the token in the log line.
    let reason = '';
    try {
      const body: unknown = await res.json();
      const description =
        typeof body === 'object' &&
        body !== null &&
        'description' in body &&
        typeof body.description === 'string'
          ? body.description
          : '';
      if (description) reason = `: ${description.slice(0, 200)}`;
    } catch {
      // non-JSON error body — status alone is all we have
    }
    throw new Error(`Telegram sendMessage responded ${res.status}${reason}`);
  }
}

async function sendWebhook(config: NotifyConfigType, payload: unknown) {
  const res = await fetch(config.webhookUrl.trim(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Notification webhook responded ${res.status}`);
  }
}

/** deliver one entry to every configured channel (bypasses throttle) */
async function deliver(
  config: NotifyConfigType,
  entry: Parameters<typeof formatNotifyText>[0] & {
    details?: Record<string, unknown> | null;
  }
) {
  const hasTelegram =
    config.telegramBotToken.trim() !== '' &&
    config.telegramChatId.trim() !== '';
  const hasWebhook = config.webhookUrl.trim() !== '';
  const tasks: Promise<void>[] = [];
  if (hasTelegram) {
    tasks.push(
      sendTelegram(config, formatNotifyText(entry)).catch((err: unknown) => {
        console.warn('Telegram notification failed:', err);
      })
    );
  }
  if (hasWebhook) {
    tasks.push(
      sendWebhook(config, buildWebhookPayload(entry)).catch((err: unknown) => {
        console.warn('Webhook notification failed:', err);
      })
    );
  }
  await Promise.all(tasks);
}

/**
 * Hook called from logAudit (fire-and-forget). Honors the enabled flag,
 * channel presence and a per-action cooldown.
 */
export async function maybeNotify(entry: {
  action: string;
  username: string;
  target?: string;
  ip?: string;
  ts?: string;
  details?: Record<string, unknown> | null;
}) {
  const config = await loadConfig();
  if (!shouldNotify(config, entry.action)) return;
  const now = Date.now();
  // login-style events are throttled per action (brute-force wall), while
  // client toggles are distinct events per client — the admin flipping five
  // clients must get five notifications, not one
  const throttleKey = PER_TARGET_ACTIONS.has(entry.action)
    ? `${entry.action}|${entry.target ?? ''}`
    : entry.action;
  const last = lastPushAt.get(throttleKey) ?? 0;
  if (now - last < THROTTLE_MS) return;
  lastPushAt.set(throttleKey, now);
  await deliver(config as NotifyConfigType, entry);
}

/**
 * Explain WITHOUT side effects whether an action would currently be pushed.
 * Used by presence diagnostics: an edge that the config swallows must become
 * visible (disabled flag / missing event chip / throttle), not silent.
 */
export async function notifyGate(
  action: string,
  target = ''
): Promise<{ deliver: boolean; reason: string }> {
  const config = await loadConfig();
  if (!config) return { deliver: false, reason: 'not_configured' };
  if (!config.enabled) return { deliver: false, reason: 'disabled' };
  const hasTelegram =
    config.telegramBotToken.trim() !== '' &&
    config.telegramChatId.trim() !== '';
  const hasWebhook = config.webhookUrl.trim() !== '';
  if (!hasTelegram && !hasWebhook)
    return { deliver: false, reason: 'no_channel' };
  if (!(config.events.includes('*') || config.events.includes(action)))
    return { deliver: false, reason: 'event_not_selected' };
  const throttleKey = PER_TARGET_ACTIONS.has(action)
    ? `${action}|${target}`
    : action;
  const last = lastPushAt.get(throttleKey) ?? 0;
  if (Date.now() - last < THROTTLE_MS)
    return { deliver: false, reason: 'throttled' };
  return { deliver: true, reason: 'ok' };
}

/**
 * Admin "send test" path: uses the saved config, ignores enabled flag and
 * throttle so the admin can verify credentials before turning notifications on.
 */
export async function sendTestNotification(config: NotifyConfigType | null) {
  if (!config) {
    return { ok: false, error: 'not_configured' };
  }
  const hasTelegram =
    config.telegramBotToken.trim() !== '' &&
    config.telegramChatId.trim() !== '';
  const hasWebhook = config.webhookUrl.trim() !== '';
  if (!hasTelegram && !hasWebhook) {
    return { ok: false, error: 'no_channel' };
  }
  const failures: string[] = [];
  if (hasTelegram) {
    try {
      await sendTelegram(
        config,
        '[awg-easy] test notification — Telegram channel OK'
      );
    } catch (err) {
      failures.push(
        `telegram: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  if (hasWebhook) {
    try {
      await sendWebhook(config, {
        action: 'test',
        username: 'system',
        target: '',
        ip: '',
        ts: new Date().toISOString(),
        details: null,
      });
    } catch (err) {
      failures.push(
        `webhook: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return failures.length === 0
    ? { ok: true }
    : { ok: false, error: failures.join('; ') };
}
