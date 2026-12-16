import type { CommandModule } from 'yargs';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { muteConsole, output, plain } from '../helpers/oauth.ts';
import { runLine } from '../helpers/runner.ts';
import {
  fakeFormspree,
  type FakeFormspree,
  type FormSeed,
  type ProjectSeed,
} from '../helpers/formspree.ts';
import {
  CTRL_C,
  setTTY,
  unsetTTY,
  answerPrompts,
  type Answer,
} from '../helpers/clack.ts';
import type { Submission } from '../../src/types.ts';
import { command as deleteForm } from '../../src/cmds/forms/delete.ts';
import { command as deleteProject } from '../../src/cmds/projects/delete.ts';
import { command as deleteSubmission } from '../../src/cmds/submissions/delete.ts';

vi.mock('@clack/prompts', () => import('../helpers/clack.ts'));

// The steps every delete shares, run once through each command: the
// refusals, the picker, the question and the report.

const API = 'https://formspree.io/api/v1';

const project: ProjectSeed = {
  id: 'proj_2pn3r0jq7zz0t',
  kind: 'dashboard',
  name: 'Marketing site',
  timezone: 'UTC',
  domain_whitelist: null,
};

// In no project, so the project above is empty and can go.
const form: FormSeed = {
  id: 'form_2pn3z4prqzza1',
  name: 'Contact form',
  project_id: null,
  hashid: 'xyzabcde',
  url: 'https://formspree.io/f/xyzabcde',
  key: null,
};

const submission: Submission = {
  id: 'sub_2pbfeqrs7zzbx',
  form_id: form.id,
  created_at: '2026-12-02T12:00:00Z',
  fields: { email: 'ada@example.com' },
  links: {
    self: `${API}/submissions/sub_2pbfeqrs7zzbx`,
    form: `${API}/forms/${form.id}`,
  },
};

let formspree: FakeFormspree;

interface Kind {
  /** What it deletes, which is also the positional that takes the id. */
  noun: 'form' | 'project' | 'submission';
  /** The plural, which is also the fake's list of them. */
  plural: 'forms' | 'projects' | 'submissions';
  /** The noun as a line starts with it. */
  capital: string;
  // Each command's args are its own, so the casts below forget them.
  command: CommandModule<object, never>;
  id: string;
  /** The options for picking with no id, if it needs any. */
  picking?: string[];
  lost: string;
  find: string;
  /** What --json prints once it's deleted. */
  json: Record<string, unknown>;
}

const kinds: Kind[] = [
  {
    noun: 'form',
    plural: 'forms',
    capital: 'Form',
    command: deleteForm as CommandModule<object, never>,
    id: form.id,
    lost: 'The form and its submissions are deleted for good.',
    find: 'formspree forms list --json',
    json: { deleted: form.id },
  },
  {
    noun: 'project',
    plural: 'projects',
    capital: 'Project',
    command: deleteProject as CommandModule<object, never>,
    id: project.id,
    lost: 'The project is deleted for good.',
    find: 'formspree projects list --json',
    json: { deleted: project.id, forms: [] },
  },
  {
    noun: 'submission',
    plural: 'submissions',
    capital: 'Submission',
    command: deleteSubmission as CommandModule<object, never>,
    id: submission.id,
    picking: ['--form', form.id],
    lost: 'The submission is deleted for good.',
    find: 'formspree submissions list <form> --json',
    json: { deleted: submission.id },
  },
];

beforeEach(() => {
  formspree = fakeFormspree();
  formspree.projects = [project];
  formspree.forms = [form];
  formspree.submissions = [submission];
  muteConsole();
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  unsetTTY();
  process.exitCode = undefined;
});

describe.each(kinds)('$noun delete', (kind) => {
  const missing = `Say which ${kind.noun} to delete: formspree ${kind.plural} delete <${kind.noun}>`;
  const left = () => formspree[kind.plural].length;
  const named = (...flags: string[]) =>
    runLine(kind.command, [kind.id, ...flags]);
  const picking = (...flags: string[]) =>
    runLine(kind.command, [...(kind.picking ?? []), ...flags]);
  const deletes = () =>
    formspree.calls.filter((call) => call.operation.startsWith('delete'));

  // Without --yes as well, so the id is asked for before --yes is.
  it.each([
    ['', []],
    [', even with --yes', ['--yes']],
  ])(
    'asks for the id before any request when nobody is at a terminal%s',
    async (_case, flags) => {
      setTTY(false);
      const { asked } = answerPrompts([]);

      await picking(...flags);

      expect(asked).toEqual([]);
      expect(formspree.calls).toEqual([]);
      expect(output(console.error)).toContain(missing);
      expect(process.exitCode).toBe(2);
    },
  );

  it('asks for the id with --json, in a terminal too', async () => {
    setTTY(true);
    const { asked } = answerPrompts([]);

    await picking('--json');

    expect(asked).toEqual([]);
    expect(formspree.calls).toEqual([]);
    const printed = JSON.parse(output(console.log));
    expect(printed).toMatchObject({
      ok: false,
      error: { code: 'MISSING_ARGUMENT', message: missing },
      detail: missing,
      retryable: false,
    });
    expect(printed.next_steps).toHaveLength(1);
    expect(printed.next_steps[0].command).toBe(kind.find);
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(2);
  });

  it('asks for --yes before any request when nobody can confirm', async () => {
    setTTY(false);

    await named('--json');

    expect(formspree.calls).toEqual([]);
    const message = `Pass --yes to delete a ${kind.noun} when nobody can confirm it`;
    expect(JSON.parse(output(console.log))).toEqual({
      ok: false,
      error: { code: 'CONFIRMATION_REQUIRED', message },
      detail: message,
      retryable: false,
      next_steps: [
        {
          step: 'confirm',
          detail: `Run the command again with --yes. ${kind.lost}`,
        },
      ],
    });
    expect(left()).toBe(1);
    expect(process.exitCode).toBe(2);
  });

  it('asks for --yes on stderr without --json', async () => {
    setTTY(false);

    await named();

    expect(formspree.calls).toEqual([]);
    expect(output(console.error)).toContain(
      `Pass --yes to delete a ${kind.noun} when nobody can confirm it`,
    );
    expect(left()).toBe(1);
    expect(process.exitCode).toBe(2);
  });

  // --json is for a program to read, so it never asks, like the picker.
  it('asks for --yes with --json, in a terminal too', async () => {
    setTTY(true);
    const { asked } = answerPrompts([]);

    await named('--json');

    expect(asked).toEqual([]);
    expect(formspree.calls).toEqual([]);
    expect(JSON.parse(output(console.log)).error.code).toBe(
      'CONFIRMATION_REQUIRED',
    );
    expect(left()).toBe(1);
    expect(process.exitCode).toBe(2);
  });

  // An empty id, as from a script's unset variable, is an id: it isn't
  // taken as no id, and it doesn't end the command in silence.
  it('takes an empty id as an id, so asks for --yes', async () => {
    setTTY(false);

    await runLine(kind.command, ['', '--json']);

    expect(formspree.calls).toEqual([]);
    expect(JSON.parse(output(console.log)).error.code).toBe(
      'CONFIRMATION_REQUIRED',
    );
    expect(process.exitCode).toBe(2);
  });

  // With --yes nothing stands between the empty id and the request, and
  // the path without an id is the list's.
  it('sends nothing for an empty id, with --yes', async () => {
    setTTY(false);
    const forms = kind.noun === 'project' ? ['--forms'] : [];

    await runLine(kind.command, ['', '--yes', '--json', ...forms]);

    expect(formspree.calls).toEqual([]);
    expect(left()).toBe(1);
    const message = `The ${kind.noun} id is empty`;
    expect(JSON.parse(output(console.log))).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT', message },
    });
    expect(process.exitCode).toBe(2);
  });

  it('lists what to pick from, asks, then deletes', async () => {
    setTTY(true);
    const { asked } = answerPrompts(['', true]);

    await picking();

    expect(asked.map((question) => question.kind)).toEqual([
      'select',
      'confirm',
    ]);
    expect(asked[0]?.message).toBe(`${kind.capital} to delete`);
    expect(plain(asked[1]?.message ?? '')).toMatch(
      new RegExp(`^Delete ${kind.noun} .*${kind.id}`),
    );
    expect(left()).toBe(0);
    expect(plain(output(console.log))).toContain(`${kind.capital} deleted: `);
    expect(process.exitCode).toBeUndefined();
  });

  it('deletes without asking with --yes, in a terminal', async () => {
    setTTY(true);
    const { asked } = answerPrompts([]);

    await named('--yes');

    expect(asked).toEqual([]);
    expect(left()).toBe(0);
    expect(output(console.log)).toContain(`${kind.capital} deleted: `);
  });

  it('deletes the picked one without asking again, with --yes', async () => {
    // A second one to pick from, listed after the one that Enter picks.
    const spare = `${kind.id.slice(0, -1)}0`;
    const listed: { id: string }[] = formspree[kind.plural];
    listed.push({ ...listed[0]!, id: spare });
    setTTY(true);
    const { asked } = answerPrompts(['']);

    await picking('--yes');

    expect(asked.map((question) => question.kind)).toEqual(['select']);
    expect(deletes().map((call) => call.args[0])).toEqual([kind.id]);
    expect(formspree[kind.plural].map(({ id }) => id)).toEqual([spare]);
  });

  it('says so when there is nothing to pick from', async () => {
    formspree[kind.plural] = [];
    setTTY(true);
    const { asked } = answerPrompts([]);

    await picking();

    expect(asked).toEqual([]);
    expect(deletes()).toEqual([]);
    expect(output(console.log)).toContain(`No ${kind.plural} to delete`);
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    ['answered no', [false]],
    ['left at its default', []],
  ])('deletes nothing when the question is %s', async (_case, answers) => {
    setTTY(true);
    const { asked } = answerPrompts(answers);

    await named();

    expect(asked.map((question) => question.kind)).toEqual(['confirm']);
    expect(deletes()).toEqual([]);
    expect(left()).toBe(1);
    expect(output(console.log)).toContain('Nothing deleted');
    expect(process.exitCode).toBeUndefined();
  });

  it.each<[string, Answer[], boolean]>([
    ['the picker', [CTRL_C], false],
    ['the question', ['', CTRL_C], false],
    ['the question about an id that was given', [CTRL_C], true],
  ])('deletes nothing when %s is abandoned', async (_case, answers, given) => {
    setTTY(true);
    const { cancel } = answerPrompts(answers);

    await (given ? named() : picking());

    expect(deletes()).toEqual([]);
    expect(left()).toBe(1);
    expect(cancel).toHaveBeenCalledWith(
      'Cancelled. Nothing was changed.',
      expect.anything(),
    );
    expect(process.exitCode).toBe(130);
  });

  it('prints only what it deleted with --json', async () => {
    await named('--yes', '--json');

    expect(JSON.parse(output(console.log))).toEqual(kind.json);
    expect(console.error).not.toHaveBeenCalled();
    expect(left()).toBe(0);
  });

  // The option must be declared in the builder, alias too.
  it.each([['--yes'], ['-y']])(
    'deletes with %s from the command line when nobody can confirm',
    async (flag) => {
      setTTY(false);
      await named(flag);

      expect(left()).toBe(0);
      expect(process.exitCode).toBeUndefined();
    },
  );
});
