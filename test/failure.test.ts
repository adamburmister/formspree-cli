import { describe, expect, it } from 'vite-plus/test';
import { EXIT, body, exitFor, exitForStatus } from '../src/failure.ts';

describe('exit codes', () => {
  it.each([
    ['INVALID_USAGE', EXIT.usage],
    ['MISSING_ARGUMENT', EXIT.usage],
    ['CONFIRMATION_REQUIRED', EXIT.usage],
    ['INVALID_INPUT', EXIT.usage],
    ['NOT_LOGGED_IN', EXIT.auth],
    ['INVALID_KEY', EXIT.auth],
    ['DEPLOY_KEY_REQUIRED', EXIT.auth],
    ['INVALID_DEPLOY_KEY', EXIT.auth],
    ['REQUEST_FAILED', EXIT.failure],
    ['ALREADY_EXISTS', EXIT.failure],
    ['UNEXPECTED', EXIT.failure],
  ] as const)('%s exits with %i', (code, exit) => {
    expect(exitFor(code)).toBe(exit);
  });

  it.each([
    [401, 4],
    [404, 3],
    [403, 1],
    [409, 1],
    [422, 1],
    [500, 1],
  ])('a %i from the API exits with %i', (status, exit) => {
    expect(exitForStatus(status)).toBe(exit);
  });

  it('keeps the codes apart, and 130 for an interrupt', () => {
    expect(EXIT).toEqual({
      failure: 1,
      usage: 2,
      notFound: 3,
      auth: 4,
      interrupted: 130,
    });
  });
});

describe('body', () => {
  it("has the fields of the API's problems that a caller branches on", () => {
    expect(
      body({ code: 'INVALID_USAGE', message: 'Unknown argument: x' }),
    ).toEqual({
      ok: false,
      error: { code: 'INVALID_USAGE', message: 'Unknown argument: x' },
      detail: 'Unknown argument: x',
      retryable: false,
    });
  });

  it('lists what to do next, with a command where there is one to run', () => {
    const next = [
      {
        step: 'log_in',
        detail: 'Run formspree login.',
        command: 'formspree login',
      },
    ];

    expect(
      body({ code: 'NOT_LOGGED_IN', message: 'Not logged in', next })
        .next_steps,
    ).toEqual(next);
  });

  it('drops the colors of a message written for the terminal', () => {
    const colored = 'Project Site \u001b[90m(proj_1)\u001b[39m has 2 forms';

    const printed = body({ code: 'CONFIRMATION_REQUIRED', message: colored });

    expect(printed.detail).toBe('Project Site (proj_1) has 2 forms');
    expect(printed.error).toEqual({
      code: 'CONFIRMATION_REQUIRED',
      message: 'Project Site (proj_1) has 2 forms',
    });
  });

  it('says when the same command is worth another try', () => {
    expect(
      body({ code: 'REQUEST_FAILED', message: 'x', retryable: true }).retryable,
    ).toBe(true);
  });

  it('carries extra fields beside the standard ones', () => {
    const printed = body({
      code: 'DEPLOY_FAILED',
      message: 'Deployment failed',
      extra: { errors: [{ message: 'no' }] },
    });

    expect(printed.errors).toEqual([{ message: 'no' }]);
    expect(printed.ok).toBe(false);
  });
});
