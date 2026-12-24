import { UserLoginSchema } from '#db/repositories/user/types';

// Brute-force protection: max 5 login attempts per IP per 15 minutes.
const LOGIN_RATE_LIMIT = { limit: 5, windowMs: 15 * 60 * 1000 };

export default defineEventHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? 'unknown';
  const rl = rateLimit(`login:${ip}`, LOGIN_RATE_LIMIT);
  if (rl.limited) {
    event.node.res.setHeader('Retry-After', rl.retryAfterSec);
    throw createError({
      statusCode: 429,
      statusMessage: `Too many login attempts. Try again in ${rl.retryAfterSec}s`,
    });
  }

  const { username, password, remember, totpCode } = await readValidatedBody(
    event,
    validateZod(UserLoginSchema, event)
  );

  const result = await Database.users.login(username, password, totpCode);

  // TODO: add localization support

  if (!result.success) {
    switch (result.error) {
      case 'INCORRECT_CREDENTIALS':
        logAudit(event, null, 'login_failed', username);
        throw createError({
          statusCode: 401,
          statusMessage: 'Invalid username or password',
        });
      case 'TOTP_REQUIRED':
        return { status: 'TOTP_REQUIRED' };
      case 'INVALID_TOTP_CODE':
        logAudit(event, null, 'login_failed', username, { reason: 'totp' });
        return { status: 'INVALID_TOTP_CODE' };
      case 'USER_DISABLED':
        logAudit(event, null, 'login_failed', username, { reason: 'disabled' });
        throw createError({
          statusCode: 401,
          statusMessage: 'User disabled',
        });
      case 'UNEXPECTED_ERROR':
        throw createError({
          statusCode: 500,
          statusMessage: 'Unexpected error',
        });
    }
    assertUnreachable(result.error);
  }

  const user = result.user;

  const session = await useWGSession(event, remember);

  const data = await session.update({
    userId: user.id,
    // Persisted inside the sealed payload: the server (not just the cookie
    // attributes) decides whether the session slides on activity.
    ...(remember ? { remember: true } : {}),
  });

  logAudit(event, user, 'login');

  SERVER_DEBUG(`New Session: ${data.id} for ${user.id} (${user.username})`);

  return { status: 'success' };
});
