// Notification pure layer (shared/utils/notify): channel gating, event
// filtering, message formatting, config validation, plus the 0006 column
// drift guard — same rules the notifier and the admin form rely on.
import { readFileSync } from 'node:fs';
import { reportUploadKey } from '../server/utils/reportKey.ts';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import {
  NOTIFY_DEFAULT_CONFIG,
  NOTIFY_EVENT_KEYS,
  buildWebhookPayload,
  formatNotifyText,
  isNotifyConfig,
  isSafeWebhookUrl,
  shouldNotify,
} from '#shared/utils/notify';

function config(overrides = {}) {
  return {
    ...NOTIFY_DEFAULT_CONFIG,
    telegramBotToken: '123:abc',
    telegramChatId: '-1001',
    ...overrides,
  };
}

test('shouldNotify gates on enabled flag and channels', () => {
  expect(shouldNotify(null, 'login_failed')).toBe(false);
  expect(shouldNotify(config({ enabled: false }), 'login_failed')).toBe(false);
  // enabled but no channel configured at all
  expect(
    shouldNotify(
      config({
        enabled: true,
        telegramBotToken: '',
        telegramChatId: '',
        webhookUrl: '',
      }),
      'login_failed'
    )
  ).toBe(false);
  // webhook-only is a valid channel
  expect(
    shouldNotify(
      config({
        enabled: true,
        telegramBotToken: '',
        telegramChatId: '',
        webhookUrl: 'https://x',
      }),
      'login_failed'
    )
  ).toBe(true);
});

test('shouldNotify matches exact actions and the * wildcard', () => {
  const cfg = config({ enabled: true, events: ['login_failed'] });
  expect(shouldNotify(cfg, 'login_failed')).toBe(true);
  expect(shouldNotify(cfg, 'client.created')).toBe(false);
  expect(shouldNotify(config({ enabled: true, events: ['*'] }), 'any.x')).toBe(
    true
  );
});

test('formatNotifyText includes fields and truncates to Telegram limits', () => {
  const text = formatNotifyText({
    action: 'login_failed',
    username: 'admin',
    target: 'admin',
    ip: '1.2.3.4',
    ts: '2026-12-02 07:00:00',
  });
  expect(text).toContain('login_failed');
  expect(text).toContain('admin');
  expect(text).toContain('1.2.3.4');
  const huge = formatNotifyText({
    action: 'a',
    username: 'u'.repeat(5000),
  });
  expect(huge.length).toBeLessThanOrEqual(3901);
});

test('buildWebhookPayload fills defaults', () => {
  expect(buildWebhookPayload({ action: 'x', username: 'u' })).toEqual({
    action: 'x',
    username: 'u',
    target: '',
    ip: '',
    ts: '',
    details: null,
  });
});

test('config validation accepts shapes and rejects junk', () => {
  expect(isNotifyConfig(config())).toBe(true);
  expect(isNotifyConfig(null)).toBe(false);
  expect(isNotifyConfig({ ...config(), events: 'nope' })).toBe(false);
  expect(isNotifyConfig({ ...config(), enabled: 'yes' })).toBe(false);
});

test('webhook URL must be plain http(s)', () => {
  expect(isSafeWebhookUrl('')).toBe(true);
  expect(isSafeWebhookUrl('https://example.com/hook')).toBe(true);
  expect(isSafeWebhookUrl('http://10.0.0.1:8080')).toBe(true);
  expect(isSafeWebhookUrl('file:///etc/passwd')).toBe(false);
  expect(isSafeWebhookUrl('data:text/plain,hi')).toBe(false);
  expect(isSafeWebhookUrl('not a url')).toBe(false);
});

test('client enable/disable events are notify-able and match endpoints', () => {
  expect(NOTIFY_EVENT_KEYS).toContain('client.enabled');
  expect(NOTIFY_EVENT_KEYS).toContain('client.disabled');
  expect(NOTIFY_EVENT_KEYS).toContain('client.connected');
  expect(NOTIFY_EVENT_KEYS).toContain('client.disconnected');
  const cfg = config({
    enabled: true,
    events: ['client.enabled', 'client.disabled'],
  });
  expect(shouldNotify(cfg, 'client.enabled')).toBe(true);
  expect(shouldNotify(cfg, 'client.disabled')).toBe(true);
  // drift guard: the audit action strings in the endpoints must stay equal
  // to the notify keys (logAudit -> maybeNotify matches them verbatim)
  const enable = readFileSync(
    resolve(
      import.meta.dirname,
      '../server/api/client/[clientId]/enable.post.ts'
    ),
    'utf8'
  );
  const disable = readFileSync(
    resolve(
      import.meta.dirname,
      '../server/api/client/[clientId]/disable.post.ts'
    ),
    'utf8'
  );
  expect(enable).toContain("'client.enabled'");
  expect(disable).toContain("'client.disabled'");
  // drift guard: presence edges in the WireGuard cron must use the same keys
  const wireguard = readFileSync(
    resolve(import.meta.dirname, '../server/utils/WireGuard.ts'),
    'utf8'
  );
  expect(wireguard).toContain("'client.connected'");
  expect(wireguard).toContain("'client.disconnected'");
  // presence window must be the named constant, never an inline 10-min expr
  expect(wireguard).toContain('PRESENCE_ONLINE_WINDOW_MS = 5 * 60_000');
  expect(wireguard).toMatch(/<\s*PRESENCE_ONLINE_WINDOW_MS;/);
  expect(wireguard).not.toContain('< 1000 * 60 * 10;');
});

// single ALTER drift guard (cf. the 0002/0004 lessons in AGENTS.md)
test('migration 0006 adds notify_config column as the only statement', () => {
  const sql = readFileSync(
    resolve(
      import.meta.dirname,
      '../server/database/migrations/0006_black_revanche.sql'
    ),
    'utf8'
  );
  expect(sql).toContain('notify_config');
  expect(sql.split('--> statement-breakpoint').length).toBe(1);
});

test('router report upload key is derived, stable, 16 hex chars', () => {
  const k = reportUploadKey('123456:AAA-bbb');
  expect(k).toMatch(/^[0-9a-f]{16}$/);
  expect(reportUploadKey('123456:AAA-bbb ')).toBe(k); // trimmed
  expect(reportUploadKey('999999:AAA-bbb')).not.toBe(k);
});
