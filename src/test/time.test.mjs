// shared/utils/time helpers imported straight from the source module.
import { expect, test, vi } from 'vitest';
import { isPeerConnected, setIntervalImmediately } from '#shared/utils/time';

test('isPeerConnected: no handshake is disconnected', () => {
  expect(isPeerConnected({ latestHandshakeAt: null })).toBe(false);
});

test('isPeerConnected: fresh handshake is connected, stale is not', () => {
  const now = Date.now();
  expect(isPeerConnected({ latestHandshakeAt: new Date(now - 60_000) })).toBe(
    true
  );
  expect(
    isPeerConnected({ latestHandshakeAt: new Date(now - 11 * 60_000) })
  ).toBe(false);
});

test('setIntervalImmediately runs once at once and returns the timer', () => {
  vi.useFakeTimers();
  const spy = vi.fn();
  const timer = setIntervalImmediately(spy, 1000);
  expect(spy).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(2500);
  expect(spy).toHaveBeenCalledTimes(3);
  clearInterval(timer);
  vi.useRealTimers();
});
