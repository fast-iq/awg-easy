// Pure layer of the inbound Telegram bot (shared/utils/botCommands):
// command parsing (strict whitelist, @suffix and args handling) and the
// /online reply formatting (order, window label, never-seen clients).
import { expect, test } from 'vitest';
import {
  formatOnlineList,
  parseBotCommand,
  timeAgo,
} from '../shared/utils/botCommands.ts';

const CMDS = ['online', 'help'];

test('parseBotCommand accepts commands, strips @name and args', () => {
  expect(parseBotCommand('/online', CMDS)).toEqual({ name: 'online' });
  expect(parseBotCommand('  /Online@awg_easy_bot extra', CMDS)).toEqual({
    name: 'online',
  });
  expect(parseBotCommand('/help me', CMDS)).toEqual({ name: 'help' });
});

test('parseBotCommand ignores everything else (no free-text replies)', () => {
  expect(parseBotCommand('hello', CMDS)).toBeNull();
  expect(parseBotCommand('/start', CMDS)).toBeNull();
  expect(parseBotCommand('/onlinex', CMDS)).toBeNull();
  expect(parseBotCommand('', CMDS)).toBeNull();
  // the classic leak vector: any other text must not be answered at all
  expect(parseBotCommand('/dump privatekey', CMDS)).toBeNull();
});

test('timeAgo renders stable buckets', () => {
  expect(timeAgo(42_000)).toBe('42 s');
  expect(timeAgo(3 * 60_000)).toBe('3 min');
  expect(timeAgo((2 * 60 + 5) * 60_000)).toBe('2 h 05 min');
  expect(timeAgo((26 * 60 + 12) * 60_000)).toBe('1 d 2 h');
});

test('formatOnlineList: online first, header counts, window label', () => {
  const out = formatOnlineList(
    [
      { name: 'zeus', online: false, lastSeenAgoMs: 20 * 60_000 },
      {
        name: 'note',
        online: true,
        lastSeenAgoMs: 42_000,
        endpoint: '1.2.3.4:5',
      },
      { name: 'mike', online: true, lastSeenAgoMs: 60_000 },
      { name: 'old', online: false, lastSeenAgoMs: null },
    ],
    5 * 60_000
  );
  const lines = out.split('\n');
  expect(lines[0]).toBe('awg-easy: 2/4 online (handshake < 5 min)');
  expect(lines[1]).toContain('🟢 mike');
  expect(lines[2]).toContain('🟢 note');
  expect(lines[2]).toContain('1.2.3.4:5');
  expect(lines[3]).toContain('🔴 old — never');
  expect(lines[4]).toContain('🔴 zeus');
});

test('formatOnlineList on an empty panel does not crash', () => {
  expect(formatOnlineList([], 5 * 60_000)).toBe('No clients configured.');
});
