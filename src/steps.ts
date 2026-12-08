import chalk from 'chalk';
import * as log from './log.ts';
import * as prompt from './prompt.ts';
import type { Step } from './failure.ts';
import type { NextStep } from './types.ts';

/** A step for the agent, said as the CLI commands that do it. */
interface Commands {
  title: string;
  commands: readonly string[];
}

/**
 * The CLI's commands for the API's agent steps, by step id. The API writes
 * an agent's step for a caller of its routes. In a terminal the CLI's own
 * commands do the same. A step with no entry here is not shown. Either the
 * CLI has no command for it, or its output already does it: the HTML that
 * `forms create` prints is the wire_endpoint step.
 *
 * A Map, so that an id such as `constructor` finds nothing.
 */
const AGENT_STEPS = new Map<string, (project: string) => Commands>(
  Object.entries({
    // Sent to a login that lacks a scope, never to a key. A login asks for
    // every scope the CLI's commands need, so a new one has it.
    request_scope: () => ({
      title: 'Log in again to approve the missing access',
      commands: ['formspree login'],
    }),
    list_resources: () => ({
      title: 'List the projects and forms that you can use',
      commands: ['formspree projects list', 'formspree forms list'],
    }),
    list_accounts: () => ({
      title: 'List the accounts that you can use',
      commands: ['formspree whoami'],
    }),
    list_projects: () => ({
      title: 'List the projects that you can use',
      commands: ['formspree projects list'],
    }),
    list_forms: () => ({
      title: 'List the forms that you can use',
      commands: ['formspree forms list'],
    }),
    list_submissions: () => ({
      title: "List the form's submissions",
      commands: ['formspree submissions list <form>'],
    }),
    create_form: (project: string) => ({
      title: 'Add a form to the project',
      commands: [`formspree forms create --project ${project}`],
    }),
  }),
);

/**
 * A step's lines in the box. A user's step is the API's title, its detail
 * and its page. An agent's step is the CLI's title and commands, or no
 * lines when the CLI has none for it.
 */
const lines = (step: NextStep, project: string, key: string): string[] => {
  if (step.actor === 'user') {
    return [
      `- ${step.title}`,
      `  ${chalk.gray(step.detail)}`,
      ...(step.url ? [`  ${chalk.cyan(step.url)}`] : []),
    ];
  }
  const shown = AGENT_STEPS.get(step.step)?.(project);
  if (!shown) return [];
  return [
    `- ${shown.title}`,
    ...shown.commands.map((command) => `  ${log.variable(command + key)}`),
  ];
};

/** Prints lines in the Next steps box, and a blank line after it. */
const show = (shown: readonly string[], stderr: boolean): void => {
  if (!shown.length) return;
  prompt.box(shown.join('\n'), 'Next steps', { stderr });
  (stderr ? console.error : console.log)('');
};

/**
 * Prints the steps that a response says are left, in a box, in the API's
 * order. `project` is the project that the response is about, for a
 * command that names it. `withKey` says that the command was given --key,
 * which the commands that the box names need too. With `stderr` the box
 * goes there, for the steps that come with an error.
 */
export const print = (
  steps: readonly NextStep[] | undefined,
  {
    project = '<project>',
    withKey = false,
    stderr = false,
  }: { project?: string; withKey?: boolean; stderr?: boolean } = {},
): void => {
  // A placeholder, never the key itself.
  const key = withKey ? ' --key <key>' : '';
  show(
    (steps ?? []).flatMap((step) => lines(step, project, key)),
    stderr,
  );
};

/**
 * A step of the CLI's own: what to do, then the command or the page that
 * does it. A person runs the command without --json.
 */
const own = ({ detail, command, url }: Step): string[] => [
  `- ${detail}`,
  ...(command ? [`  ${log.variable(command.replace(/ --json\b/, ''))}`] : []),
  ...(url ? [`  ${chalk.cyan(url)}`] : []),
];

/**
 * Prints the steps of a failure that the CLI reports itself, in the same
 * box as the API's, on stderr with the failure.
 */
export const printOwn = (steps: readonly Step[]): void => {
  show(steps.flatMap(own), true);
};
