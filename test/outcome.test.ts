import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlreadyReported } from '../src/failure.ts';
import { Refused, RequestFailed } from '../src/formspree.ts';
import * as outcome from '../src/outcome.ts';
import { Failed, Unfinished } from '../src/outcome.ts';
import { Cancelled } from '../src/prompt.ts';
import { AGENT_VARIABLES } from '../src/agent.ts';
import { notFound } from './helpers/formspree.ts';
import { output } from './helpers/oauth.ts';
import { problem } from './helpers/v1.ts';

beforeEach(() => {
  // Piped: the steps of a failure are plain lines on console.error.
  vi.stubEnv('FORCE_COLOR', '0');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = undefined;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

const ending = (error: unknown) =>
  outcome.run(async () => {
    throw error;
  });

describe('a command that does what was asked', () => {
  const result = {
    json: () => ({ id: 'form_1' }),
    text: () => console.log('Form form_1'),
  };

  it('prints what json() gives with --json, and not the text', async () => {
    await outcome.run(() => result)({ json: true });

    expect(JSON.parse(output(console.log))).toEqual({ id: 'form_1' });
    expect(output(console.log)).not.toContain('Form form_1');
    expect(process.exitCode).toBeUndefined();
  });

  it('prints the text without --json, and does not ask for the JSON', async () => {
    const json = vi.fn();

    await outcome.run(() => ({ ...result, json }))({});

    expect(output(console.log)).toBe('Form form_1');
    expect(json).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it('ends with exit code 1 when what it found is a failure', async () => {
    await outcome.run(() => ({ ...result, failed: true }))({ json: true });

    expect(JSON.parse(output(console.log))).toEqual({ id: 'form_1' });
    expect(process.exitCode).toBe(1);
  });

  it('prints nothing more when the command has said it all', async () => {
    await outcome.run(() => undefined)({ json: true });

    expect(console.log).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });
});

describe('a failure the CLI words itself', () => {
  const failure = {
    code: 'CONFIRMATION_REQUIRED',
    message: 'Pass --yes to delete a form when nobody can confirm it',
    next: [
      {
        step: 'list_forms',
        detail: 'List the forms.',
        command: 'formspree forms list --json',
      },
      { step: 'open', detail: 'Or open the dashboard.', url: 'https://x.io' },
    ],
  } as const;

  it('prints it as JSON on stdout with --json, and nothing on stderr', async () => {
    await ending(new Failed(failure))({ json: true });

    expect(JSON.parse(output(console.log))).toEqual({
      ok: false,
      error: { code: failure.code, message: failure.message },
      detail: failure.message,
      retryable: false,
      next_steps: failure.next,
    });
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(2);
  });

  it('prints the same message and steps on stderr without --json', async () => {
    await ending(new Failed(failure))({});

    expect(console.log).not.toHaveBeenCalled();
    expect(output(console.error)).toBe(
      [
        `✕ ${failure.message}`,
        '',
        '  Next steps:',
        '  - List the forms.',
        // A person runs the command without --json.
        '    formspree forms list',
        '  - Or open the dashboard.',
        '    https://x.io',
        '',
      ].join('\n'),
    );
    expect(process.exitCode).toBe(2);
  });

  it('prints its details under the message, for a person only', async () => {
    await ending(
      new Failed({
        code: 'DEPLOY_FAILED',
        message: 'Deployment failed',
        details: ['1) forms.contact.name is required'],
        extra: { errors: ['is required'] },
      }),
    )({});

    expect(output(console.error)).toBe(
      [
        '✕ Deployment failed',
        '',
        '  1) forms.contact.name is required',
        '',
      ].join('\n'),
    );
    expect(process.exitCode).toBe(1);
  });

  it('is only the message when there is nothing more to say', async () => {
    await ending(new Failed({ code: 'INVALID_USAGE', message: 'No' }))({});

    expect(output(console.error)).toBe('✕ No');
  });
});

describe('a command that fails', () => {
  it.each([
    ['a cancelled prompt', new Cancelled(), 130],
    [
      'input it cannot use',
      new Failed({ code: 'INVALID_USAGE', message: 'Bad flag' }),
      2,
    ],
    ['a refusal', new Refused(404, notFound.form), 3],
    ['no answer', new RequestFailed('https://formspree.io', new Error()), 1],
  ])('ends after %s with exit code %i', async (_, error, code) => {
    await ending(error)({});

    expect(process.exitCode).toBe(code);
  });

  it('lets an error it does not know through', async () => {
    const bug = new TypeError('a bug');

    await expect(ending(bug)({})).rejects.toBe(bug);
  });

  it('prints a refusal as the API sent it with --json', async () => {
    const refusal = problem(409, 'Not empty.');

    await ending(new Refused(409, refusal))({ json: true });

    expect(JSON.parse(output(console.log))).toEqual(refusal);
    expect(process.exitCode).toBe(1);
  });
});

describe('a command that fails part way', () => {
  const unfinished = new Unfinished(
    new Refused(403, problem(403, 'Not yours.')),
    '1 of 2 forms deleted. The project was not deleted.',
  );

  it('says why, then how far it got', async () => {
    await ending(unfinished)({});

    expect(output(console.error)).toMatch(
      /Not yours\. \(403\)\n {2}1 of 2 forms deleted\. The project was not deleted\./,
    );
    expect(process.exitCode).toBe(1);
  });

  it('keeps stdout for the refusal with --json', async () => {
    await ending(unfinished)({ json: true });

    expect(JSON.parse(output(console.log)).detail).toBe('Not yours.');
    expect(output(console.error)).toContain('1 of 2 forms deleted');
  });
});

describe('a command that was stopped', () => {
  it('ends with exit code 1', async () => {
    await ending(new AlreadyReported())({});

    expect(process.exitCode).toBe(1);
  });

  it('keeps the exit code that whatever stopped it set', async () => {
    await outcome.run(async () => {
      outcome.exit(4);
      throw new AlreadyReported();
    })({});

    expect(process.exitCode).toBe(4);
  });
});

describe('json', () => {
  const agent = process.env.CLAUDECODE;
  const tty = process.stdout.isTTY;

  beforeEach(() => {
    for (const name of AGENT_VARIABLES) delete process.env[name];
  });

  afterEach(() => {
    if (agent === undefined) delete process.env.CLAUDECODE;
    else process.env.CLAUDECODE = agent;
    process.stdout.isTTY = tty;
  });

  it.each([
    [['forms', 'list', '--json'], true],
    [['forms', 'list', '--json=false'], false],
    [['forms', 'list', '--no-json'], false],
    [['forms', 'list'], false],
  ])('reads %j as %s', (argv, expected) => {
    expect(outcome.json(argv)).toBe(expected);
  });

  it('is on for an agent that reads the output', () => {
    process.env.CLAUDECODE = '1';
    process.stdout.isTTY = false;

    expect(outcome.json(['forms', 'list'])).toBe(true);
    expect(outcome.json(['forms', 'list', '--no-json'])).toBe(false);
  });

  it('is off for a person at a terminal, even in an agent', () => {
    process.env.CLAUDECODE = '1';
    process.stdout.isTTY = true;

    expect(outcome.json(['forms', 'list'])).toBe(false);
  });
});
