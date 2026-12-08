/**
 * Runs the CLI in a matrix of invocations that need no network, and prints
 * the stdout, the stderr and the exit code of each. A local stub server
 * answers the API and deploy requests. Save the output, change the code,
 * run it again and diff the two:
 *
 *   node scripts/outcome-matrix.ts > before.txt
 *   node scripts/outcome-matrix.ts > after.txt
 *   diff before.txt after.txt
 *
 * Each case runs in up to four modes: piped (stdin and stdout are not a
 * terminal), with --json, with CLAUDECODE=1, and in a pseudo-terminal
 * through script(1). In the pseudo-terminal, stdout and stderr are one
 * stream.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const CLI = path.resolve(import.meta.dirname, '../src/cli.ts');

type Mode = 'piped' | 'json' | 'agent' | 'pty';
const MODES: readonly Mode[] = ['piped', 'json', 'agent', 'pty'];

interface Case {
  name: string;
  argv: readonly string[];
  /** Point FORMSPREE_API_URL at the stub. */
  api?: boolean;
  env?: Record<string, string>;
  /** Files to write in the working directory first. */
  files?: Record<string, string>;
  /** The modes to leave out: those that prompt or animate a spinner. */
  skip?: readonly Mode[];
}

const problem = (
  status: number,
  detail: string,
  more: Record<string, unknown> = {},
) => ({
  type: `https://formspree.io/problems/${status}`,
  title: http.STATUS_CODES[status],
  status,
  detail,
  ...more,
});

/** The API, as far as the cases need it. */
const answer = (
  method: string,
  url: string,
  auth: string | undefined,
  body: string,
): [number, unknown] => {
  if (url.startsWith('/api/0/deployments')) {
    const key = auth?.replace(/^Bearer /, '');
    if (key === 'good') {
      return [200, { id: 'dep_1', log: ['Created form contact'] }];
    }
    if (key === 'invalid-config') {
      return [
        422,
        {
          code: 'CONFIG_VALIDATION_ERROR',
          errors: [{ field: 'forms.contact.name', message: 'is required' }],
        },
      ];
    }
    if (key === 'forbidden') return [403, { error: 'Forbidden' }];
    if (key === 'boom') return [500, 'oops'];
    return [401, { error: 'Unauthorized' }];
  }

  if (auth === 'Bearer bad') {
    return [401, problem(401, 'The API key is not valid')];
  }
  const route = `${method} ${url.replace(/\?.*/, '')}`;
  switch (route) {
    case 'GET /api/v1/forms/form_missing':
      return [
        404,
        problem(404, 'No form has that id', {
          next_steps: [
            {
              step: 'list_forms',
              title: 'List forms',
              actor: 'agent',
              detail: 'List the forms to find the right id.',
            },
          ],
        }),
      ];
    case 'GET /api/v1/forms/form_500':
      return [500, 'oops'];
    case 'DELETE /api/v1/forms/form_1':
      return [204, ''];
    case 'DELETE /api/v1/forms/form_missing':
      return [404, problem(404, 'No form has that id')];
    case 'POST /api/v1/forms/form_1/validate':
      return body.includes('email')
        ? [200, { valid: true, errors: [] }]
        : [
            200,
            {
              valid: false,
              errors: [{ field: 'email', message: 'is required' }],
            },
          ];
    case 'POST /api/v1/forms':
      return [
        422,
        problem(422, 'The form is not valid', {
          errors: [{ path: 'email', message: 'is not an email address' }],
          next_steps: [
            {
              step: 'verify_email',
              title: 'Verify your email',
              actor: 'user',
              detail: 'Open the link we sent you.',
              url: 'https://formspree.io/account',
            },
          ],
        }),
      ];
    case 'GET /api/v1/projects/proj_nolink':
      return [
        200,
        {
          project: {
            id: 'proj_nolink',
            account_id: 'acct_1',
            kind: 'cli',
            name: 'No link',
            links: {},
          },
        },
      ];
    case 'GET /api/v1/exports/exp_done':
      return [
        200,
        {
          export: {
            id: 'exp_done',
            status: 'completed',
            format: 'csv',
            url: 'https://files.example/exp_done.csv',
          },
        },
      ];
    case 'GET /api/v1/exports/exp_failed':
      return [
        200,
        { export: { id: 'exp_failed', status: 'error', format: 'csv' } },
      ];
  }
  return [404, problem(404, `No route for ${route}`)];
};

const listen = async (): Promise<string> => {
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const [status, data] = answer(
        request.method ?? 'GET',
        request.url ?? '/',
        request.headers.authorization,
        body,
      );
      const text = typeof data === 'string' ? data : JSON.stringify(data);
      response.writeHead(status, {
        'Content-Type':
          typeof data === 'string' ? 'text/plain' : 'application/json',
      });
      response.end(status === 204 ? undefined : text);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  server.unref();
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const SENSITIVE = JSON.stringify({ forms: {}, apiKey: 'plain' });
const UNDEFINED_REF = JSON.stringify({
  forms: {},
  apiKey: '$NOT_SET_ANYWHERE',
});

const cases = (stub: string): Case[] => [
  // The command line.
  { name: 'no command', argv: [] },
  { name: 'group with no command', argv: ['forms'] },
  { name: 'unknown command', argv: ['frobnicate'] },
  { name: 'unknown option', argv: ['forms', 'list', '--bogus'] },
  { name: 'missing positional', argv: ['forms', 'get'] },
  { name: 'help for a command', argv: ['init', '--help'] },

  // Deletes refuse before any request.
  { name: 'forms delete, no id', argv: ['forms', 'delete'], api: true },
  {
    name: 'forms delete, no --yes',
    argv: ['forms', 'delete', 'form_1'],
    api: true,
    skip: ['pty'],
  },
  {
    name: 'projects delete, no --yes',
    argv: ['projects', 'delete', 'proj_1'],
    api: true,
    skip: ['pty'],
  },
  {
    name: 'submissions delete, no --yes',
    argv: ['submissions', 'delete', 'sub_1'],
    api: true,
    skip: ['pty'],
  },
  {
    name: 'forms delete --yes',
    argv: ['forms', 'delete', 'form_1', '--yes', '--key', 'good'],
    api: true,
  },
  {
    name: 'forms delete --yes, not found',
    argv: ['forms', 'delete', 'form_missing', '--yes', '--key', 'good'],
    api: true,
  },

  // Input the CLI refuses before any request.
  {
    name: 'validate, bad pair',
    argv: ['forms', 'validate', 'form_1', 'nopair'],
    api: true,
  },
  {
    name: 'create, unreadable --from',
    argv: ['forms', 'create', '--from', 'missing.json', '--key', 'good'],
    api: true,
  },
  {
    name: 'export, no form',
    argv: ['submissions', 'export', '--key', 'good'],
    api: true,
  },

  // Credentials.
  { name: 'list, not logged in', argv: ['forms', 'list'], api: true },
  {
    name: 'list, bad key',
    argv: ['forms', 'list', '--key', 'bad'],
    api: true,
  },
  {
    name: 'list, server down',
    argv: ['forms', 'list', '--key', 'good'],
    env: { FORMSPREE_API_URL: 'http://127.0.0.1:1' },
  },

  // What the API refuses.
  {
    name: 'get, not found with steps',
    argv: ['forms', 'get', 'form_missing', '--key', 'good'],
    api: true,
  },
  {
    name: 'get, 500 that is not JSON',
    argv: ['forms', 'get', 'form_500', '--key', 'good'],
    api: true,
  },
  {
    name: 'create, 422 with errors and a user step',
    argv: ['forms', 'create', 'Contact', '--email', 'nope', '--key', 'good'],
    api: true,
  },

  // Results that set an exit code of their own.
  {
    name: 'validate, valid',
    argv: ['forms', 'validate', 'form_1', 'email=a@b.c'],
    api: true,
  },
  {
    name: 'validate, not valid',
    argv: ['forms', 'validate', 'form_1', 'name=Ada'],
    api: true,
  },
  {
    name: 'export, completed',
    argv: ['submissions', 'export', '--id', 'exp_done', '--key', 'good'],
    api: true,
  },
  {
    name: 'export, failed',
    argv: ['submissions', 'export', '--id', 'exp_failed', '--key', 'good'],
    api: true,
  },
  {
    name: 'open, no dashboard link',
    argv: ['open', 'proj_nolink', '--key', 'good'],
    api: true,
  },
  { name: 'open docs --url', argv: ['open', 'docs', '--url'] },
  { name: 'open docs', argv: ['open', 'docs'], skip: ['pty'] },

  // Local files.
  { name: 'init', argv: ['init'] },
  { name: 'init, exists', argv: ['init'], files: { 'formspree.json': '{}' } },
  {
    name: 'forms add',
    argv: ['forms', 'add', 'contact', 'Contact'],
    files: { 'formspree.json': '{}' },
  },
  {
    name: 'forms add, exists',
    argv: ['forms', 'add', 'contact', 'Contact'],
    files: { 'formspree.json': '{"forms":{"contact":{"name":"C"}}}' },
  },
  {
    name: 'forms add, unparsable file',
    argv: ['forms', 'add', 'contact', 'Contact'],
    files: { 'formspree.json': '{' },
  },

  // Login and logout.
  { name: 'login --key', argv: ['login', '--key', 'x'] },
  { name: 'login, no client id', argv: ['login'], api: true },
  { name: 'login --complete, none waiting', argv: ['login', '--complete'] },
  { name: 'logout, not logged in', argv: ['logout'] },
  { name: 'logout, not logged in, other server', argv: ['logout'], api: true },

  // Deploy.
  { name: 'deploy, no config', argv: ['deploy'] },
  { name: 'deploy, config not JSON', argv: ['deploy', '-c', '{'] },
  { name: 'deploy, plain secret', argv: ['deploy', '-c', SENSITIVE] },
  { name: 'deploy, undefined env', argv: ['deploy', '-c', UNDEFINED_REF] },
  { name: 'deploy, no key', argv: ['deploy', '-c', '{}'] },
  ...(
    [
      ['bad key', 'bad'],
      ['invalid config', 'invalid-config'],
      ['forbidden', 'forbidden'],
      ['server error', 'boom'],
      ['succeeds', 'good'],
    ] as const
  ).map(([name, key]): Case => ({
    name: `deploy, ${name}`,
    argv: ['deploy', '-c', '{}', '-k', key, '-e', stub],
    // The spinner animates in a terminal.
    skip: ['pty'],
  })),
];

interface Run {
  stdout: string;
  stderr: string;
  code: number | null;
}

const exec = (
  command: string,
  argv: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<Run> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, argv, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ stdout, stderr, code });
    });
  });

/** script(1)'s arguments to run a command in a pseudo-terminal. */
const inTerminal = (argv: readonly string[]): string[] =>
  process.platform === 'darwin'
    ? ['-q', '/dev/null', ...argv]
    : [
        '-qec',
        argv.map((arg) => `'${arg.replace(/'/g, `'\\''`)}'`).join(' '),
        '/dev/null',
      ];

const runCase = async (c: Case, mode: Mode, stub: string): Promise<string> => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outcome-matrix-'));
  const cwd = path.join(dir, 'work');
  fs.mkdirSync(cwd);
  for (const [name, text] of Object.entries(c.files ?? {})) {
    fs.writeFileSync(path.join(cwd, name), text);
  }
  // A check that has just run, so that none asks the npm registry.
  const config = path.join(dir, 'config');
  fs.mkdirSync(config);
  fs.writeFileSync(
    path.join(config, 'update-check.json'),
    JSON.stringify({ checkedAt: Date.now() }),
  );

  // A clean environment: nothing of the shell this runs in, the agent
  // variables above all.
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: dir,
    FORMSPREE_CONFIG_DIR: config,
    TERM: 'xterm-256color',
    LANG: 'en_US.UTF-8',
    ...(c.api ? { FORMSPREE_API_URL: stub } : {}),
    ...(mode === 'agent' ? { CLAUDECODE: '1' } : {}),
    ...c.env,
  };
  const argv = [...c.argv, ...(mode === 'json' ? ['--json'] : [])];
  const node = [process.execPath, CLI, ...argv];
  const run =
    mode === 'pty'
      ? await exec('script', inTerminal(node), cwd, env)
      : await exec(node[0]!, node.slice(1), cwd, env);
  fs.rmSync(dir, { recursive: true, force: true });

  const clean = (text: string): string =>
    text
      .replace(/^\^D\x08\x08/, '')
      .replace(/\r\n/g, '\n')
      .replaceAll(dir, '<tmp>')
      .replaceAll(stub, '<stub>')
      .replace(/\/private<tmp>/g, '<tmp>');

  const block = (label: string, text: string): string =>
    text ? `--- ${label}\n${clean(text).replace(/\n?$/, '\n')}` : '';

  return [
    `### ${c.name} [${mode}]`,
    `$ formspree ${argv.join(' ').replaceAll(stub, '<stub>')}`,
    `exit ${run.code}`,
    block(mode === 'pty' ? 'terminal' : 'stdout', run.stdout),
    block('stderr', run.stderr),
  ]
    .filter(Boolean)
    .join('\n');
};

const stub = await listen();
const jobs = cases(stub).flatMap((c) =>
  MODES.filter((mode) => !c.skip?.includes(mode)).map((mode) => ({ c, mode })),
);

// A few at a time: each run starts node anew.
const results: string[] = new Array(jobs.length);
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(8, os.availableParallelism()) }, async () => {
    while (next < jobs.length) {
      const i = next++;
      const { c, mode } = jobs[i]!;
      results[i] = await runCase(c, mode, stub);
    }
  }),
);
console.log(results.join('\n\n'));
