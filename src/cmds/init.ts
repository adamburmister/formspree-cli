import { writeFile } from 'node:fs/promises';
import { JSON_BY_DEFAULT } from '../agent.ts';
import type { Argv } from 'yargs';
import type { Command } from '../command.ts';
import { withExamples } from '../command.ts';
import * as log from '../log.ts';
import * as outcome from '../outcome.ts';
import { errorCode } from '../util.ts';

const FILE = 'formspree.json';

const builder = (yargs: Argv) =>
  yargs.option('json', {
    type: 'boolean',
    describe: `Print whether the file was created, as JSON. ${JSON_BY_DEFAULT}`,
  });

const handler = outcome.run(async () => {
  let created = true;
  try {
    await writeFile(FILE, '{}', { flag: 'wx' });
  } catch (error) {
    if (errorCode(error) !== 'EEXIST') throw error;
    created = false;
  }

  return {
    json: () => ({ created, file: FILE }),
    text: () =>
      log.success(created ? `${FILE} created` : `${FILE} already exists`),
  };
});

export const command: Command<typeof builder> = {
  command: 'init',
  describe: 'Creates a formspree.json file',
  builder: withExamples(builder, [
    ['$0 init', 'Creates an empty formspree.json here'],
  ]),
  handler,
};
