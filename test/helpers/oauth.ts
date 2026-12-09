import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import axios from 'axios';
import { vi, type Mock } from 'vite-plus/test';

/** A mocked HTTP response: what the code under test reads of one. */
export interface Reply {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

/**
 * axios.post, mocked by the test file with `vi.mock('axios')`: the OAuth
 * requests go through it. Typed as the mock it is and by what the tests
 * answer with.
 */
export const { post } = axios as unknown as {
  post: Mock<
    (
      url: string,
      body?: string,
      config?: { headers?: Record<string, string> },
    ) => Promise<Reply>
  >;
};

/**
 * Points the credentials store at a fresh temporary directory.
 * Returns the path of the credentials file inside it.
 */
export const useTempConfigDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'formspree-cli-'));
  process.env.FORMSPREE_CONFIG_DIR = dir;
  return path.join(dir, 'credentials.json');
};

/** Turns a mocked axios.post call into { url, params, headers }. */
export const parseCall = ([url, body, config]: [
  url: string,
  body?: string,
  config?: { headers?: Record<string, string> },
]) => ({
  url,
  params: body ? Object.fromEntries(new URLSearchParams(body)) : {},
  headers: config?.headers ?? {},
});

export const response = (status: number, data: unknown): Promise<Reply> =>
  Promise.resolve({ status, data });

export const oauthError = (error: string, status = 400): Promise<Reply> =>
  response(status, { error, error_description: `${error} description` });

export const tokenResponse = (
  suffix = '1',
  extra: Record<string, unknown> = {},
): Promise<Reply> =>
  response(200, {
    access_token: `fso_access_${suffix}`,
    refresh_token: `fso_refresh_${suffix}`,
    token_type: 'Bearer',
    expires_in: 2592000,
    scope: 'projects:write',
    accounts: [{ id: 1, name: 'Personal', kind: 'personal' }],
    ...extra,
  });

export const deviceResponse = (
  extra: Record<string, unknown> = {},
): Promise<Reply> =>
  response(200, {
    device_code: 'the-device-code',
    user_code: 'WDJB-MJHT',
    verification_uri: 'https://formspree.io/device',
    verification_uri_complete:
      'https://formspree.io/device?user_code=WDJB-MJHT',
    expires_in: 900,
    interval: 5,
    ...extra,
  });

/**
 * Stands in for Formspree's OAuth server: answers the CLI's POSTs as
 * production does, so a test sets up what the server holds rather than
 * what each request gets back. Each grant has one live refresh token. A
 * refresh rotates the pair and spends the old token, and a spent token
 * that comes back revokes its grant. A device login waits until the test
 * approves or denies it. Issued tokens count up from 1: fso_access_1 and
 * fso_refresh_1, then fso_access_2 and so on.
 */
export const fakeOAuthServer = (clientId = 'cli-client') => {
  // Live refresh tokens, and spent ones, with the grant each belongs to.
  const live = new Map<string, number>();
  const spent = new Map<string, number>();
  let grants = 0;
  let issued = 0;
  let refreshes = 0;
  let device: 'pending' | 'approved' | 'denied' = 'pending';
  let knowsClient = true;

  const issue = (grant: number): Promise<Reply> => {
    issued += 1;
    live.set(`fso_refresh_${issued}`, grant);
    return tokenResponse(String(issued));
  };

  const revoke = (grant: number): void => {
    for (const [token, owner] of live) {
      if (owner === grant) live.delete(token);
    }
  };

  const refresh = (token: string): Promise<Reply> => {
    refreshes += 1;
    const grant = live.get(token);
    if (grant !== undefined) {
      live.delete(token);
      spent.set(token, grant);
      return issue(grant);
    }
    const replayed = spent.get(token);
    if (replayed !== undefined) revoke(replayed);
    return oauthError('invalid_grant');
  };

  const poll = (): Promise<Reply> => {
    if (device === 'pending') return oauthError('authorization_pending');
    if (device === 'denied') return oauthError('access_denied');
    return issue((grants += 1));
  };

  post.mockImplementation((url, body) => {
    const params = Object.fromEntries(new URLSearchParams(body));
    if (!knowsClient || params.client_id !== clientId) {
      return oauthError('invalid_client', 401);
    }

    if (url.endsWith('/oauth/device')) return deviceResponse();
    if (url.endsWith('/oauth/tokens')) {
      return params.grant_type === 'refresh_token'
        ? refresh(params.refresh_token ?? '')
        : poll();
    }
    if (url.endsWith('/oauth/revoke')) {
      const grant = live.get(params.token ?? '');
      if (grant === undefined) return oauthError('invalid_grant');
      revoke(grant);
      return response(200, '');
    }
    throw new Error(`Unexpected POST ${url}`);
  });

  return {
    /** Holds a live grant whose refresh token is fso_refresh_<suffix>. */
    grant: (suffix: string): void => {
      live.set(`fso_refresh_${suffix}`, (grants += 1));
    },
    /** The person approves the device login. */
    approve: (): void => {
      device = 'approved';
    },
    /** The person denies the device login. */
    deny: (): void => {
      device = 'denied';
    },
    /** Forgets the CLI's client, as a review app's redeploy does. */
    forgetClient: (): void => {
      knowsClient = false;
    },
    /** The refresh tokens of the grants that are still live. */
    live: (): string[] => [...live.keys()],
    /** How many refreshes the server was asked for. */
    refreshes: (): number => refreshes,
  };
};

/** Strips ANSI color codes, so assertions don't depend on the terminal. */
export const plain = (text: string): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/\u001b\[[0-9;]*m/g, '');

/**
 * Everything a spied-on function was called with, one call per line,
 * without colors. Usually `console.log` or `console.error`.
 */
export const output = (spied: (...args: never[]) => unknown): string =>
  plain(
    vi
      .mocked(spied as Mock)
      .mock.calls.map((args) => args.join(' '))
      .join('\n'),
  );

/** Silences and records console.log and console.error. */
export const muteConsole = (): void => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
};
