import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { output, plain } from '../helpers/oauth.ts';
import { run } from '../helpers/v1.ts';
import { fakeFormspree, type FakeFormspree } from '../helpers/formspree.ts';
import {
  CTRL_C,
  setTTY,
  unsetTTY,
  answerPrompts,
  type Answer,
} from '../helpers/clack.ts';
import type { FormDetail, Project, Submission } from '../../src/types.ts';
import { command as deleteForm } from '../../src/cmds/forms/delete.ts';
import { command as deleteProject } from '../../src/cmds/projects/delete.ts';
import { command as deleteSubmission } from '../../src/cmds/submissions/delete.ts';

vi.mock('@clack/prompts', () => import('../helpers/clack.ts'));

// The steps every delete shares, run once through each command: the
// refusals, the picker, the question and the report.

const API = 'https://formspree.io/api/v1';

const project: Project = {
  id: 'proj_2pn3r0jq7zz0t',
  kind: 'dashboard',
  name: 'Marketing site',
  timezone: 'UTC',
  domain_whitelist: null,
};

// In no project, so the project above is empty and can go.
const form: FormDetail = {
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
  noun: string;
  command: { handler: (args: never) => void | Promise<void> };
  /** The positional that takes the id. */
  positional: string;
  id: string;
  /** What gives an empty list to pick from. */
  empty: () => void;
  /** How many there are of what it deletes. */
  left: () => number;
  /** The arguments for picking with no id. */
  picking: Record<string, unknown>;
  lost: string;
  find: string;
  /** What --json prints once it's deleted. */
  json: Record<string, unknown>;
}

const kinds: Kind[] = [
  {
    noun: 'form',
    command: deleteForm,
    positional: 'form',
    id: form.id,
    empty: () => (formspree.forms = []),
    left: () => formspree.forms.length,
    picking: {},
    lost: 'The form and its submissions are deleted for good.',
    find: 'formspree forms list --json',
    json: { deleted: form.id },
  },
  {
    noun: 'project',
    command: deleteProject,
    positional: 'project',
    id: project.id,
    empty: () => (formspree.projects = []),
    left: () => formspree.projects.length,
    picking: {},
    lost: 'The project is deleted for good.',
    find: 'formspree projects list --json',
    json: { deleted: project.id, forms: [] },
  },
  {
    noun: 'submission',
    command: deleteSubmission,
    positional: 'submission',
    id: submission.id,
    empty: () => (formspree.submissions = []),
    left: () => formspree.submissions.length,
    picking: { form: form.id },
    lost: 'The submission is deleted for good.',
    find: 'formspree submissions list <form> --json',
    json: { deleted: submission.id },
  },
];

const Capitalized = (noun: string): string =>
  noun.charAt(0).toUpperCase() + noun.slice(1);

beforeEach(() => {
  formspree = fakeFormspree();
  formspree.projects = [project];
  formspree.forms = [form];
  formspree.submissions = [submission];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  unsetTTY();
  process.exitCode = undefined;
});

describe.each(kinds)('$noun delete', (kind) => {
  const named = (args: Record<string, unknown> = {}) =>
    run(kind.command, { [kind.positional]: kind.id, ...args } as never);
  const picking = (args: Record<string, unknown> = {}) =>
    run(kind.command, { ...kind.picking, ...args } as never);

  it.each([
    ['nobody is at a terminal', false, {}],
    ['nobody is at a terminal, even with --yes', false, { yes: true }],
    ['--json is given in a terminal', true, {}],
  ])('asks for the id before any request when %s', async (_case, tty, args) => {
    setTTY(tty);
    const { asked } = answerPrompts([]);

    await picking({ ...args, json: true });

    expect(asked).toEqual([]);
    expect(formspree.calls).toEqual([]);
    const printed = JSON.parse(output(console.log));
    expect(printed.error).toEqual({
      code: 'MISSING_ARGUMENT',
      message: `Say which ${kind.noun} to delete: formspree ${kind.noun}s delete <${kind.noun}>`,
    });
    expect(printed.next_steps).toHaveLength(1);
    expect(printed.next_steps[0].command).toBe(kind.find);
    expect(process.exitCode).toBe(2);
  });

  it('asks for --yes before any request when nobody can confirm', async () => {
    setTTY(false);

    await named({ json: true });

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
    expect(kind.left()).toBe(1);
    expect(process.exitCode).toBe(2);
  });

  // An empty id, as from a script's unset variable, is an id: it isn't
  // taken as no id, and it doesn't end the command in silence.
  it('takes an empty id as an id, so asks for --yes', async () => {
    setTTY(false);

    await run(kind.command, { [kind.positional]: '', json: true } as never);

    expect(formspree.calls).toEqual([]);
    expect(JSON.parse(output(console.log)).error.code).toBe(
      'CONFIRMATION_REQUIRED',
    );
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
    expect(asked[0]?.message).toBe(`${Capitalized(kind.noun)} to delete`);
    expect(plain(asked[1]?.message ?? '')).toMatch(
      new RegExp(`^Delete ${kind.noun} .*${kind.id}`),
    );
    expect(kind.left()).toBe(0);
    expect(plain(output(console.log))).toContain(
      `${Capitalized(kind.noun)} deleted: `,
    );
    expect(process.exitCode).toBeUndefined();
  });

  it('deletes without asking with --yes, in a terminal', async () => {
    setTTY(true);
    const { asked } = answerPrompts([]);

    await named({ yes: true });

    expect(asked).toEqual([]);
    expect(kind.left()).toBe(0);
    expect(output(console.log)).toContain(
      `${Capitalized(kind.noun)} deleted: `,
    );
  });

  it('says so when there is nothing to pick from', async () => {
    kind.empty();
    setTTY(true);
    const { asked } = answerPrompts([]);

    await picking();

    expect(asked).toEqual([]);
    expect(formspree.calls.map((call) => call.operation)).not.toContainEqual(
      expect.stringMatching(/^delete/),
    );
    expect(output(console.log)).toContain(`No ${kind.noun}s to delete`);
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    ['answered no', [false]],
    ['left at its default', []],
  ])('deletes nothing when the question is %s', async (_case, answers) => {
    setTTY(true);
    answerPrompts(answers);

    await named();

    expect(kind.left()).toBe(1);
    expect(output(console.log)).toContain('Nothing deleted');
    expect(process.exitCode).toBeUndefined();
  });

  it.each<[string, Answer[]]>([
    ['the picker', [CTRL_C]],
    ['the question', ['', CTRL_C]],
  ])('deletes nothing when %s is abandoned', async (_case, answers) => {
    setTTY(true);
    answerPrompts(answers);

    await picking();

    expect(kind.left()).toBe(1);
    expect(process.exitCode).toBe(130);
  });

  it('prints only what it deleted with --json', async () => {
    await named({ yes: true, json: true });

    expect(JSON.parse(output(console.log))).toEqual(kind.json);
    expect(console.error).not.toHaveBeenCalled();
    expect(kind.left()).toBe(0);
  });
});
