import type { Argv } from 'yargs';
import { JSON_BY_DEFAULT } from '../../agent.ts';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import { readConfig, writeConfig } from '../../config.ts';
import type { SiteConfig } from '../../config.ts';
import * as log from '../../log.ts';
import * as outcome from '../../outcome.ts';
import { Failed } from '../../outcome.ts';

const builder = (yargs: Argv) =>
  yargs
    .positional('key', {
      type: 'string',
      demandOption: true,
      describe: "The form's key in formspree.json",
    })
    .positional('name', {
      type: 'string',
      demandOption: true,
      describe: "The form's name",
    })
    .option('file', {
      type: 'string',
      default: 'formspree.json',
      describe: 'Path to the local `formspree.json` file',
    })
    .option('json', {
      type: 'boolean',
      describe: `Print what was added, as JSON. ${JSON_BY_DEFAULT}`,
    });

const handler = outcome.run((args: Args<typeof builder>) => {
  let config: SiteConfig;
  try {
    config = readConfig(args.file);
  } catch {
    throw new Failed({
      code: 'CONFIG_INVALID',
      message: `${args.file} could not be parsed`,
    });
  }
  const forms = (config.forms ??= {});

  if (forms[args.key]) {
    throw new Failed({
      code: 'ALREADY_EXISTS',
      message: `${log.variable(args.key)} already exists`,
    });
  }

  forms[args.key] = { name: args.name };
  writeConfig(args.file, config);

  return {
    json: () => ({ added: args.key, file: args.file }),
    text: () => log.success(`${log.variable(args.key)} added`),
  };
});

export const command: Command<typeof builder> = {
  command: 'add <key> <name>',
  describe: 'Adds a new form to config',
  builder: withExamples(builder, [
    [
      '$0 forms add contact "Contact"',
      'Adds a form with the key "contact" to formspree.json',
    ],
  ]),
  handler,
};
