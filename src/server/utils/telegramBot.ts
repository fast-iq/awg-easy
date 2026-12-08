import {
  formatOnlineList,
  parseBotCommand,
  type OnlineRowType,
} from '#shared/utils/botCommands';
import { PRESENCE_ONLINE_WINDOW_MS } from './WireGuard';

/**
 * Inbound Telegram bot commands (long-polling getUpdates).
 *
 * Security model: the bot answers ONLY the chat configured as the notification
 * target (Admin -> General). Nothing else can query the panel; unknown chats
 * are silently ignored. Commands never expose secrets — /online lists client
 * names, presence and the endpoint the peer already announced to the server.
 *
 * The loop is deliberately dumb: no frameworks, survives every error by
 * sleeping and retrying, stops cleanly on server shutdown.
 */

const BOT_COMMANDS = ['online', 'help'] as const;

/** pause after config is missing / after a failed poll cycle */
const ERROR_PAUSE_MS = 30_000;

/** getUpdates long-poll window */
const POLL_TIMEOUT_S = 20;

let running = false;
let stopRequested = false;

export function startTelegramBotCommands() {
  if (running) return;
  running = true;
  stopRequested = false;
  void botLoop().finally(() => {
    running = false;
  });
}

export function stopTelegramBotCommands() {
  stopRequested = true;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api(token: string, method: string, body: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as {
    ok: boolean;
    description?: string;
    result?: unknown;
  };
}

async function botLoop() {
  let offset = 0;
  let webhookCleared = false;
  while (!stopRequested) {
    try {
      const cfg = await Database.general.getNotifyConfig();
      const token = cfg?.telegramBotToken?.trim() ?? '';
      const chat = cfg?.telegramChatId?.trim() ?? '';
      if (!token || !chat) {
        await sleep(ERROR_PAUSE_MS);
        continue;
      }
      const poll = await api(token, 'getUpdates', {
        offset,
        timeout: POLL_TIMEOUT_S,
        allowed_updates: ['message'],
      });
      if (!poll.ok && !webhookCleared) {
        // a previously configured webhook makes getUpdates return 409 —
        // commands need the polling channel, so clear it once and re-poll
        if (/conflict|webhook/i.test(poll.description ?? '')) {
          await api(token, 'deleteWebhook', { drop_pending_updates: false });
          webhookCleared = true;
          continue;
        }
      }
      if (!poll.ok) {
        console.warn('telegram bot getUpdates failed:', poll.description);
        await sleep(ERROR_PAUSE_MS);
        continue;
      }
      webhookCleared = true;
      const updates = (poll.result ?? []) as {
        update_id: number;
        message?: {
          text?: string;
          chat: { id: number | string };
        };
      }[];
      for (const upd of updates) {
        offset = upd.update_id + 1;
        const msg = upd.message;
        if (!msg?.text) continue;
        // strict single-chat gate: the configured target chat only
        if (String(msg.chat.id) !== chat) continue;
        const cmd = parseBotCommand(msg.text, BOT_COMMANDS);
        // fail LOUD in the authorized chat: silence on /online is how the
        // 12-08 field case hid (a DB/dump throw used to kill the reply with
        // only a console line). Typos get a hint, unknown text gets nothing.
        let reply: string | null = null;
        if (cmd?.name === 'online') {
          try {
            reply = await buildOnlineReply();
          } catch (err) {
            reply = `awg-easy: /online failed — ${
              err instanceof Error ? err.message : String(err)
            }`;
          }
        } else if (cmd?.name === 'help') {
          reply = 'awg-easy commands:\n/online — who is connected right now';
        } else if (msg.text.trim().startsWith('/')) {
          reply = 'awg-easy: unknown command. Try /online';
        }
        if (reply === null) continue;
        await api(token, 'sendMessage', {
          chat_id: msg.chat.id,
          text: reply,
        }).catch((err: unknown) =>
          console.warn('telegram bot reply failed:', err)
        );
      }
    } catch (err) {
      console.warn('telegram bot loop error:', err);
      await sleep(ERROR_PAUSE_MS);
    }
  }
}

async function buildOnlineReply(): Promise<string> {
  const clients = await Database.clients.getAll();
  let dump: Awaited<ReturnType<typeof wg.dump>> = [];
  try {
    const iface = await Database.interfaces.get();
    dump = await wg.dump(iface.name);
  } catch (err) {
    // interface down: report presence as unknown rather than failing the reply
    console.warn('telegram /online dump failed:', err);
  }
  const byKey = new Map(dump.map((e) => [e.publicKey, e]));
  const rows: OnlineRowType[] = clients.map((c) => {
    const entry = byKey.get(c.publicKey);
    const ago =
      entry?.latestHandshakeAt !== undefined &&
      entry?.latestHandshakeAt !== null
        ? Date.now() - entry.latestHandshakeAt.getTime()
        : null;
    return {
      name: c.name,
      online: ago !== null && ago < PRESENCE_ONLINE_WINDOW_MS,
      lastSeenAgoMs: ago,
      endpoint: entry?.endpoint,
    };
  });
  return formatOnlineList(rows, PRESENCE_ONLINE_WINDOW_MS);
}
