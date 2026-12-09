import fs from 'node:fs';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import * as browser from '../src/browser.ts';
import type { Credentials } from '../src/credentials.ts';
import { LoginRequired } from '../src/formspree.ts';
import type { Answer } from '../src/formspree.ts';
import { authorized, offer } from '../src/login.ts';
import * as oauth from '../src/oauth.ts';
import { Failed } from '../src/outcome.ts';
import { Cancelled } from '../src/prompt.ts';
import { CTRL_C, answerPrompts, setTTY, unsetTTY } from './helpers/clack.ts';
import {
  fakeOAuthServer,
  output,
  useTempConfigDir,
  post,
} from './helpers/oauth.ts';

vi.mock('axios');
vi.mock('@clack/prompts', () => import('./helpers/clack.ts'));
vi.mock('../src/browser.ts', () => ({
  available: vi.fn(() => false),
  open: vi.fn(),
}));
vi.mock('../src/util.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/util.ts')>()),
  sleep: vi.fn(),
}));

const ENDPOINT = 'https://formspree.io';
const HOUR = 60 * 60 * 1000;

let credentialsFile: string;
let server: ReturnType<typeof fakeOAuthServer>;

/** Stores a login for formspree.io, with the pair numbered `suffix`. */
const store = (suffix: string, entry: Partial<Credentials> = {}): void => {
  fs.writeFileSync(
    credentialsFile,
    JSON.stringify({
      [ENDPOINT]: {
        client_id: 'cli-client',
        access_token: `fso_access_${suffix}`,
        refresh_token: `fso_refresh_${suffix}`,
        expires_at: Date.now() + HOUR,
        scope: 'projects:write',
        ...entry,
      },
    }),
    { mode: 0o600 },
  );
};

const stored = (): Credentials | undefined =>
  JSON.parse(fs.readFileSync(credentialsFile, 'utf8'))[ENDPOINT];

/** The API, taking only the access tokens given and answering 401 to the rest. */
const apiTaking = (...valid: string[]) =>
  vi.fn(async (token: string): Promise<Answer> => ({
    status: valid.includes(token) ? 200 : 401,
    data: {},
  }));

const sent = (api: ReturnType<typeof apiTaking>): string[] =>
  api.mock.calls.map(([token]) => token);

beforeEach(() => {
  credentialsFile = useTempConfigDir();
  server = fakeOAuthServer();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  post.mockReset();
  unsetTTY();
});

describe('a request with the stored login', () => {
  it('is sent with the stored token while it is good', async () => {
    store('0');
    server.grant('0');
    const api = apiTaking('fso_access_0');

    await authorized(ENDPOINT, api);

    expect(sent(api)).toEqual(['fso_access_0']);
    expect(server.refreshes()).toBe(0);
  });

  it('refreshes an expired token first, and stores the rotated pair', async () => {
    store('0', { expires_at: Date.now() - 1000 });
    server.grant('0');
    const api = apiTaking('fso_access_1');

    await expect(authorized(ENDPOINT, api)).resolves.toMatchObject({
      status: 200,
    });

    expect(sent(api)).toEqual(['fso_access_1']);
    expect(stored()).toMatchObject({
      client_id: 'cli-client',
      access_token: 'fso_access_1',
      refresh_token: 'fso_refresh_1',
    });
    expect(stored()?.expires_at).toBeGreaterThan(Date.now() + 29 * 24 * HOUR);
    expect(server.live()).toEqual(['fso_refresh_1']);
  });

  it('refreshes once and sends again when the API answers 401', async () => {
    store('0');
    server.grant('0');
    const api = apiTaking('fso_access_1');

    await expect(authorized(ENDPOINT, api)).resolves.toMatchObject({
      status: 200,
    });

    expect(sent(api)).toEqual(['fso_access_0', 'fso_access_1']);
    expect(stored()?.refresh_token).toBe('fso_refresh_1');
  });

  it('rejects with the 401, and forgets the login, when the grant was revoked', async () => {
    store('0');
    const api = apiTaking();

    const error = await authorized(ENDPOINT, api).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LoginRequired);
    expect((error as LoginRequired).response?.status).toBe(401);
    expect(sent(api)).toEqual(['fso_access_0']);
    expect(stored()).toBeUndefined();
  });

  it('sends nothing, and forgets the login, when an expired token cannot be refreshed', async () => {
    store('0', { expires_at: Date.now() - 1000 });
    const api = apiTaking();

    await expect(authorized(ENDPOINT, api)).rejects.toThrow(LoginRequired);

    expect(api).not.toHaveBeenCalled();
    expect(stored()).toBeUndefined();
  });

  it('forgets the login when the server no longer knows its client', async () => {
    store('0', { expires_at: Date.now() - 1000 });
    server.grant('0');
    server.forgetClient();
    const api = apiTaking();

    await expect(authorized(ENDPOINT, api)).rejects.toThrow(LoginRequired);

    expect(api).not.toHaveBeenCalled();
    expect(stored()).toBeUndefined();
  });

  it('rejects with the second 401 when the API refuses the fresh token too', async () => {
    store('0');
    server.grant('0');
    const api = apiTaking();

    const error = await authorized(ENDPOINT, api).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LoginRequired);
    expect(sent(api)).toEqual(['fso_access_0', 'fso_access_1']);
    expect((error as LoginRequired).response).toBe(
      await api.mock.results[1]?.value,
    );
  });

  it('rejects with LoginRequired when there is no login', async () => {
    const api = apiTaking();

    await expect(authorized(ENDPOINT, api)).rejects.toThrow(LoginRequired);

    expect(api).not.toHaveBeenCalled();
  });

  it('takes over a lock left behind by a process that died', async () => {
    store('0', { expires_at: Date.now() - 1000 });
    server.grant('0');
    // No process has this pid, so its lock is abandoned.
    fs.writeFileSync(`${credentialsFile}.lock`, '2147483646:deadbeef');
    const api = apiTaking('fso_access_1');

    await authorized(ENDPOINT, api);

    expect(sent(api)).toEqual(['fso_access_1']);
    expect(fs.existsSync(`${credentialsFile}.lock`)).toBe(false);
  });
});

describe('when several CLI processes share the login', () => {
  // A second refresh with a spent token is a replay, and the server
  // revokes the grant for it: each of these must refresh at most once.

  it('refreshes an expired token only once for concurrent requests', async () => {
    store('0', { expires_at: Date.now() - 1000 });
    server.grant('0');
    const api = apiTaking('fso_access_1');

    await Promise.all([authorized(ENDPOINT, api), authorized(ENDPOINT, api)]);

    expect(sent(api)).toEqual(['fso_access_1', 'fso_access_1']);
    expect(server.refreshes()).toBe(1);
    expect(server.live()).toEqual(['fso_refresh_1']);
  });

  it('uses a pair another process rotated instead of refreshing', async () => {
    store('0');
    server.grant('0');
    const api = apiTaking('fso_access_1');
    api.mockImplementationOnce(async () => {
      // Another process refreshes while this request is in flight.
      await oauth.refreshToken({
        endpoint: ENDPOINT,
        clientId: 'cli-client',
        refreshToken: 'fso_refresh_0',
      });
      store('1');
      return { status: 401, data: {}, headers: {} };
    });

    await expect(authorized(ENDPOINT, api)).resolves.toMatchObject({
      status: 200,
    });

    expect(sent(api)).toEqual(['fso_access_0', 'fso_access_1']);
    expect(server.refreshes()).toBe(1);
    expect(server.live()).toEqual(['fso_refresh_1']);
  });
});

describe('the offer to log in', () => {
  const QUESTION = { kind: 'confirm', message: 'Not logged in. Log in now?' };
  const LINK = 'https://formspree.io/device?user_code=WDJB-MJHT';

  beforeEach(() => {
    vi.stubEnv('FORMSPREE_CLIENT_ID', 'cli-client');
    setTTY(true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.mocked(browser.available).mockReset().mockReturnValue(false);
    vi.mocked(browser.open).mockReset().mockResolvedValue(true);
  });

  it('asks, and logs in when the question is left at its default', async () => {
    server.approve();
    const { asked } = answerPrompts([]);

    await expect(offer(new LoginRequired(), ENDPOINT)).resolves.toBe(true);

    expect(asked).toEqual([QUESTION]);
    expect(stored()?.access_token).toBe('fso_access_1');
  });

  it('does not ask on a server the CLI has no client id for', async () => {
    vi.unstubAllEnvs();
    const { asked } = answerPrompts([true]);

    await expect(
      offer(new LoginRequired(), 'https://review.formspree.io'),
    ).resolves.toBe(false);

    expect(asked).toEqual([]);
  });

  it('asks with the reason the request found', async () => {
    server.approve();
    const { asked } = answerPrompts([true]);

    await offer(
      new LoginRequired('Your login has expired or was revoked'),
      ENDPOINT,
    );

    expect(asked).toEqual([
      {
        kind: 'confirm',
        message: 'Your login has expired or was revoked. Log in now?',
      },
    ]);
  });

  it("keeps the login's lines on stderr, off the command's output", async () => {
    server.approve();
    answerPrompts([true]);

    await offer(new LoginRequired(), ENDPOINT);

    expect(output(console.error)).toContain(LINK);
    expect(output(console.error)).toContain('Logged in');
    expect(output(console.log)).toBe('');
  });

  it('opens the login link in the browser, where there is one', async () => {
    vi.mocked(browser.available).mockReturnValue(true);
    server.approve();
    answerPrompts([true]);

    await offer(new LoginRequired(), ENDPOINT);

    expect(browser.open).toHaveBeenCalledWith(LINK);
    expect(browser.available).toHaveBeenCalledWith(process.stderr);
  });

  it('stops, saying how to log in later, when it is turned down', async () => {
    vi.mocked(browser.available).mockReturnValue(true);
    answerPrompts([false]);

    const stopped = offer(new LoginRequired(), ENDPOINT);

    await expect(stopped).rejects.toThrow(Failed);
    await expect(stopped).rejects.toMatchObject({
      failure: {
        code: 'NOT_LOGGED_IN',
        message: 'Not logged in',
        next: [{ command: 'formspree login --json' }, { step: 'or_use_key' }],
      },
    });
    expect(post).not.toHaveBeenCalled();
    expect(browser.open).not.toHaveBeenCalled();
  });

  it('stops on Ctrl+C', async () => {
    const { cancel } = answerPrompts([CTRL_C]);

    await expect(offer(new LoginRequired(), ENDPOINT)).rejects.toThrow(
      Cancelled,
    );

    expect(post).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalled();
  });

  it('stops with the denial when the login is denied in the browser', async () => {
    server.deny();
    answerPrompts([true]);

    await expect(offer(new LoginRequired(), ENDPOINT)).rejects.toMatchObject({
      failure: {
        code: 'LOGIN_DENIED',
        message: 'Login was denied in the browser',
      },
    });
    expect(fs.existsSync(credentialsFile)).toBe(false);
  });
});
