/**
 * Inbound Telegram bot command helpers (pure, dependency-free, unit-tested).
 * Delivery + chat gating live in server/utils/telegramBot.ts; this module
 * only parses commands and formats replies.
 */

export type OnlineRowType = {
  name: string;
  online: boolean;
  /** ms since the last wireguard handshake, null = never seen */
  lastSeenAgoMs: number | null;
  endpoint?: string | null;
};

/**
 * "/online@MyBot arg" -> { name: "online" }. Leading "/" optional
 * (Telegram commands in some clients), args ignored. null for any other text.
 */
export function parseBotCommand(
  text: string,
  commands: readonly string[]
): { name: string } | null {
  const first = text.trim().split(/\s+/)[0]?.toLowerCase();
  if (!first) return null;
  const bare = first.startsWith('/') ? first.slice(1) : first;
  const name = bare.split('@')[0] ?? '';
  return commands.includes(name) ? { name } : null;
}

/** human "time ago": 42 s / 3 min / 2 h 05 min / 1 d 3 h */
export function timeAgo(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  if (h < 24) return `${h} h ${String(mm).padStart(2, '0')} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

/**
 * Reply body for /online: online first, then by name. The window note tells
 * the reader which "connected" rule was applied (same rule as the panel
 * presence notifications, not the 10-min display threshold).
 */
export function formatOnlineList(
  rows: OnlineRowType[],
  windowMs: number
): string {
  if (rows.length === 0) return 'No clients configured.';
  const sorted = [...rows].sort(
    (a, b) =>
      Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)
  );
  const online = rows.filter((r) => r.online).length;
  const windowMin = Math.max(1, Math.round(windowMs / 60_000));
  const lines = sorted.map((r) => {
    const mark = r.online ? '🟢' : '🔴';
    const seen =
      r.lastSeenAgoMs === null ? 'never' : `${timeAgo(r.lastSeenAgoMs)} ago`;
    const ep = r.online && r.endpoint ? ` · ${r.endpoint}` : '';
    return `${mark} ${r.name} — ${seen}${ep}`;
  });
  return [
    `awg-easy: ${online}/${rows.length} online (handshake < ${windowMin} min)`,
    ...lines,
  ].join('\n');
}
