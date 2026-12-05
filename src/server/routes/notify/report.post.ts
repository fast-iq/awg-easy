import { timingSafeEqual } from 'node:crypto';
import { reportUploadKey } from '../../utils/reportKey';

/**
 * POST /notify/report?key=<reportKey>  — raw tar.gz forensic report from
 * awg-watchdog routers, forwarded to Telegram as a document.
 *
 * Public path (like /cnf) gated by the derived key; max 10 MB. The archive
 * is already secret-redacted on the router (awg-report strips keys/tokens).
 */
const MAX_BYTES = 10 * 1024 * 1024;

export default defineEventHandler(async (event) => {
  const config = await Database.general.getNotifyConfig();
  const token = config?.telegramBotToken.trim() ?? '';
  const chatId = config?.telegramChatId.trim() ?? '';
  if (token === '' || chatId === '') {
    throw createError({
      statusCode: 503,
      message: 'Telegram notifications are not configured',
    });
  }

  const expected = reportUploadKey(token);
  const given = String(getQuery(event).key ?? '');
  if (
    given.length !== expected.length ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(given))
  ) {
    throw createError({ statusCode: 401, message: 'invalid report key' });
  }

  const body = await readRawBody(event, false);
  if (!body || body.length === 0) {
    throw createError({ statusCode: 400, message: 'empty body' });
  }
  if (body.length > MAX_BYTES) {
    throw createError({ statusCode: 413, message: 'report too large' });
  }

  const form = new FormData();
  form.append('chat_id', chatId);
  form.append(
    'caption',
    `awg-router forensic report (${new Date().toISOString()}, ${(body.length / 1024).toFixed(0)} KiB)`
  );
  form.append(
    'document',
    new Blob([new Uint8Array(body)], { type: 'application/gzip' }),
    `awg-report-${Date.now()}.tgz`
  );

  const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    let reason = '';
    try {
      const data = (await res.json()) as { description?: string };
      if (data.description) reason = `: ${data.description.slice(0, 200)}`;
    } catch {
      /* status only */
    }
    console.warn(`report upload: telegram sendDocument failed (${res.status})`);
    throw createError({
      statusCode: 502,
      message: `telegram rejected the document${reason}`,
    });
  }
  return { ok: true, bytes: body.length };
});
