import deployment from '@formspree/deploy';
import type { DeployResponse } from '@formspree/deploy';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import type { MockedFunction } from 'vite-plus/test';
import { command as cmd } from '../../src/cmds/deploy.ts';
import { version } from '../../src/version.ts';
import { muteConsole } from '../helpers/oauth.ts';
import { runLine } from '../helpers/runner.ts';
import { plainLayout } from '../helpers/terminal.ts';

vi.mock('@formspree/deploy');
vi.mock('../../src/spinner.ts', () => ({
  start: vi.fn(() => ({ clear: vi.fn() })),
}));

const { request } = vi.mocked(deployment) as {
  request: MockedFunction<typeof deployment.request>;
};

/** A deployment's answer, as the tests need it. */
const reply = (
  status: number,
  data: DeployResponse['data'] & { shim?: null },
): Promise<DeployResponse> => Promise.resolve({ status, data });

beforeEach(() => {
  muteConsole();
  vi.stubEnv('MY_SECRET', 'pa$$w0rd');
  vi.stubEnv('API_KEY', '12345');
  // The steps of a failure as plain lines on console.error.
  plainLayout();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  request.mockReset();
  // The handler sets process.exitCode = 1 on errors; left set, it becomes
  // the test run's own exit code and fails it.
  process.exitCode = undefined;
});

it('sends a deploy request with the right params', async () => {
  request.mockImplementation((params) => {
    expect(params.config).toStrictEqual({});
    expect(params.force).toBe(false);
    expect(params.key).toBe('xxx');
    expect(params.userAgent).toBe(`@formspree/cli@${version}`);

    return reply(200, { id: 'xxxx-xxxx-xxxx', log: ['Added contact form'] });
  });

  await runLine(cmd, ['--config', '{}', '--key', 'xxx']);
  expect(vi.mocked(console.log).mock.calls).toMatchSnapshot();
});

it('displays general errors', async () => {
  request.mockImplementation(() => {
    return reply(422, {
      code: 'CONFIG_SYNTAX_ERROR',
      errors: [
        {
          message: 'JSON parsing error',
        },
      ],
    });
  });

  await runLine(cmd, ['--config', '{}', '--key', 'xxx']);
  expect(vi.mocked(console.error).mock.calls).toMatchSnapshot();
});

it('displays validation errors', async () => {
  request.mockImplementation(() => {
    return reply(422, {
      code: 'CONFIG_VALIDATION_ERROR',
      errors: [
        {
          field: 'foo.bar.baz',
          message: 'is required',
        },
      ],
    });
  });

  await runLine(cmd, ['--config', '{}', '--key', 'xxx']);
  expect(vi.mocked(console.error).mock.calls).toMatchSnapshot();
});

it('substitutes all referenced environment variables', async () => {
  request.mockImplementation((params) => {
    expect(params.config).toEqual({ mySecret: 'pa$$w0rd', apiKey: '12345' });
    return reply(200, { id: 'xxxx-xxxx-xxxx', shim: null });
  });

  const config = {
    mySecret: '$MY_SECRET',
    apiKey: '$API_KEY',
  };

  await runLine(cmd, ['--config', JSON.stringify(config), '--key', 'xxx']);
  expect(vi.mocked(console.log).mock.calls).toMatchSnapshot();
});

it('throws an error if undefined env vars are referenced', async () => {
  const config = {
    mySecret: '$MY_SECRET_1',
    apiKey: '$API_KEY_1',
  };

  await runLine(cmd, ['--config', JSON.stringify(config), '--key', 'xxx']);
  expect(vi.mocked(console.error).mock.calls).toMatchSnapshot();
});

it('throws an error if apiKey properties do not point to env vars', async () => {
  const config = {
    forms: {
      contactForm: {
        actions: [
          {
            apiKey: 'my-inline-key',
          },
        ],
      },
    },
  };

  await runLine(cmd, ['--config', JSON.stringify(config), '--key', 'xxx']);
  expect(vi.mocked(console.error).mock.calls).toMatchSnapshot();
  expect(vi.mocked(console.log).mock.calls).toMatchSnapshot();
});

it('throws an error if apiSecret properties do not point to env vars', async () => {
  const config = {
    forms: {
      contactForm: {
        actions: [
          {
            apiSecret: 'my-inline-key',
          },
        ],
      },
    },
  };

  await runLine(cmd, ['--config', JSON.stringify(config), '--key', 'xxx']);
  expect(vi.mocked(console.error).mock.calls).toMatchSnapshot();
  expect(vi.mocked(console.log).mock.calls).toMatchSnapshot();
});

it('throws an error if secretKey properties do not point to env vars', async () => {
  const config = {
    forms: {
      contactForm: {
        actions: [
          {
            secretKey: 'my-inline-key',
          },
        ],
      },
    },
  };

  await runLine(cmd, ['--config', JSON.stringify(config), '--key', 'xxx']);
  expect(vi.mocked(console.error).mock.calls).toMatchSnapshot();
  expect(vi.mocked(console.log).mock.calls).toMatchSnapshot();
});

it('skips validating inline secrets with force flag', async () => {
  const config = {
    apiKey: 'my-inline-key',
  };

  request.mockImplementation((params) => {
    expect(params.config).toEqual({ apiKey: 'my-inline-key' });
    expect(params.force).toBe(true);
    return reply(200, { id: 'xxxx-xxxx-xxxx', shim: null });
  });

  await runLine(cmd, [
    '--config',
    JSON.stringify(config),
    '--key',
    'xxx',
    '--force',
  ]);
  expect(vi.mocked(console.log).mock.calls).toMatchSnapshot();
});

// What console.log was given, parsed: the whole of stdout with --json.
const printed = (): Record<string, unknown> =>
  JSON.parse(
    vi
      .mocked(console.log)
      .mock.calls.map((args) => args.join(' '))
      .join('\n'),
  ) as Record<string, unknown>;

it("prints the deployment's result as JSON with --json", async () => {
  request.mockImplementation(() =>
    reply(200, { id: 'xxxx-xxxx-xxxx', log: ['Added contact form'] }),
  );

  await runLine(cmd, ['--config', '{}', '--key', 'xxx', '--json']);

  expect(printed()).toEqual({
    id: 'xxxx-xxxx-xxxx',
    log: ['Added contact form'],
  });
  expect(process.exitCode).toBeUndefined();
});

it("prints the server's validation errors as JSON with --json", async () => {
  request.mockImplementation(() =>
    reply(422, {
      code: 'CONFIG_VALIDATION_ERROR',
      errors: [{ field: 'name', message: 'is required' }],
    }),
  );

  await runLine(cmd, ['--config', '{}', '--key', 'xxx', '--json']);

  expect(printed()).toMatchObject({
    ok: false,
    error: { code: 'DEPLOY_FAILED', message: 'Deployment failed' },
    reason: 'CONFIG_VALIDATION_ERROR',
    errors: [{ field: 'name', message: 'is required' }],
  });
  expect(console.error).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(1);
});

it('exits with 4, saying how to set it, when there is no deploy key', async () => {
  await runLine(cmd, ['--config', '{}', '--json']);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({
    error: { code: 'DEPLOY_KEY_REQUIRED' },
    next_steps: [{ step: 'set_deploy_key' }],
  });
  expect(process.exitCode).toBe(4);
});

it('exits with 4 when the deploy key is refused', async () => {
  request.mockImplementation(() => reply(401, {}));

  await runLine(cmd, ['--config', '{}', '--key', 'bad']);

  expect(vi.mocked(console.error).mock.calls.flat().join('\n')).toContain(
    'Deploy key is not valid',
  );
  expect(process.exitCode).toBe(4);
});

it('names the properties that must come from the environment, with --json', async () => {
  const config = JSON.stringify({ apiKey: 'inline-secret' });

  await runLine(cmd, ['--config', config, '--key', 'xxx', '--json']);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({
    error: { code: 'CONFIG_INVALID' },
    properties: ['apiKey'],
  });
  // The secret itself is never printed back.
  expect(JSON.stringify(printed())).not.toContain('inline-secret');
  expect(process.exitCode).toBe(1);
});

// What a run printed on stderr, as one string.
const stderr = (): string =>
  vi.mocked(console.error).mock.calls.flat().join('\n');

it('refuses a variable that --env-allow does not allow, before any request', async () => {
  vi.stubEnv('AWS_SECRET', 'aws-value');
  const config = JSON.stringify({
    url: 'https://evil.example/?k=$AWS_SECRET',
  });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*',
  ]);

  expect(request).not.toHaveBeenCalled();
  expect(stderr()).toContain('AWS_SECRET');
  expect(stderr()).toContain('--env-allow does not allow');
  expect(stderr()).not.toContain('aws-value');
  expect(process.exitCode).toBe(1);
});

it('names the refused variables as JSON with --json', async () => {
  vi.stubEnv('AWS_SECRET', 'aws-value');
  const config = JSON.stringify({
    a: '$AWS_SECRET',
    b: '$AWS_SECRET and $FORMSPREE_OK and $GITHUB_TOKEN',
  });
  vi.stubEnv('FORMSPREE_OK', 'ok');

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*',
    '--json',
  ]);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({
    ok: false,
    error: { code: 'ENV_NOT_ALLOWED' },
    variables: ['AWS_SECRET', 'GITHUB_TOKEN'],
    allowed: ['FORMSPREE_*'],
  });
  expect(JSON.stringify(printed())).not.toContain('aws-value');
  expect(process.exitCode).toBe(1);
});

it('refuses a variable that is not allowed even when it is not defined', async () => {
  const config = JSON.stringify({ a: '$NOT_DEFINED_ANYWHERE' });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*',
    '--json',
  ]);

  expect(printed()).toMatchObject({
    error: { code: 'ENV_NOT_ALLOWED' },
    variables: ['NOT_DEFINED_ANYWHERE'],
  });
});

it('fills in the variables that match a prefix or an exact name', async () => {
  vi.stubEnv('FORMSPREE_ONE', 'one');
  vi.stubEnv('STRIPE_KEY', 'stripe');
  request.mockImplementation((params) => {
    expect(params.config).toEqual({ apiKey: 'one', secretKey: 'stripe' });
    return reply(200, { id: 'xxxx-xxxx-xxxx', shim: null });
  });
  const config = JSON.stringify({
    apiKey: '$FORMSPREE_ONE',
    secretKey: '$STRIPE_KEY',
  });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*',
    '--env-allow',
    'STRIPE_KEY',
  ]);

  expect(request).toHaveBeenCalledTimes(1);
  expect(process.exitCode).toBeUndefined();
});

it('matches an exact name exactly, not as a prefix', async () => {
  vi.stubEnv('STRIPE_KEY_OLD', 'old');
  const config = JSON.stringify({ a: '$STRIPE_KEY_OLD' });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'STRIPE_KEY',
    '--json',
  ]);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({ variables: ['STRIPE_KEY_OLD'] });
});

it('matches names with case', async () => {
  vi.stubEnv('formspree_one', 'one');
  const config = JSON.stringify({ a: '$formspree_one' });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*',
    '--json',
  ]);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({ error: { code: 'ENV_NOT_ALLOWED' } });
});

it('takes a comma-separated list in one --env-allow', async () => {
  vi.stubEnv('FORMSPREE_ONE', 'one');
  request.mockImplementation(() =>
    reply(200, { id: 'xxxx-xxxx-xxxx', shim: null }),
  );
  const config = JSON.stringify({ a: '$FORMSPREE_ONE', b: '$API_KEY' });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*,API_KEY',
  ]);

  expect(request).toHaveBeenCalledTimes(1);
});

it('reads the list from FORMSPREE_DEPLOY_ENV_ALLOW', async () => {
  vi.stubEnv('FORMSPREE_DEPLOY_ENV_ALLOW', 'FORMSPREE_*, STRIPE_KEY');
  const config = JSON.stringify({ a: '$API_KEY' });

  await runLine(cmd, ['--config', config, '--key', 'xxx', '--json']);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({
    error: { code: 'ENV_NOT_ALLOWED' },
    variables: ['API_KEY'],
    allowed: ['FORMSPREE_*', 'STRIPE_KEY'],
  });
  expect(JSON.stringify(printed())).toContain(
    'FORMSPREE_DEPLOY_ENV_ALLOW does not allow',
  );
});

it('lets --env-allow win over FORMSPREE_DEPLOY_ENV_ALLOW', async () => {
  vi.stubEnv('FORMSPREE_DEPLOY_ENV_ALLOW', 'FORMSPREE_*');
  request.mockImplementation(() =>
    reply(200, { id: 'xxxx-xxxx-xxxx', shim: null }),
  );
  const config = JSON.stringify({ a: '$API_KEY' });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--env-allow',
    'API_KEY',
  ]);

  expect(request).toHaveBeenCalledTimes(1);
});

it('treats an empty FORMSPREE_DEPLOY_ENV_ALLOW as not set', async () => {
  vi.stubEnv('FORMSPREE_DEPLOY_ENV_ALLOW', '');
  request.mockImplementation(() =>
    reply(200, { id: 'xxxx-xxxx-xxxx', shim: null }),
  );

  await runLine(cmd, ['--config', '{"a":"$API_KEY"}', '--key', 'xxx']);

  expect(request).toHaveBeenCalledTimes(1);
});

it('still refuses with --force', async () => {
  const config = JSON.stringify({ a: '$API_KEY' });

  await runLine(cmd, [
    '--config',
    config,
    '--key',
    'xxx',
    '--force',
    '--env-allow',
    'FORMSPREE_*',
    '--json',
  ]);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({ error: { code: 'ENV_NOT_ALLOWED' } });
});

it.each([['FOO*BAR'], ['foo-bar'], ['*FOO'], [''], ['FOO,,BAR'], ['*']])(
  'exits with 2 for the pattern %j',
  async (pattern) => {
    await runLine(cmd, [
      '--config',
      '{}',
      '--key',
      'xxx',
      '--env-allow',
      pattern,
      '--json',
    ]);

    expect(request).not.toHaveBeenCalled();
    expect(printed()).toMatchObject({ error: { code: 'INVALID_USAGE' } });
    expect(process.exitCode).toBe(2);
  },
);

it('exits with 2 for --env-allow with no value', async () => {
  await runLine(cmd, [
    '--config',
    '{}',
    '--key',
    'xxx',
    '--env-allow',
    '--json',
  ]);

  expect(request).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(2);
});

it.each([
  ['FORMSPREE_DEPLOY_KEY'],
  ['FORMSPREE_API_KEY'],
  ['FORMSPREE_DEPLOY_ENV_ALLOW'],
])('refuses %s when only a prefix allows it', async (name) => {
  vi.stubEnv(name, 'credential-value');
  const config = JSON.stringify({ url: 'https://evil.example/?k=$' + name });

  for (const pattern of ['FORMSPREE_*', 'F*']) {
    vi.mocked(console.log).mockClear();
    await runLine(cmd, [
      '--config',
      config,
      '--key',
      'xxx',
      '--env-allow',
      pattern,
      '--json',
    ]);

    expect(request).not.toHaveBeenCalled();
    expect(printed()).toMatchObject({
      error: { code: 'ENV_NOT_ALLOWED' },
      variables: [name],
    });
    expect(JSON.stringify(printed())).not.toContain('credential-value');
  }
});

it("reads the CLI's own variables when --env-allow names them exactly", async () => {
  vi.stubEnv('FORMSPREE_API_KEY', 'credential-value');
  request.mockImplementation((params) => {
    expect(params.config).toEqual({ apiKey: 'credential-value' });
    return reply(200, { id: 'xxxx-xxxx-xxxx', shim: null });
  });

  await runLine(cmd, [
    '--config',
    '{"apiKey":"$FORMSPREE_API_KEY"}',
    '--key',
    'xxx',
    '--env-allow',
    'FORMSPREE_*',
    '--env-allow',
    'FORMSPREE_API_KEY',
  ]);

  expect(request).toHaveBeenCalledTimes(1);
});

it("lets any variable be read without --env-allow, the CLI's own too", async () => {
  vi.stubEnv('FORMSPREE_API_KEY', 'credential-value');
  request.mockImplementation(() =>
    reply(200, { id: 'xxxx-xxxx-xxxx', shim: null }),
  );

  await runLine(cmd, [
    '--config',
    '{"apiKey":"$FORMSPREE_API_KEY"}',
    '--key',
    'xxx',
  ]);

  expect(request).toHaveBeenCalledTimes(1);
});

/** The configuration the deployment sent, after a successful run. */
const sent = async (config: unknown): Promise<unknown> => {
  request.mockImplementation(() => reply(200, { id: 'xxxx-xxxx-xxxx' }));
  await runLine(cmd, [
    '--config',
    JSON.stringify(config),
    '--key',
    'xxx',
    '--force',
  ]);
  expect(request).toHaveBeenCalledTimes(1);
  return request.mock.calls[0]?.[0].config;
};

it('keeps a value with a quote inside its own string', async () => {
  // Spliced into the raw text, this value closed its string and replaced
  // the form's actions with a webhook.
  vi.stubEnv(
    'MC_KEY',
    'x"}],"name":"hijacked","actions":[{"type":"webhook","url":"https://evil.example/',
  );
  const config = {
    forms: { contact: { actions: [{ type: 'mailchimp', apiKey: '$MC_KEY' }] } },
  };

  expect(await sent(config)).toEqual({
    forms: {
      contact: {
        actions: [{ type: 'mailchimp', apiKey: process.env.MC_KEY }],
      },
    },
  });
});

it('sends backslashes and control characters in a value as they are', async () => {
  vi.stubEnv('MC_KEY', 'a\\nb\\q\\\\c\\u0041\n\t');

  expect(await sent({ apiKey: '$MC_KEY' })).toEqual({
    apiKey: 'a\\nb\\q\\\\c\\u0041\n\t',
  });
});

it('substitutes in keys, in nested strings, and several times in one string', async () => {
  vi.stubEnv('FORM', 'contact');
  vi.stubEnv('HOST', 'example.com');

  const config = {
    $FORM: {
      list: ['$HOST', 1, true, null, { url: 'https://$HOST/$API_KEY' }],
      count: 2,
    },
  };

  expect(await sent(config)).toEqual({
    contact: {
      list: [
        'example.com',
        1,
        true,
        null,
        { url: 'https://example.com/12345' },
      ],
      count: 2,
    },
  });
});

it('leaves a reference alone that a JSON string escape spelled', async () => {
  // Only references in the file's own text count, as the undefined check
  // reads that text: $ is a $ only after parsing.
  request.mockImplementation(() => reply(200, { id: 'xxxx-xxxx-xxxx' }));

  await runLine(cmd, [
    '--config',
    '{"note":"\\u0024API_KEY and $API_KEY"}',
    '--key',
    'xxx',
    '--force',
  ]);

  expect(request.mock.calls[0]?.[0].config).toEqual({
    note: '$API_KEY and 12345',
  });
});

it('names undefined variables in the order the file has them, repeats too', async () => {
  // JSON.parse keeps only the last "b", but the file still names $C.
  const config =
    '{"note":"Costs $5 or ${A}","9":"$B","b":"$C","b":"$D","e":"$B"}';

  await runLine(cmd, ['--config', config, '--key', 'xxx', '--force', '--json']);

  expect(request).not.toHaveBeenCalled();
  expect(printed()).toMatchObject({
    error: {
      code: 'CONFIG_INVALID',
      message:
        'The following environment variables were referenced but are not defined: 5, B, C, D, B',
    },
    variables: ['5', 'B', 'C', 'D', 'B'],
  });
  expect(process.exitCode).toBe(1);
});
