// Pure decision layer of the "remember me" sliding window
// (shared/utils/sessionTouch): who gets the session cookie re-sealed and
// when. The server-side expiry itself is enforced by h3 (createdAt + maxAge
// check in unsealSession), see server/utils/session.ts.
import { expect, test } from 'vitest';
import {
  SESSION_TOUCH_THRESHOLD_MS,
  shouldTouchRememberSession,
} from '../shared/utils/sessionTouch.ts';

const NOW = 1_700_000_000_000;

test('no touch for anonymous, non-remembered or fresh sessions', () => {
  expect(shouldTouchRememberSession(undefined, NOW)).toBe(false);
  expect(shouldTouchRememberSession({}, NOW)).toBe(false);
  // no cookie resolved (anonymous request) — never create/touch anything
  expect(
    shouldTouchRememberSession(
      { createdAt: NOW - 999_999, data: { remember: true } },
      NOW
    )
  ).toBe(false);
  // plain login: absolute expiry must NOT slide
  expect(
    shouldTouchRememberSession(
      { id: 'a', createdAt: NOW - 999_999, data: {} },
      NOW
    )
  ).toBe(false);
  // remembered but under the throttle threshold (1s client poll)
  expect(
    shouldTouchRememberSession(
      { id: 'a', createdAt: NOW - 5_000, data: { remember: true } },
      NOW
    )
  ).toBe(false);
});

test('touch remembered sessions once they age past the threshold', () => {
  expect(
    shouldTouchRememberSession(
      {
        id: 'a',
        createdAt: NOW - SESSION_TOUCH_THRESHOLD_MS,
        data: { remember: true },
      },
      NOW
    )
  ).toBe(false); // exactly the threshold is not "older than"
  expect(
    shouldTouchRememberSession(
      {
        id: 'a',
        createdAt: NOW - SESSION_TOUCH_THRESHOLD_MS - 1,
        data: { remember: true },
      },
      NOW
    )
  ).toBe(true);
});

test('threshold default and override', () => {
  expect(SESSION_TOUCH_THRESHOLD_MS).toBe(60_000);
  expect(
    shouldTouchRememberSession(
      { id: 'a', createdAt: NOW - 10_000, data: { remember: true } },
      NOW,
      5_000
    )
  ).toBe(true);
});
