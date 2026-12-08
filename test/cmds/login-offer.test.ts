import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { command as createForm } from '../../src/cmds/forms/create.ts';
import { command as listForms } from '../../src/cmds/forms/list.ts';
import { command as whoami } from '../../src/cmds/whoami.ts';
import { answerPrompts, setTTY, unsetTTY } from '../helpers/clack.ts';
import { output, useTempConfigDir, post } from '../helpers/oauth.ts';
import { request } from '../helpers/http.ts';
import { run } from '../helpers/runner.ts';

// Commands on the real HTTP adapter, with no login stored. The adapter
// offers the login and the runner decides whether it may: each test needs
// both, which the in-memory Formspree leaves out.

vi.mock('axios');
vi.mock('@clack/prompts', () => import('../helpers/clack.ts'));
vi.mock('../../src/browser.ts', () => ({
  available: vi.fn(() => false),
  open: vi.fn(),
}));

const QUESTION = { kind: 'confirm', message: 'Not logged in. Log in now?' };

beforeEach(() => {
  useTempConfigDir();
  vi.stubEnv('FORMSPREE_CLIENT_ID', 'cli-client');
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  setTTY(true);
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  request.mockReset();
  post.mockReset();
  unsetTTY();
  process.exitCode = undefined;
});

it('offers a login before any question about the form, and stops when it is turned down', async () => {
  const { asked } = answerPrompts([false]);

  await run(createForm, {});

  expect(asked).toEqual([QUESTION]);
  expect(request).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(4);
});

it('offers no login with --json, and prints the problem as JSON', async () => {
  const { asked } = answerPrompts([true]);

  await run(listForms, { json: true });

  expect(asked).toEqual([]);
  expect(JSON.parse(output(console.log)).error.code).toBe('NOT_LOGGED_IN');
  expect(process.exitCode).toBe(4);
});

it('offers no login off a terminal, and says how to log in', async () => {
  setTTY(false);
  const { asked } = answerPrompts([true]);

  await run(listForms, {});

  expect(asked).toEqual([]);
  expect(post).not.toHaveBeenCalled();
  expect(output(console.error)).toContain('formspree login');
  expect(process.exitCode).toBe(4);
});

it('offers no login for whoami, since whether there is one is its answer', async () => {
  const { asked } = answerPrompts([true]);

  await run(whoami, {});

  expect(asked).toEqual([]);
  expect(post).not.toHaveBeenCalled();
  expect(process.exitCode).toBe(4);
});
