import chalk from 'chalk';
import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as creation from '../../creation.ts';
import type { Created, Formspree } from '../../formspree.ts';
import * as log from '../../log.ts';
import { EXIT } from '../../failure.ts';
import { Failed } from '../../outcome.ts';
import type { Result } from '../../outcome.ts';
import * as runner from '../../runner.ts';
import * as spinner from '../../spinner.ts';
import type { SubmissionExport } from '../../types.ts';
import { sleep } from '../../util.ts';

/** How often to ask whether the file is made, and for how long. */
export const POLL_INTERVAL = 2000;
export const POLL_ATTEMPTS = 150;

const builder = (yargs: Argv) =>
  creation
    .idempotencyOption(runner.options(yargs))
    .positional('form', {
      type: 'string',
      describe: "The form's id, form_…, or its hashid. Not needed with --id",
    })
    .option('format', {
      choices: ['json', 'csv'] as const,
      default: 'json' as const,
      describe: 'The file to make',
    })
    .option('id', {
      type: 'string',
      describe: 'Check on an export that was started before, by its id',
    })
    .option('wait', {
      type: 'boolean',
      default: true,
      describe:
        'Wait until the file is made. --no-wait prints the export as it starts',
    });

type ExportArgs = Args<typeof builder>;

/** The command that checks on an export. */
const checkCommand = (id: string): string =>
  `formspree submissions export --id ${id}`;

/**
 * Asks after the export until it is no longer pending, or POLL_ATTEMPTS
 * times. Resolves with the last answer, which can still be pending.
 */
const poll = async (
  formspree: Formspree,
  started: SubmissionExport,
): Promise<SubmissionExport> => {
  const waiting = spinner.start('Exporting the submissions');
  let current = started;

  try {
    for (let i = 0; i < POLL_ATTEMPTS && current.status === 'pending'; i++) {
      await sleep(POLL_INTERVAL);
      current = (await formspree.getExport(current.id)).export;
    }
  } finally {
    waiting.clear();
  }
  return current;
};

/**
 * The export as it stands: done, failed, or still being made. A person
 * is also told when starting it was a replay.
 */
const result = (latest: SubmissionExport, replayed: boolean): Result => ({
  json: () => ({ export: latest }),
  text: () => {
    if (replayed) creation.noteReplay();
    const again = checkCommand(latest.id);
    if (latest.status === 'completed' && latest.url) {
      log.success('Export ready');
      console.log(`  ${chalk.cyan(latest.url)}`);
      log.meta(`The link works for an hour. For a new one: ${again}`);
    } else if (latest.status === 'error') {
      log.error('The export failed');
    } else {
      log.meta(`The export is still being made. Check on it: ${again}`);
    }
  },
  exit: latest.status === 'error' ? EXIT.failure : undefined,
});

/**
 * Starts an export of the form's submissions, or checks on one. Checking
 * starts nothing, so it is never a replay.
 */
const begin = async (
  args: ExportArgs,
  formspree: Formspree,
): Promise<Created<SubmissionExport>> => {
  if (args.id) {
    const { export: checked } = await formspree.getExport(args.id);
    return { body: checked, replayed: false };
  }
  if (!args.form) {
    throw new Failed({
      code: 'MISSING_ARGUMENT',
      message: 'Say which form to export: formspree submissions export <form>',
      next: [
        {
          step: 'list_forms',
          detail: 'List the forms to find the one to export, by its id.',
          command: 'formspree forms list --json',
        },
      ],
    });
  }
  const started = await formspree.exportSubmissions(
    { form: args.form, format: args.format },
    { idempotencyKey: args.idempotencyKey },
  );
  return { body: started.body.export, replayed: started.replayed };
};

const handler = runner.run(async (args: ExportArgs, formspree) => {
  const { body: started, replayed } = await begin(args, formspree);
  const latest =
    args.wait && started.status === 'pending'
      ? await poll(formspree, started)
      : started;

  return result(latest, replayed);
});

export const command: Command<typeof builder> = {
  command: 'export [form]',
  describe: "Makes a file of a form's submissions and prints its link",
  builder: withExamples(builder, [
    [
      '$0 submissions export form_2pn3z4prqzza1 --format csv',
      'Waits for a CSV file, then prints its link',
    ],
    [
      '$0 submissions export form_2pn3z4prqzza1 --no-wait --json',
      'Starts the export and prints its id',
    ],
    [
      '$0 submissions export --id <export-id>',
      'Checks on an export, or gets a new link to its file',
    ],
  ]),
  handler,
};
