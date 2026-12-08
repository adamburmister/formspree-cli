import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as deletion from '../../deletion.ts';
import { AlreadyReported } from '../../failure.ts';
import * as forms from '../../forms.ts';
import { optional, Refused } from '../../formspree.ts';
import type { Formspree } from '../../formspree.ts';
import * as log from '../../log.ts';
import * as projects from '../../projects.ts';
import * as spinner from '../../spinner.ts';
import type { FormSummary } from '../../types.ts';
import { sleep } from '../../util.ts';
import * as v1 from '../../v1.ts';

// A deleted form is hidden at once, but the server removes it in the
// background, and until then the project still counts as having forms.
// This is how long the command waits for that: 15 tries, 2 seconds apart.
const ATTEMPTS = 15;
const PAUSE = 2000;

const builder = (yargs: Argv) =>
  v1
    .options(yargs)
    .positional('project', {
      type: 'string',
      describe:
        "The project's id. Leave it out in a terminal to pick from a list",
    })
    .option('forms', {
      type: 'boolean',
      describe:
        "With --yes, delete the project's forms and their submissions too. A project that has forms can't be deleted otherwise",
    })
    .option('yes', {
      alias: 'y',
      type: 'boolean',
      describe: 'Delete without asking first',
    });

type DeleteArgs = Args<typeof builder>;

/** The project to delete, with the forms that go with it. */
interface Target extends deletion.Target {
  inside: readonly FormSummary[];
}

const count = (items: readonly unknown[]): string =>
  items.length === 1 ? '1 form' : `${items.length} forms`;

const withForms = async (
  formspree: Formspree,
  id: string,
  title: string,
): Promise<Target> => {
  const { forms: inside } = await formspree.listForms({ project: id });
  return { id, title, inside };
};

/**
 * The project with the given id, called by its name when that can be
 * read. When it can't, the id stands in: listing its forms comes next,
 * and says what's wrong with the id if anything is.
 */
const named = async (formspree: Formspree, id: string): Promise<Target> => {
  const found = await optional(formspree.getProject(id));
  return withForms(formspree, id, found ? projects.line(found.project) : id);
};

/**
 * Asks the API to delete the project. Resolves with null once it's gone,
 * or with the refusal over the forms it still has.
 */
const tryDelete = async (
  formspree: Formspree,
  id: string,
): Promise<Refused | null> => {
  try {
    await formspree.deleteProject(id);
    return null;
  } catch (error) {
    if (error instanceof Refused && error.problem === 'project-not-empty') {
      return error;
    }
    throw error;
  }
};

/**
 * Asks again while `refusal` is over forms deleted a moment ago that are
 * still being removed, up to ATTEMPTS asks in all. Resolves as `tryDelete`.
 */
const waitOut = async (
  formspree: Formspree,
  id: string,
  refusal: Refused,
): Promise<Refused | null> => {
  if (!refusal.retryable) return refusal;
  const waiting = spinner.start('Waiting for the deleted forms to be removed');
  let current: Refused | null = refusal;
  try {
    for (
      let attempt = 2;
      current?.retryable && attempt <= ATTEMPTS;
      attempt++
    ) {
      await sleep(PAUSE);
      current = await tryDelete(formspree, id);
    }
  } finally {
    waiting.clear();
  }
  return current;
};

/**
 * Deletes the forms, saying so for each one. Resolves with the ids of
 * those deleted. When one can't be deleted it reports why, then how far
 * it got, and rejects with AlreadyReported.
 */
const empty = async (
  args: DeleteArgs,
  formspree: Formspree,
  inside: readonly FormSummary[],
): Promise<string[]> => {
  const deleted: string[] = [];

  for (const form of inside) {
    try {
      await formspree.deleteForm(form.id);
    } catch (error) {
      if (!v1.report(args, error)) throw error;
      console.error(
        `  ${deleted.length} of ${count(inside)} deleted. The project was not deleted.`,
      );
      throw new AlreadyReported();
    }
    deleted.push(form.id);
    if (!args.json) log.success(`Form deleted: ${forms.line(form)}`);
  }
  return deleted;
};

/**
 * Deletes the project, and its forms first when the API says it has some.
 * Resolves with the ids of the forms deleted. When the project can't be
 * deleted it reports why, and rejects with AlreadyReported.
 */
const remove = async (
  args: DeleteArgs,
  formspree: Formspree,
  { id, title, inside }: Target,
): Promise<{ forms: string[] }> => {
  // The question names the forms, so a yes to it agrees to them. --yes
  // skips the question, and agrees to them only with --forms.
  if (args.yes && inside.length && !args.forms) {
    throw new v1.UsageError(
      `Project ${title} has ${count(inside)}. Pass --forms to delete them and their submissions too`,
      {
        code: 'CONFIRMATION_REQUIRED',
        next: [
          {
            step: 'confirm_forms',
            detail:
              "Run the command again with --yes --forms. The project's forms and their submissions are deleted for good.",
          },
        ],
      },
    );
  }

  // The API only deletes an empty project, so its forms go after the first
  // ask. That ask comes before any form goes, so a login or key that may
  // not delete the project is refused while the forms are all still there.
  let refusal = await tryDelete(formspree, id);
  let deleted: string[] = [];
  if (refusal && inside.length) {
    deleted = await empty(args, formspree, inside);
    refusal = await tryDelete(formspree, id);
  }
  if (refusal) refusal = await waitOut(formspree, id, refusal);

  if (refusal) {
    v1.refused(args, refusal);
    if (!args.json && refusal.retryable) {
      console.error(
        `  Run ${log.variable(
          `formspree projects delete ${id}`,
        )} again in a moment.`,
      );
    }
    throw new AlreadyReported();
  }
  return { forms: deleted };
};

const handler = v1.run((args: DeleteArgs, formspree) =>
  deletion.run(args, args.project, {
    noun: 'project',
    find: {
      step: 'list_projects',
      detail: 'List the projects to find the one to delete, by its id.',
      command: 'formspree projects list --json',
    },
    lost: 'The project is deleted for good.',
    list: async () => (await formspree.listProjects()).projects,
    pick: projects.pick,
    chosen: (project) =>
      withForms(formspree, project.id, projects.line(project)),
    named: (id) => named(formspree, id),
    above: ({ title, inside }) =>
      inside.length
        ? [
            `${title} has ${count(inside)}:`,
            ...inside.map((form) => `- ${forms.line(form)}`),
          ]
        : [],
    question: ({ title, inside }) =>
      inside.length
        ? `Delete project ${title}, its ${count(inside)} and their submissions?`
        : `Delete project ${title}?`,
    delete: (target) => remove(args, formspree, target),
  }),
);

export const command: Command<typeof builder> = {
  command: 'delete [project]',
  describe: 'Deletes a project, and its forms once you agree to that',
  builder: withExamples(builder, [
    ['$0 projects delete', 'Lists the projects to pick from, then asks'],
    [
      '$0 projects delete proj_2pn3r0jq7zz0t --yes',
      'Deletes a project that has no forms, without asking',
    ],
    [
      '$0 projects delete proj_2pn3r0jq7zz0t --yes --forms',
      "Deletes the project's forms and their submissions too",
    ],
  ]),
  handler,
};
