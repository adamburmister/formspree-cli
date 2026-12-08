import type { Argv } from 'yargs';
import { JSON_BY_DEFAULT } from '../../agent.ts';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as input from '../../input.ts';
import * as log from '../../log.ts';
import { EXIT } from '../../failure.ts';
import { Failed } from '../../outcome.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  input
    .options(
      yargs
        .positional('form', {
          type: 'string',
          demandOption: true,
          describe: "The form's id, form_…, or its hashid",
        })
        .positional('fields', {
          type: 'string',
          array: true,
          describe: 'The submission, as name=value pairs',
        }),
      'A JSON file holding the submission. Pairs win',
    )
    .option('json', {
      type: 'boolean',
      describe: `Print the API response as JSON. ${JSON_BY_DEFAULT}`,
    });

type ValidateArgs = Args<typeof builder>;

/**
 * The submission: the --from or --stdin JSON, with each name=value pair
 * set over it. A name given twice becomes a list, as in an HTML form.
 *
 * A field can be named anything, "constructor" and "__proto__" included,
 * so names are collected in a Map and defined as own properties rather
 * than read from or assigned through the object's prototype.
 */
const submission = (args: ValidateArgs): Record<string, unknown> => {
  const data = input.read(args);
  const values = new Map<string, string | string[]>();

  for (const pair of args.fields ?? []) {
    const at = pair.indexOf('=');
    if (at < 1) {
      throw new Failed({
        code: 'INVALID_INPUT',
        message: `${pair} is not a name=value pair, like email=ada@example.com`,
      });
    }
    const name = pair.slice(0, at);
    const value = pair.slice(at + 1);
    const earlier = values.get(name);
    values.set(name, earlier === undefined ? value : [earlier, value].flat());
  }

  for (const [name, value] of values) {
    Object.defineProperty(data, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return data;
};

const handler = runner.run(async (args: ValidateArgs, formspree) => {
  const result = await formspree.validateSubmission(
    args.form,
    submission(args),
  );

  return {
    json: () => result,
    text: () => {
      if (result.valid) {
        log.success('The submission is valid');
        return;
      }

      log.error('The submission is not valid');
      console.error('');
      for (const error of result.errors) {
        console.error(`  ${log.variable(error.field)}: ${error.message}`);
      }
      console.error('');
    },
    exit: result.valid ? undefined : EXIT.failure,
  };
});

export const command: Command<typeof builder> = {
  command: 'validate <form> [fields..]',
  describe:
    "Checks a submission against a form's rules, storing nothing. Needs no login",
  builder: withExamples(builder, [
    [
      '$0 forms validate xyzabcde email=ada@example.com message=Hello',
      "Checks a submission against the form's rules, without sending it",
    ],
  ]),
  handler,
};
