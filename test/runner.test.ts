import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import * as credentials from '../src/credentials.ts';
import { InvalidKey, LoginRequired, optional } from '../src/formspree.ts';
import * as login from '../src/login.ts';
import type { Mode } from '../src/outcome.ts';
import { Failed, notLoggedIn } from '../src/outcome.ts';
import * as runner from '../src/runner.ts';
import { setTTY, unsetTTY } from './helpers/clack.ts';
import {
  oauthError,
  output,
  response,
  tokenResponse,
  useTempConfigDir,
  post,
} from './helpers/oauth.ts';
import {
  ENDPOINT,
  answer,
  headers,
  login as storeLogin,
  request,
  requests,
} from './helpers/http.ts';
import { fakeFormspree, problem } from './helpers/formspree.ts';
import type { FakeFormspree } from './helpers/formspree.ts';
import { plainLayout } from './helpers/terminal.ts';

vi.mock('axios');

const listProjects = runner.run<Mode>(async (_args, formspree) => {
  const listed = await formspree.listProjects();
  return { json: () => listed, text: () => {} };
});

let credentialsFile: string;

beforeEach(() => {
  // The steps of a failure as plain lines on console.error.
  plainLayout();
  credentialsFile = useTempConfigDir();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  unsetTTY();
  request.mockReset();
  post.mockReset();
  process.exitCode = undefined;
});

describe('a command with no login it can use', () => {
  it('says to log in when there is no login or key', async () => {
    await listProjects({});

    expect(request).not.toHaveBeenCalled();
    expect(output(console.error)).toContain('formspree login');
    expect(process.exitCode).toBe(4);
  });

  it("shows the server's reason when a key is rejected", async () => {
    answer(401, { detail: 'This API key was revoked.' });

    await listProjects({ key: 'fsk_revoked' });

    expect(output(console.error)).toContain('This API key was revoked.');
    expect(output(console.error)).toContain('FORMSPREE_API_KEY');
    expect(output(console.error)).not.toContain('formspree login');
    expect(process.exitCode).toBe(4);
  });

  it('prints the refusal of a key as JSON with --json', async () => {
    const refusal = problem(401, 'This API key was revoked.');
    answer(401, refusal);

    await listProjects({ key: 'fsk_revoked', json: true });

    expect(JSON.parse(output(console.log))).toEqual(refusal);
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(4);
  });

  it('prints the refusal of a login as JSON with --json', async () => {
    storeLogin(credentialsFile);
    const refusal = problem(401, 'This token was revoked.');
    answer(401, refusal);
    post.mockImplementation(() => tokenResponse('1'));

    await listProjects({ json: true });

    expect(request).toHaveBeenCalledTimes(2);
    expect(JSON.parse(output(console.log))).toEqual(refusal);
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(4);
  });

  it('prints the refusal as JSON with --json when the login cannot be refreshed', async () => {
    storeLogin(credentialsFile);
    const refusal = problem(401, 'This token was revoked.');
    answer(401, refusal);
    post.mockImplementation(() => oauthError('invalid_grant'));

    await listProjects({ json: true });

    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(output(console.log))).toEqual(refusal);
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(4);
  });

  it('says to log in again, without --json, when the login cannot be refreshed', async () => {
    storeLogin(credentialsFile);
    answer(401, problem(401, 'This token was revoked.'));
    post.mockImplementation(() => oauthError('invalid_grant'));

    await listProjects({});

    expect(console.log).not.toHaveBeenCalled();
    expect(output(console.error)).toContain(
      'Your login has expired or was revoked',
    );
    expect(output(console.error)).toContain('formspree login');
    expect(process.exitCode).toBe(4);
  });

  it('says so as JSON with --json when a refused key gets no problem back', async () => {
    answer(401, '');

    await listProjects({ key: 'fsk_revoked', json: true });

    expect(JSON.parse(output(console.log))).toEqual({
      ok: false,
      error: { code: 'INVALID_KEY', message: 'The API key was not accepted' },
      detail: 'The API key was not accepted',
      retryable: false,
      next_steps: [
        {
          step: 'check_key',
          detail: 'Check the --key flag or the FORMSPREE_API_KEY env variable.',
        },
      ],
    });
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(4);
  });

  it('says there is no login as JSON with --json, with the command to run', async () => {
    await listProjects({ json: true });

    const printed = JSON.parse(output(console.log));
    expect(printed.error).toEqual({
      code: 'NOT_LOGGED_IN',
      message: 'Not logged in',
    });
    expect(printed.next_steps[0].command).toBe('formspree login --json');
    expect(printed.next_steps[1].step).toBe('or_use_key');
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(4);
  });
});

describe('a command whose request gets no answer', () => {
  beforeEach(() => {
    storeLogin(credentialsFile);
    request.mockRejectedValue(
      Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
    );
  });

  it('says so as JSON with --json', async () => {
    await listProjects({ json: true });

    const printed = JSON.parse(output(console.log));
    expect(printed.error.code).toBe('REQUEST_FAILED');
    expect(printed.detail).toContain('ECONNREFUSED');
    expect(printed.retryable).toBe(true);
    expect(process.exitCode).toBe(1);
  });

  it('says what failed', async () => {
    await listProjects({});

    expect(output(console.error)).toContain(
      'Request failed unexpectedly (ECONNREFUSED from https://formspree.io)',
    );
    expect(process.exitCode).toBe(1);
  });
});

describe("a command's first request", () => {
  const listTwice = runner.run<Mode>(async (_args, formspree) => {
    await formspree.listProjects();
    const listed = await formspree.listProjects();
    return { json: () => listed, text: () => {} };
  });

  const listThenGet = runner.run<Mode>(async (_args, formspree) => {
    await formspree.listProjects();
    const found = await formspree.getProject('proj_2pn3r0jq7zz0t');
    return { json: () => found, text: () => {} };
  });

  const getIfThere = runner.run<Mode>(async (_args, formspree) => {
    const found = await optional(formspree.getProject('proj_2pn3r0jq7zz0t'));
    return { json: () => found, text: () => {} };
  });

  let fake: FakeFormspree;
  let offer: MockInstance<typeof login.offer>;

  beforeEach(() => {
    fake = fakeFormspree();
    offer = vi.spyOn(login, 'offer').mockResolvedValue(true);
    setTTY(true);
  });

  it('names the endpoint on stderr once, however many requests follow', async () => {
    vi.stubEnv('FORMSPREE_API_URL', 'https://review.formspree.io');

    await listTwice({});

    const notes = output(console.error)
      .split('\n')
      .filter((line) => line.includes('FORMSPREE_API_URL'));
    expect(notes).toEqual([
      'Using https://review.formspree.io (FORMSPREE_API_URL)',
    ]);
    expect(output(console.log)).toBe('');
  });

  it('names no endpoint for formspree.io', async () => {
    await listTwice({});

    expect(output(console.error)).not.toContain('FORMSPREE_API_URL');
  });

  it('makes the login offer when it finds no login, then sends the request again', async () => {
    const missing = new LoginRequired();
    fake.fail('listProjects', missing);

    await listProjects({});

    expect(offer).toHaveBeenCalledExactlyOnceWith(missing, ENDPOINT);
    expect(fake.sent('listProjects')).toHaveLength(2);
    expect(process.exitCode).toBeUndefined();
  });

  it('sends the request again only once', async () => {
    fake.fail('listProjects', new LoginRequired(), { times: 2 });

    await listProjects({});

    expect(offer).toHaveBeenCalledOnce();
    expect(fake.sent('listProjects')).toHaveLength(2);
    expect(process.exitCode).toBe(4);
  });

  it('makes the offer on the first request only', async () => {
    fake.fail('getProject', new LoginRequired());

    await listThenGet({});

    expect(offer).not.toHaveBeenCalled();
    expect(fake.sent('getProject')).toHaveLength(1);
    expect(process.exitCode).toBe(4);
  });

  it('leaves what every object has, such as valueOf, out of the first request', async () => {
    const missing = new LoginRequired();
    fake.fail('listProjects', missing);
    const inspectThenList = runner.run<Mode>(async (_args, formspree) => {
      formspree.valueOf();
      const listed = await formspree.listProjects();
      return { json: () => listed, text: () => {} };
    });

    await inspectThenList({});

    expect(offer).toHaveBeenCalledExactlyOnceWith(missing, ENDPOINT);
    expect(fake.sent('listProjects')).toHaveLength(2);
    expect(process.exitCode).toBeUndefined();
  });

  it('makes the offer for a request the command could do without', async () => {
    fake.fail('getProject', new LoginRequired());

    await getIfThere({});

    expect(offer).toHaveBeenCalledOnce();
    expect(fake.sent('getProject')).toHaveLength(2);
  });

  it('ends the command when the offer is turned down', async () => {
    fake.fail('getProject', new LoginRequired());
    offer.mockRejectedValue(new Failed(notLoggedIn('Not logged in')));

    await getIfThere({});

    expect(fake.sent('getProject')).toHaveLength(1);
    expect(output(console.error)).toContain('formspree login');
    expect(process.exitCode).toBe(4);
  });

  it('passes the failure on when the offer finds no way to log in', async () => {
    fake.fail('listProjects', new LoginRequired());
    offer.mockResolvedValue(false);

    await listProjects({});

    expect(fake.sent('listProjects')).toHaveLength(1);
    expect(output(console.error)).toContain('formspree login');
    expect(process.exitCode).toBe(4);
  });

  it('makes no offer for an API key the server refuses', async () => {
    fake.fail('listProjects', new InvalidKey('This API key was revoked.'));

    await listProjects({ key: 'fsk_revoked' });

    expect(offer).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(4);
  });
});

describe('a login offer on the HTTP adapter', () => {
  it('sends the request again with the new login', async () => {
    setTTY(true);
    vi.spyOn(login, 'offer').mockImplementation(async () => {
      storeLogin(credentialsFile);
      return true;
    });
    answer(200, { projects: [] });

    await listProjects({});

    expect(requests()).toEqual([
      { method: 'get', url: `${ENDPOINT}/api/v1/projects` },
    ]);
    expect(headers().Authorization).toBe('Bearer fso_access_0');
    expect(process.exitCode).toBeUndefined();
  });

  it('sends the request again with a new login when the stored one has expired', async () => {
    setTTY(true);
    storeLogin(credentialsFile);
    request.mockImplementation((config) =>
      config.headers.Authorization === 'Bearer fso_access_0'
        ? response(401, problem(401, 'Token expired.'))
        : response(200, { projects: [] }),
    );
    post.mockImplementation(() => oauthError('invalid_grant'));
    const reasons: string[] = [];
    // Stores the new login as a real login does: under the lock that the
    // failed refresh took.
    vi.spyOn(login, 'offer').mockImplementation(async (error) => {
      reasons.push(error.message);
      await credentials.update(ENDPOINT, () => ({
        client_id: 'cli-client',
        access_token: 'fso_access_1',
        refresh_token: 'fso_refresh_1',
        expires_at: Date.now() + 60 * 60 * 1000,
        scope: 'projects:write',
      }));
      return true;
    });

    await listProjects({});

    expect(reasons).toEqual(['Your login has expired or was revoked']);
    expect(headers(requests().length - 1).Authorization).toBe(
      'Bearer fso_access_1',
    );
    expect(process.exitCode).toBeUndefined();
  });
});
