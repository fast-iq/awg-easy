// The real rateLimit() from server/utils/rateLimit.ts under fake timers.
// Each test re-imports the module (vi.resetModules) because the bucket map is
// module-level state; the module's cleanup setInterval registers on the fake
// clock and dies with it.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const OPTIONS = { limit: 5, windowMs: 60_000 };

let rateLimit;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  vi.resetModules();
  ({ rateLimit } = await import('../server/utils/rateLimit'));
});

afterEach(() => {
  vi.useRealTimers();
});

test('allows up to limit then blocks', () => {
  for (let i = 0; i < 5; i++) {
    expect(rateLimit('1.2.3.4', OPTIONS).limited).toBe(false);
  }
  const blocked = rateLimit('1.2.3.4', OPTIONS);
  expect(blocked.limited).toBe(true);
  expect(blocked.remaining).toBe(0);
  expect(blocked.retryAfterSec).toBeGreaterThan(0);
});

test('window slides: old hits expire', () => {
  for (let i = 0; i < 5; i++) rateLimit('9.9.9.9', OPTIONS);
  expect(rateLimit('9.9.9.9', OPTIONS).limited).toBe(true);
  vi.advanceTimersByTime(60_001);
  expect(rateLimit('9.9.9.9', OPTIONS).limited).toBe(false);
});

test('keys are tracked independently', () => {
  for (let i = 0; i < 5; i++) rateLimit('a', OPTIONS);
  expect(rateLimit('a', OPTIONS).limited).toBe(true);
  expect(rateLimit('b', OPTIONS).limited).toBe(false);
});
