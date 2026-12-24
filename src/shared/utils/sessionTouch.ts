/**
 * Pure decision layer for the "remember me" sliding window.
 *
 * h3 only re-seals and re-sets the session cookie inside updateSession(),
 * which the panel calls once at login. For remembered sessions the server
 * therefore has to "touch" the session (bump createdAt + re-seal) while the
 * user is active — see server/utils/session.ts touchWGSession().
 *
 * Lives in shared/ so it is unit-testable without h3 (same pattern as
 * shared/utils/botCommands.ts).
 */

export const SESSION_TOUCH_THRESHOLD_MS = 60_000;

export type TouchableSessionLike = {
  id?: string;
  createdAt?: number;
  data?: { remember?: boolean };
};

/**
 * Should the session be re-sealed right now?
 *
 * True only for resolved ("id" set), remembered sessions whose last seal is
 * older than the threshold. The threshold throttles the re-seal: the panel
 * polls /api/client every second, re-sealing on every request would mean one
 * AES-GCM seal + Set-Cookie per second per client.
 */
export function shouldTouchRememberSession(
  session: TouchableSessionLike | undefined,
  now: number,
  thresholdMs: number = SESSION_TOUCH_THRESHOLD_MS
): boolean {
  if (!session || !session.id || !session.data?.remember) {
    return false;
  }
  return now - (session.createdAt ?? 0) > thresholdMs;
}
