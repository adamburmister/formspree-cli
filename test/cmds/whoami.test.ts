import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import {
  useTempConfigDir,
  parseCall,
  tokenResponse,
  response,
  output,
  type Reply,
  post,
} from '../helpers/oauth.ts';
import fs from 'node:fs';
import { command as cmd } from '../../src/cmds/whoami.ts';
import { runLine } from '../helpers/runner.ts';
import { request, type SentRequest } from '../helpers/http.ts';
import type { Credentials } from '../../src/credentials.ts';
import { plainLayout } from '../helpers/terminal.ts';

vi.mock('axios');

const ENDPOINT = 'https://formspree.io';
const HOUR = 60 * 60 * 1000;

let credentialsFile: string;

const store = (entry: Partial<Credentials>): void => {
  fs.writeFileSync(
    credentialsFile,
    JSON.stringify({
      [ENDPOINT]: {
        client_id: 'cli-client',
        access_token: 'fso_access_0',
        refresh_token: 'fso_refresh_0',
        expires_at: Date.now() + HOUR,
        scope: 'projects:write',
        ...entry,
      },
    }),
    { mode: 0o600 },
  );
};

const stored = () =>
  JSON.parse(fs.readFileSync(credentialsFile, 'utf8'))[ENDPOINT];

const accounts = response(200, {
  accounts: [
    { id: 1, name: 'Personal', kind: 'personal' },
    { id: 2, name: 'API Keys Team', kind: 'team' },
  ],
});

// Answers /api/v1 with `api` for a bearer in `valid`, else with a 401.
const serveApi = (
  valid: string[],
  api: (config: SentRequest) => Promise<Reply> = () => accounts,
): void => {
  request.mockImplementation((config) => {
    const bearer = config.headers.Authorization?.replace('Bearer ', '') ?? '';
    return valid.includes(bearer) ? api(config) : response(401, {});
  });
};

const bearers = () =>
  request.mock.calls.map(([config]) => config.headers.Authorization);

const refreshes = () => post.mock.calls.map(parseCall);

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
  request.mockReset();
  post.mockReset();
  process.exitCode = undefined;
});

it('lists the accounts the stored token covers', async () => {
  store({});
  serveApi(['fso_access_0']);

  await runLine(cmd);

  const config = request.mock.calls[0]?.[0];
  expect(config?.method).toBe('get');
  expect(config?.url).toBe('https://formspree.io/api/v1/accounts');
  expect(bearers()).toEqual(['Bearer fso_access_0']);
  expect(post).not.toHaveBeenCalled();

  expect(output(console.log)).toContain('Personal');
  expect(output(console.log)).toContain('API Keys Team');
  expect(process.exitCode).toBeUndefined();
});

it('prints the server, the credential and the accounts as JSON with --json', async () => {
  store({});
  request.mockImplementation(() =>
    response(200, {
      accounts: [{ id: 'acct_1', name: 'Acme', kind: 'team' }],
    }),
  );

  await runLine(cmd, '--json');

  expect(JSON.parse(output(console.log))).toEqual({
    endpoint: 'https://formspree.io',
    credential: { kind: 'login' },
    accounts: [{ id: 'acct_1', name: 'Acme', kind: 'team' }],
  });
  expect(process.exitCode).toBeUndefined();
});

it('says an API key is in use with --json', async () => {
  request.mockImplementation(() => response(200, { accounts: [] }));

  await runLine(cmd, '--key fsk_test --json');

  expect(JSON.parse(output(console.log)).credential).toEqual({
    kind: 'api_key',
  });
});

// The list of accounts says what the credential can do: its scopes, and
// the one project or form that an API key is limited to.
describe('what the credential can do', () => {
  const limited = {
    scopes: ['projects:read', 'project.forms:write'],
    project_id: 'proj_2pn3r0jq7zz0t',
    form_id: null,
  };
  const answer = (credential: object) => () =>
    response(200, {
      accounts: [{ id: 'acct_1', name: 'Acme', kind: 'team' }],
      credential,
    });

  it('is printed with --json, beside the kind of credential', async () => {
    request.mockImplementation(answer(limited));

    await runLine(cmd, '--key fsk_test --json');

    expect(JSON.parse(output(console.log))).toEqual({
      endpoint: 'https://formspree.io',
      credential: { kind: 'api_key', ...limited },
      accounts: [{ id: 'acct_1', name: 'Acme', kind: 'team' }],
    });
  });

  it('is shown under the accounts: the scopes, and the one project of a limited key', async () => {
    request.mockImplementation(answer(limited));

    await runLine(cmd, '--key fsk_test');

    const lines = output(console.log).split('\n');
    expect(lines.indexOf('  Acme (team, acct_1)')).toBeGreaterThan(-1);
    expect(lines).toContain(
      '  Scopes              projects:read, project.forms:write',
    );
    expect(lines).toContain('  Limited to project  proj_2pn3r0jq7zz0t');
    expect(output(console.log)).not.toContain('Limited to form');
  });

  it('names the one form of a key that is limited to a form', async () => {
    request.mockImplementation(
      answer({ ...limited, project_id: null, form_id: 'form_2pn3z4prqzza1' }),
    );

    await runLine(cmd, '--key fsk_test');

    expect(output(console.log)).toContain(
      'Limited to form  form_2pn3z4prqzza1',
    );
    expect(output(console.log)).not.toContain('Limited to project');
  });

  it('shows only the scopes of a credential with no limit', async () => {
    store({});
    request.mockImplementation(
      answer({ scopes: ['projects:write'], project_id: null, form_id: null }),
    );

    await runLine(cmd);

    expect(output(console.log)).toContain('Scopes  projects:write');
    expect(output(console.log)).not.toContain('Limited to');
  });

  it('shows nothing of it when the server does not say', async () => {
    store({});
    serveApi(['fso_access_0']);

    await runLine(cmd);

    expect(output(console.log)).not.toContain('Scopes');
  });
});

it('says there is no login as JSON with --json, and exits with 4', async () => {
  await runLine(cmd, '--json');

  const printed = JSON.parse(output(console.log));
  expect(printed.error.code).toBe('NOT_LOGGED_IN');
  expect(printed.next_steps[0].command).toBe('formspree login --json');
  expect(console.error).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(4);
});

it('asks to log in when there is no stored token', async () => {
  await runLine(cmd);

  expect(request).not.toHaveBeenCalled();
  expect(output(console.error)).toContain('Not logged in');
  expect(output(console.error)).toContain('formspree login');
  expect(process.exitCode).toBe(4);
});

it('refreshes an expired token first and saves the rotated pair', async () => {
  store({ expires_at: Date.now() - 1000 });
  serveApi(['fso_access_1']);
  post.mockImplementation(() => tokenResponse('1'));

  await runLine(cmd);

  expect(refreshes()).toEqual([
    {
      url: 'https://formspree.io/oauth/tokens',
      params: {
        grant_type: 'refresh_token',
        refresh_token: 'fso_refresh_0',
        client_id: 'cli-client',
      },
      headers: expect.any(Object),
    },
  ]);
  expect(bearers()).toEqual(['Bearer fso_access_1']);

  expect(stored()).toMatchObject({
    client_id: 'cli-client',
    access_token: 'fso_access_1',
    refresh_token: 'fso_refresh_1',
  });
  expect(stored().expires_at).toBeGreaterThan(Date.now() + 29 * 24 * HOUR);
  expect(fs.statSync(credentialsFile).mode & 0o777).toBe(0o600);
  expect(output(console.log)).toContain('Personal');
});

it('names a personal account that has no name', async () => {
  store({});
  serveApi(['fso_access_0'], () =>
    response(200, {
      accounts: [{ id: 'abc123', name: null, kind: 'personal' }],
    }),
  );

  await runLine(cmd);

  expect(output(console.log)).toContain('Personal account (personal, abc123)');
  expect(output(console.log)).not.toContain('null');
});

describe('with an API key', () => {
  afterEach(() => {
    delete process.env.FORMSPREE_API_KEY;
  });

  it('uses FORMSPREE_API_KEY instead of the stored login', async () => {
    store({ expires_at: Date.now() - 1000 });
    const before = stored();
    process.env.FORMSPREE_API_KEY = 'fsk_from_env';
    serveApi(['fsk_from_env']);

    await runLine(cmd);

    expect(bearers()).toEqual(['Bearer fsk_from_env']);
    expect(post).not.toHaveBeenCalled();
    expect(stored()).toEqual(before);
    expect(output(console.log)).toContain('API key');
    expect(output(console.log)).toContain('Personal');
    expect(process.exitCode).toBeUndefined();
  });

  it('prefers --key over FORMSPREE_API_KEY', async () => {
    process.env.FORMSPREE_API_KEY = 'fsk_from_env';
    serveApi(['fsk_from_flag']);

    await runLine(cmd, '--key fsk_from_flag');

    expect(bearers()).toEqual(['Bearer fsk_from_flag']);
    expect(output(console.log)).toContain('Personal');
    expect(process.exitCode).toBeUndefined();
  });

  it('works without a stored login', async () => {
    serveApi(['fsk_from_flag']);

    await runLine(cmd, '--key fsk_from_flag');

    expect(bearers()).toEqual(['Bearer fsk_from_flag']);
    expect(fs.existsSync(credentialsFile)).toBe(false);
    expect(process.exitCode).toBeUndefined();
  });

  it('reports a rejected key without suggesting a login', async () => {
    store({});
    const before = stored();
    request.mockImplementation(() =>
      response(401, { status: 401, detail: 'This API key was revoked.' }),
    );

    await runLine(cmd, '--key fsk_revoked');

    expect(bearers()).toEqual(['Bearer fsk_revoked']);
    expect(post).not.toHaveBeenCalled();
    expect(output(console.error)).toContain('This API key was revoked.');
    expect(output(console.error)).not.toContain('formspree login');
    expect(output(console.error)).toContain('FORMSPREE_API_KEY');
    expect(stored()).toEqual(before);
    expect(process.exitCode).toBe(4);
  });
});

it('uses FORMSPREE_API_URL and says so on stderr', async () => {
  fs.writeFileSync(
    credentialsFile,
    JSON.stringify({
      'https://review.formspree.io': {
        client_id: 'cli-client',
        access_token: 'fso_access_0',
        refresh_token: 'fso_refresh_0',
        expires_at: Date.now() + HOUR,
        scope: 'projects:write',
      },
    }),
  );
  process.env.FORMSPREE_API_URL = 'https://review.formspree.io';
  serveApi(['fso_access_0']);

  try {
    await runLine(cmd);
  } finally {
    delete process.env.FORMSPREE_API_URL;
  }

  const config = request.mock.calls[0]?.[0];
  expect(config?.url).toBe('https://review.formspree.io/api/v1/accounts');
  expect(output(console.error)).toContain(
    'Using https://review.formspree.io (FORMSPREE_API_URL)',
  );
  expect(output(console.log)).not.toContain('FORMSPREE_API_URL');
  expect(process.exitCode).toBeUndefined();
});

it('takes no --endpoint flag', async () => {
  store({});
  serveApi(['fso_access_0']);

  await expect(
    runLine(cmd, '--endpoint https://review.formspree.io'),
  ).rejects.toThrow('Unknown argument: endpoint');

  expect(request).not.toHaveBeenCalled();
});

describe('the login hint', () => {
  const hint = () =>
    output(console.error)
      .split('\n')
      .find((line) => line.includes('formspree login'))
      ?.trim();

  afterEach(() => {
    delete process.env.FORMSPREE_API_URL;
  });

  it('is plain formspree login on the default endpoint', async () => {
    await runLine(cmd);

    expect(hint()).toBe('formspree login');
  });

  it('is plain formspree login when FORMSPREE_API_URL picked the endpoint', async () => {
    process.env.FORMSPREE_API_URL = 'https://review.formspree.io';

    await runLine(cmd);

    expect(hint()).toBe('formspree login');
  });
});
