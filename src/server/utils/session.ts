import type { H3Event, Session, SessionConfig } from 'h3';
import { DUMMY_ARGON2_HASH } from './password';
import {
  shouldTouchRememberSession,
  SESSION_TOUCH_THRESHOLD_MS,
} from '#shared/utils/sessionTouch';
import type { UserType } from '#db/repositories/user/types';

export type WGSession = Partial<{
  userId: ID;
  /** Set at login when "Remember me" was checked: the session slides on activity. */
  remember: boolean;
}>;

const name = 'awg-easy';

type GeneralSessionConfig = {
  sessionPassword: string;
  sessionTimeout: number;
};

/** h3 config shared by every useSession/getSession/updateSession call site. */
function wgSessionConfig(
  cfg: GeneralSessionConfig,
  rememberMe = false
): SessionConfig {
  return {
    password: cfg.sessionPassword,
    name,
    // The sealed payload is rejected older than sessionTimeout. For plain
    // sessions this is an absolute limit measured from login; for
    // "remember me" it becomes an idle limit, because touchWGSession()
    // re-stamps createdAt and re-seals while the user keeps using the panel.
    maxAge: cfg.sessionTimeout,
    cookie: {
      // h3's updateSession() sets `Expires = createdAt + maxAge` BEFORE
      // spreading config.cookie, so BOTH checkbox variants used to be
      // persistent cookies with the same lifetime ("Remember me" was a
      // no-op). Remember me -> persistent cookie with a fresh Max-Age on
      // every touch; plain login -> explicitly override Expires/Max-Age
      // away so the cookie dies with the browser.
      ...(rememberMe
        ? { maxAge: cfg.sessionTimeout }
        : { maxAge: undefined, expires: undefined }),
      secure: !WG_ENV.INSECURE,
      // Explicit attribute (ZAP 10054); 'lax' matches the browser default
      // and keeps top-level navigations working, cross-site POSTs are not
      // a supported auth flow.
      sameSite: 'lax',
    },
  };
}

export async function useWGSession(event: H3Event, rememberMe = false) {
  const sessionConfig = await Database.general.getSessionConfig();
  return useSession<WGSession>(
    event,
    wgSessionConfig(sessionConfig, rememberMe)
  );
}

export async function getWGSession(event: H3Event) {
  const sessionConfig = await Database.general.getSessionConfig();
  return getSession<WGSession>(event, wgSessionConfig(sessionConfig));
}

/**
 * Sliding window for "remember me" sessions.
 *
 * Must be called AFTER the session for this event has been resolved
 * (getWGSession/useWGSession): it works on the already-unsealed session in
 * event.context and never creates a new one. Bumps createdAt and re-seals
 * the cookie at most once per SESSION_TOUCH_THRESHOLD_MS, so the 1-second
 * client poll does not turn into a 1-second seal + Set-Cookie.
 */
export async function touchWGSession(event: H3Event): Promise<void> {
  const session = event.context.sessions?.[name] as
    Session<WGSession> | undefined;
  if (
    !shouldTouchRememberSession(session, Date.now(), SESSION_TOUCH_THRESHOLD_MS)
  ) {
    return;
  }
  const sessionConfig = await Database.general.getSessionConfig();
  session!.createdAt = Date.now();
  await updateSession(event, wgSessionConfig(sessionConfig, true));
}

/**
 * @throws
 */
export async function getCurrentUser(event: H3Event) {
  const session = await getWGSession(event);

  const authorization = getHeader(event, 'Authorization');

  let user: UserType | undefined;
  if (session.data.userId) {
    // Handle if authenticating using Session
    user = await Database.users.get(session.data.userId);
    // Sliding window: keeps remembered sessions alive while the panel is in
    // use (no-op for plain sessions; see touchWGSession above).
    await touchWGSession(event);
  } else if (authorization) {
    // Handle if authenticating using Header
    const [method, value] = authorization.split(' ');
    // Support Basic Authentication
    // TODO: support personal access token or similar
    if (method !== 'Basic' || !value) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid Basic Authorization',
      });
    }

    const basicValue = Buffer.from(value, 'base64').toString('utf-8');

    // Split by first ":"
    const index = basicValue.indexOf(':');
    const username = basicValue.substring(0, index);
    const password = basicValue.substring(index + 1);

    if (!username || !password) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid Basic Authorization',
      });
    }

    const foundUser = await Database.users.getByUsername(username);

    // Always run an argon2 verification (even for unknown users) so the
    // response time doesn't reveal whether a username exists.
    const hashToVerify = foundUser?.password ?? DUMMY_ARGON2_HASH;
    const passwordValid = await isPasswordValid(password, hashToVerify);

    if (!foundUser || !passwordValid) {
      throw createError({
        statusCode: 401,
        statusMessage: 'Session failed',
      });
    }

    user = foundUser;
  } else {
    throw createError({
      statusCode: 401,
      statusMessage: 'Session failed. No Authorization',
    });
  }

  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Session failed. User not found',
    });
  }

  if (!user.enabled) {
    throw createError({
      statusCode: 403,
      statusMessage: 'User is disabled',
    });
  }

  return user;
}
