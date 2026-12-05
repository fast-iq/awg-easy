/**
 * Report upload key (awg-router forensic reports → Telegram).
 *
 * The router (awg-watchdog / awg-notify-file) POSTs raw tar.gz bytes to
 * POST /notify/report?key=<key>. The key is derived from the bot token, so
 * no extra secret is stored anywhere: knowing the bot token proves the panel
 * operator. It is surfaced in Admin -> General for copying into the router
 * config.
 */
import { createHash } from 'node:crypto';

export function reportUploadKey(botToken: string): string {
  return createHash('sha256')
    .update(`${botToken.trim()}:awg-report`)
    .digest('hex')
    .slice(0, 16);
}
