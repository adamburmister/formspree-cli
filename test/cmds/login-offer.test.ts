import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { command as createForm } from '../../src/cmds/forms/create.ts';
import { command as listForms } from '../../src/cmds/forms/list.ts';
import { command as whoami } from '../../src/cmds/whoami.ts';
import { LoginRequired } from '../../src/formspree.ts';
import { answerPrompts, setTTY, unsetTTY } from '../helpers/clack.ts';
import { fakeFormspree } from '../helpers/formspree.ts';
import type { FakeFormspree } from '../helpers/formspree.ts';
import { output, useTempConfigDir } from '../helpers/oauth.ts';
import { runLine } from '../helpers/runner.ts';

// Commands whose first request finds no login. The runner makes the login
// offer, where someone can answer it. Axios and the browser stay mocked, so
// an offer made by mistake can't start a real login.

vi.mock('axios');
vi.mock('@clack/prompts', () => import('../helpers/clack.ts'));
vi.mock('../../src/browser.ts', () => ({
  available: vi.fn(() => false),
  open: vi.fn(),
}));

const QUESTION = { kind: 'confirm', message: 'Not logged in. Log in now?' };

let fake: FakeFormspree;

beforeEach(() => {
  useTempConfigDir();
  fake = fakeFormspree();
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
  unsetTTY();
  process.exitCode = undefined;
});

it('offers a login before any question about the form, and stops when it is turned down', async () => {
  fake.fail('listAccounts', new LoginRequired());
  const { asked } = answerPrompts([false]);

  await runLine(createForm);

  expect(asked).toEqual([QUESTION]);
  expect(fake.sent('createForm')).toEqual([]);
  expect(process.exitCode).toBe(4);
});

it('offers no login with --json, and prints the problem as JSON', async () => {
  fake.fail('listForms', new LoginRequired());
  const { asked } = answerPrompts([true]);

  await runLine(listForms, '--json');

  expect(asked).toEqual([]);
  expect(JSON.parse(output(console.log)).error.code).toBe('NOT_LOGGED_IN');
  expect(process.exitCode).toBe(4);
});

it('offers no login off a terminal, and says how to log in', async () => {
  setTTY(false);
  fake.fail('listForms', new LoginRequired());
  const { asked } = answerPrompts([true]);

  await runLine(listForms);

  expect(asked).toEqual([]);
  expect(fake.sent('listForms')).toHaveLength(1);
  expect(output(console.error)).toContain('formspree login');
  expect(process.exitCode).toBe(4);
});

it('offers no login for whoami, since whether there is one is its answer', async () => {
  fake.fail('listAccounts', new LoginRequired());
  const { asked } = answerPrompts([true]);

  await runLine(whoami);

  expect(asked).toEqual([]);
  expect(fake.sent('listAccounts')).toHaveLength(1);
  expect(process.exitCode).toBe(4);
});
