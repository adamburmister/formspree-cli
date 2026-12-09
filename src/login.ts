import chalk from 'chalk';
import * as browser from './browser.ts';
import * as credentials from './credentials.ts';
import type { Credentials } from './credentials.ts';
import type { Failure, Step } from './failure.ts';
import { InvalidKey, LoginRequired } from './formspree.ts';
import type { Answer } from './formspree.ts';
import * as log from './log.ts';
import type { Print } from './log.ts';
import * as oauth from './oauth.ts';
import type { DeviceCode, TokenResponse } from './oauth.ts';
import { OAuthError } from './oauth.ts';
import { Failed, notLoggedIn } from './outcome.ts';
import * as pending from './pending.ts';
import type { PendingLogin } from './pending.ts';
import * as prompt from './prompt.ts';
import * as spin from './spinner.ts';
import type { Problem } from './types.ts';
import { errorCode } from './util.ts';

/**
 * What went wrong, for an unexpected failure: the HTTP status and any OAuth
 * error code, or a network error's code (ECONNREFUSED, say).
 */
const detail = (error: unknown): string => {
  if (error instanceof OAuthError && error.status) {
    return error.code === 'server_error'
      ? `HTTP ${error.status}`
      : `HTTP ${error.status}, ${error.code}`;
  }
  return errorCode(error) ?? (error instanceof Error ? error.message : 'error');
};

/** What a login asks for, unless --scope says otherwise. */
export const DEFAULT_SCOPE =
  'projects:write project.forms:write submissions:write keys:write';

const START_AGAIN = {
  step: 'start_again',
  detail: 'Start a new login.',
  command: 'formspree login',
} as const;

const USE_KEY = {
  step: 'use_key',
  detail: 'Set FORMSPREE_API_KEY to an API key instead.',
} as const;

/**
 * What to do after a login that can't go on: start another where the CLI
 * has a client id to start it with, or use a key.
 */
const again = (endpoint: string): Step =>
  oauth.clientIdFor(endpoint) ? START_AGAIN : USE_KEY;

/**
 * The CLI's client id on an endpoint, to log in with. Throws a Failed when
 * there is none: a development endpoint without FORMSPREE_CLIENT_ID.
 */
const clientFor = (endpoint: string): string => {
  const clientId = oauth.clientIdFor(endpoint);
  if (clientId) return clientId;
  throw new Failed({
    code: 'LOGIN_UNAVAILABLE',
    message: `Client ID is not set. Cannot log in to ${log.variable(endpoint)}`,
    next: [USE_KEY],
  });
};

/** Why a login failed, as a failure to report. */
const describe = (error: unknown, endpoint: string): Failure => {
  switch (errorCode(error)) {
    case 'expired_token':
      return {
        code: 'LOGIN_EXPIRED',
        message: 'The login code expired',
        next: [again(endpoint)],
      };

    case 'access_denied':
      return {
        code: 'LOGIN_DENIED',
        message: 'Login was denied in the browser',
        next: [again(endpoint)],
      };

    case 'rate_limited':
      return {
        code: 'LOGIN_FAILED',
        message: 'Too many login attempts',
        retryable: true,
        next: [{ step: 'fix', detail: 'Wait a minute, then try again.' }],
      };

    // The CLI's client id is unknown to the server: an old CLI after the
    // client was replaced, or a review app redeployed under development.
    case 'invalid_client':
      return {
        code: 'LOGIN_UNAVAILABLE',
        message: "Formspree didn't recognize this version of the CLI",
        next: [
          {
            step: 'fix',
            detail: 'Update to the latest version, then try again.',
          },
        ],
      };

    default:
      return {
        code: 'LOGIN_FAILED',
        message: `Login failed unexpectedly (${detail(error)} from ${endpoint})`,
      };
  }
};

/**
 * Whether an OAuth error says the grant is gone: revoked, expired, killed
 * by a replayed refresh token, or its client was deleted (a review app
 * redeploy).
 */
const grantGone = (error: unknown): boolean =>
  error instanceof OAuthError &&
  (error.code === 'invalid_grant' || error.code === 'invalid_client');

/** How the grant of a login that was put aside fared. */
type Revoked = 'none' | 'revoked' | 'not_revoked';

/**
 * Puts `next` in place of the stored login, or removes the stored login
 * when `next` is null. The stored login's grant is revoked rather than
 * left live. Both happen under the credentials lock, so a concurrent
 * refresh can't rotate the refresh token out from under the revoke.
 * Resolves with how the revoke went: 'none' when no login was stored.
 */
const replace = async (
  endpoint: string,
  next: Credentials | null,
): Promise<Revoked> => {
  let revoked: Revoked = 'none';

  await credentials.update(endpoint, async (current) => {
    if (current) {
      revoked = await oauth
        .revokeToken({
          endpoint,
          clientId: current.client_id,
          token: current.refresh_token,
        })
        .then(
          () => 'revoked' as const,
          (error: unknown) => (grantGone(error) ? 'revoked' : 'not_revoked'),
        );
    }
    return next;
  });

  return revoked;
};

/** Stores a login the device flow ended in, in place of any earlier one. */
const store = async (
  endpoint: string,
  clientId: string,
  data: TokenResponse,
): Promise<Credentials> => {
  const login = oauth.toCredentials(data, clientId);
  await replace(endpoint, login);
  return login;
};

/**
 * Removes the stored login and revokes its grant. Resolves with 'none'
 * when there was no login, and with 'not_revoked' when the login is gone
 * from this machine but the server may still hold its grant.
 */
export const logOut = (endpoint: string): Promise<Revoked> =>
  replace(endpoint, null);

// Refresh a little early so a token doesn't expire mid-request.
const EXPIRY_MARGIN = 60 * 1000;

/** Whether the entry's access token has expired, or is about to. */
const expired = (entry: Credentials): boolean =>
  Date.now() >= entry.expires_at - EXPIRY_MARGIN;

/**
 * Swaps the refresh token for a new pair and stores it, holding the
 * credentials lock throughout. The server rotates on every refresh and
 * revokes the grant if a spent refresh token comes back, so if another
 * process rotated the pair since `stale` was read, this uses its pair
 * rather than spend the old token again.
 */
const refresh = async (
  endpoint: string,
  stale: Credentials,
): Promise<Credentials> => {
  let gone = false;

  const fresh = await credentials.update(endpoint, async (current) => {
    if (!current || current.access_token !== stale.access_token) {
      return current;
    }

    try {
      const data = await oauth.refreshToken({
        endpoint,
        clientId: current.client_id,
        refreshToken: current.refresh_token,
      });
      return oauth.toCredentials(data, current.client_id);
    } catch (error) {
      // The stored pair is useless once its grant is gone.
      if (grantGone(error)) {
        gone = true;
        return null;
      }
      throw error;
    }
  });

  if (gone) {
    throw new LoginRequired('Your login has expired or was revoked');
  }
  if (!fresh) throw new LoginRequired();
  return fresh;
};

/**
 * The credential a run sends: an API key, from the --key flag and then
 * $FORMSPREE_API_KEY, which beats any login. Without a key, the stored
 * login for the endpoint.
 */
export type Credential = { kind: 'api_key'; key: string } | { kind: 'login' };

export const credential = (flag?: string): Credential => {
  const key = flag || process.env.FORMSPREE_API_KEY;
  return key ? { kind: 'api_key', key } : { kind: 'login' };
};

/**
 * Sends a request with the run's credential, as a bearer token. An API key
 * is sent as it is: no refresh and no lock. Rejects with InvalidKey when
 * the API refuses the key, and as authorized does for the stored login.
 */
export const withCredential = async <R extends Answer>(
  endpoint: string,
  flag: string | undefined,
  send: (bearer: string) => Promise<R>,
): Promise<R> => {
  const using = credential(flag);
  if (using.kind === 'login') return authorized(endpoint, send);

  const response = await send(using.key);
  if (response.status === 401) {
    const problem = response.data as Problem | null | undefined;
    throw new InvalidKey(problem?.detail, response);
  }
  return response;
};

/**
 * Sends a request with the stored login, and so answers whether there is
 * a usable one. The access token is refreshed first when it is about to
 * expire, and once more when the API answers 401, since it may have been
 * rotated or revoked since it was stored. Rejects with LoginRequired when
 * there is no login, when its grant is gone, or when the API refuses the
 * fresh token too.
 */
export const authorized = async <R extends Answer>(
  endpoint: string,
  send: (token: string) => Promise<R>,
): Promise<R> => {
  let entry = credentials.read(endpoint);
  if (!entry) throw new LoginRequired();
  if (expired(entry)) entry = await refresh(endpoint, entry);

  let response = await send(entry.access_token);
  if (response.status !== 401) return response;

  // A second 401 means the grant no longer works. If the refresh shows
  // the login is gone, the 401 is still the API's answer.
  try {
    entry = await refresh(endpoint, entry);
  } catch (error) {
    if (error instanceof LoginRequired) error.response = response;
    throw error;
  }

  response = await send(entry.access_token);
  if (response.status === 401) {
    throw new LoginRequired('Your login was not accepted', response);
  }
  return response;
};

/**
 * Logs in with the OAuth device flow: shows the link, opens it in the
 * browser, waits for it to be approved there, and stores the login.
 * Rejects with a Failed that says why, when that didn't work.
 *
 * With `stderr` its lines go to stderr. A command that logs in on the way
 * to something else asks for that, so its own output stays alone on
 * stdout.
 *
 * The link is opened only where there's a browser to open it in, and not
 * at all when `openBrowser` is false. It's printed either way.
 */
export const logIn = async ({
  endpoint,
  scope,
  stderr = false,
  openBrowser = true,
}: {
  endpoint: string;
  scope?: string | undefined;
  stderr?: boolean;
  openBrowser?: boolean;
}): Promise<void> => {
  const clientId = clientFor(endpoint);
  const print: Print = stderr ? console.error : console.log;
  const opens =
    openBrowser && browser.available(stderr ? process.stderr : process.stdout);
  let spinner: ReturnType<typeof spin.start> | undefined;

  try {
    const device = await oauth.requestDeviceCode({
      endpoint,
      clientId,
      scope: scope || DEFAULT_SCOPE,
    });

    const link = device.verification_uri_complete;
    log.progress(
      opens
        ? 'Opening this link in your browser to log in:'
        : 'Open this link in your browser to log in:',
      print,
    );
    print('');
    print(`  ${chalk.cyan(link)}`);
    print('');
    if (opens && !(await browser.open(link))) {
      log.meta("The browser didn't open. Open the link yourself.", print);
    }
    log.meta(
      `Check that it shows the code ${log.variable(device.user_code)}`,
      print,
    );

    spinner = spin.start('Waiting for you to approve in the browser');

    const data = await oauth.pollForToken({
      endpoint,
      clientId,
      deviceCode: device.device_code,
      interval: device.interval,
      expiresIn: device.expires_in,
    });

    spinner.clear();
    await store(endpoint, clientId, data);

    log.success('Logged in', print);

    // A key in the environment beats any login, so this one goes unused.
    if (credential().kind === 'api_key') {
      log.meta(
        `${log.variable(
          'FORMSPREE_API_KEY',
        )} is set, so commands use that key instead of this login. Unset it to use the login.`,
        print,
      );
    }
  } catch (error) {
    spinner?.clear();
    throw new Failed(describe(error, endpoint));
  }
};

/**
 * Asks to log in when a request finds no login. The runner gives it to a
 * command only when someone can answer. Resolves with true once logged
 * in, and with false when there is no client to log in with. Turned down,
 * it ends the command with exit code 4. A login that fails ends it with
 * that failure.
 */
export const offer = async (
  error: LoginRequired,
  endpoint: string,
): Promise<boolean> => {
  if (!oauth.clientIdFor(endpoint)) return false;

  const agreed = await prompt.session((p) =>
    p.confirm({ message: `${error.message}. Log in now?`, initialValue: true }),
  );
  if (!agreed) throw new Failed(notLoggedIn(error.message));
  await logIn({ endpoint, stderr: true });
  return true;
};

/**
 * Starts a login for someone else to approve, and returns at once: what
 * an agent does, having no browser of its own. What `complete` needs to
 * finish it is kept on disk. Resolves with the link and the code to show
 * the person who'll approve. Rejects with a Failed that says why, when
 * the login can't be started.
 */
export const start = async ({
  endpoint,
  scope,
}: {
  endpoint: string;
  scope?: string | undefined;
}): Promise<DeviceCode> => {
  const clientId = clientFor(endpoint);
  try {
    const device = await oauth.requestDeviceCode({
      endpoint,
      clientId,
      scope: scope || DEFAULT_SCOPE,
    });

    pending.save(endpoint, {
      client_id: clientId,
      device_code: device.device_code,
      user_code: device.user_code,
      verification_uri_complete: device.verification_uri_complete,
      interval: device.interval,
      // RFC 8628 has no default; the server's codes last 15 minutes.
      expires_at: Date.now() + (device.expires_in ?? 900) * 1000,
    });
    return device;
  } catch (error) {
    throw new Failed(describe(error, endpoint));
  }
};

/** How a login that was started earlier stands. */
export type Completion =
  | { status: 'logged_in'; login: Credentials }
  /** Not approved yet: `complete` can be run again. */
  | { status: 'pending'; waiting: PendingLogin }
  /** Nothing was started, or it was finished or given up on since. */
  | { status: 'none' };

/**
 * Finishes a login that `start` began, waiting up to `wait` seconds for
 * it to be approved. The approval is checked for at once, since it has
 * usually been given by the time this is run. A spinner on stderr shows
 * the wait, only when there is a login to wait for. Rejects with a Failed
 * that says why, when the login was denied, expired or failed, and when
 * nothing is waiting where no login can start.
 */
export const complete = async ({
  endpoint,
  wait,
}: {
  endpoint: string;
  wait: number;
}): Promise<Completion> => {
  const waiting = pending.read(endpoint);
  if (!waiting) {
    // Nothing to finish, and nothing to start where there is no client id.
    clientFor(endpoint);
    return { status: 'none' };
  }

  const left = (waiting.expires_at - Date.now()) / 1000;
  if (left <= 0) {
    pending.clear(endpoint);
    throw new Failed(describe(new OAuthError('expired_token'), endpoint));
  }

  try {
    const spinner = spin.start('Waiting for you to approve in the browser');
    const data = await oauth
      .pollForToken({
        endpoint,
        clientId: waiting.client_id,
        deviceCode: waiting.device_code,
        interval: waiting.interval,
        expiresIn: Math.min(Math.max(0, wait), left),
        immediate: true,
      })
      .finally(() => spinner.clear());
    const login = await store(endpoint, waiting.client_id, data);
    pending.clear(endpoint);
    return { status: 'logged_in', login };
  } catch (error) {
    // The wait ran out with the code still good: no status means it was
    // the polling that gave up, not the server.
    const gaveUp =
      error instanceof OAuthError &&
      error.code === 'expired_token' &&
      error.status === undefined &&
      Date.now() < waiting.expires_at;
    if (gaveUp) return { status: 'pending', waiting };

    // Denied or expired, the code is spent. Anything else may be a blip,
    // so the login is kept to try again.
    if (['access_denied', 'expired_token'].includes(errorCode(error) ?? '')) {
      pending.clear(endpoint);
    }
    throw new Failed(describe(error, endpoint));
  }
};
