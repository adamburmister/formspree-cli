import type { CommandModule } from 'yargs';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { muteConsole, output } from '../helpers/oauth.ts';
import { runLine } from '../helpers/runner.ts';
import {
  fakeFormspree,
  problem,
  type FakeFormspree,
} from '../helpers/formspree.ts';
import { CTRL_C, setTTY, unsetTTY, answerPrompts } from '../helpers/clack.ts';
import { bannerAt } from '../helpers/banner.ts';
import { Refused } from '../../src/formspree.ts';
import { command as createForm } from '../../src/cmds/forms/create.ts';
import { command as createProject } from '../../src/cmds/projects/create.ts';

vi.mock('@clack/prompts', () => import('../helpers/clack.ts'));

// The steps every create shares, run once through each command: when it
// asks, how it frames the questions, and what it says of a replay.

let formspree: FakeFormspree;

interface Kind {
  /** What it creates. */
  noun: 'form' | 'project';
  /** The plural, which is also the fake's list of them. */
  plural: 'forms' | 'projects';
  /** The noun as a line starts with it. */
  capital: string;
  // Each command's args are its own, so the casts below forget them.
  command: CommandModule<object, never>;
  /** The request that creates it. */
  operation: 'createForm' | 'createProject';
}

const kinds: Kind[] = [
  {
    noun: 'form',
    plural: 'forms',
    capital: 'Form',
    command: createForm as CommandModule<object, never>,
    operation: 'createForm',
  },
  {
    noun: 'project',
    plural: 'projects',
    capital: 'Project',
    command: createProject as CommandModule<object, never>,
    operation: 'createProject',
  },
];

beforeEach(() => {
  formspree = fakeFormspree();
  formspree.accounts = [
    { id: 'acct_7d3f9a2c8e1b4f6a0c55', name: 'Acme Agency', kind: 'team' },
  ];
  muteConsole();
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  unsetTTY();
  process.exitCode = undefined;
});

describe.each(kinds)('$noun create', (kind) => {
  const made = () => formspree[kind.plural].length;
  const operations = () => formspree.calls.map((call) => call.operation);
  const created = `${kind.capital} created`;

  // Every question is left as it is, so each command sends its defaults.
  it('frames the questions, and joins the note to them', async () => {
    setTTY(true);
    const { framed, intro, outro, spinner } = answerPrompts([]);

    await runLine(kind.command, []);

    expect(intro).toHaveBeenCalledWith(`New ${kind.noun}`, expect.anything());
    // The CLI prints the banner once, as it starts. The questions don't
    // print it again.
    expect(bannerAt(output(console.error).split('\n'))).toBe(-1);
    expect(bannerAt(output(console.log).split('\n'))).toBe(-1);
    expect(spinner.start).toHaveBeenCalledWith(`Creating the ${kind.noun}`);
    // The spinner leaves no line of its own: the note says it was created.
    expect(spinner.clear).toHaveBeenCalledTimes(1);
    expect(spinner.stop).not.toHaveBeenCalled();
    expect(made()).toBe(1);
    // Said once, by a note joined to the questions, which end under it.
    expect(output(console.log).split(created)).toHaveLength(2);
    expect(framed[0]).toMatchObject({ kind: 'note', guide: true });
    expect(framed[0]?.title).toContain(`${created}: `);
    expect(outro).toHaveBeenCalledTimes(1);
  });

  it('stops the spinner with an error when nothing is created', async () => {
    setTTY(true);
    formspree.fail(
      kind.operation,
      new Refused(403, problem(403, "The plan doesn't include this.")),
    );
    const { outro, spinner } = answerPrompts([]);

    await runLine(kind.command, []);

    expect(spinner.error).toHaveBeenCalledWith(
      `The ${kind.noun} was not created`,
    );
    expect(spinner.stop).not.toHaveBeenCalled();
    expect(outro).not.toHaveBeenCalled();
    expect(output(console.error)).toContain(
      "The plan doesn't include this. (403)",
    );
    expect(process.exitCode).toBe(1);
  });

  it('creates nothing when the questions are abandoned', async () => {
    setTTY(true);
    const { cancel, spinner } = answerPrompts([CTRL_C]);

    await runLine(kind.command, []);

    expect(formspree.sent(kind.operation)).toEqual([]);
    expect(made()).toBe(0);
    expect(cancel).toHaveBeenCalledWith(
      'Cancelled. Nothing was changed.',
      expect.anything(),
    );
    expect(spinner.start).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(130);
  });

  it('asks nothing with --no-interactive, in a terminal too', async () => {
    setTTY(true);
    const { asked } = answerPrompts([]);

    await runLine(kind.command, ['--no-interactive']);

    expect(asked).toEqual([]);
    expect(operations()).toEqual([kind.operation]);
  });

  // --json is for a program to read, so it never asks.
  it('asks nothing with --json, and prints what the API answered', async () => {
    setTTY(true);
    const { asked, framed } = answerPrompts([]);

    await runLine(kind.command, ['--json']);

    expect(asked).toEqual([]);
    expect(operations()).toEqual([kind.operation]);
    expect(JSON.parse(output(console.log))).toEqual(
      formspree.answered(kind.operation).body,
    );
    expect(framed).toEqual([]);
  });

  it('asks nothing when nobody is at a terminal', async () => {
    setTTY(false);
    const { asked, framed } = answerPrompts([]);

    await runLine(kind.command, []);

    expect(asked).toEqual([]);
    expect(bannerAt(output(console.error).split('\n'))).toBe(-1);
    expect(operations()).toEqual([kind.operation]);
    expect(formspree.sent(kind.operation)[0]?.[0]).toEqual({});
    // The note stands alone: its title, its details, then a line of space.
    expect(framed[0]).toMatchObject({ kind: 'note', guide: false });
    const logged = vi.mocked(console.log).mock.calls;
    const title = logged.findIndex(([line]) => String(line).includes(created));
    expect(title).not.toBe(-1);
    expect(logged.slice(title + 2, title + 3)).toEqual([['']]);
    expect(output(console.log)).not.toContain('Nothing new was created');
    expect(process.exitCode).toBeUndefined();
  });

  it('says so when the idempotency key replays an earlier create', async () => {
    setTTY(false);
    await formspree[kind.operation](
      { name: 'Marketing site' },
      { idempotencyKey: 'deploy-42' },
    );

    await runLine(kind.command, [
      'Marketing site',
      '--idempotency-key',
      'deploy-42',
    ]);

    expect(output(console.log)).toContain('Nothing new was created');
    expect(made()).toBe(1);
    expect(process.exitCode).toBeUndefined();
  });
});
