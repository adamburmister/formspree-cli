import type { CommandModule } from 'yargs';
import { command as remove } from './submissions/delete.ts';
import { command as get } from './submissions/get.ts';
import { command as list } from './submissions/list.ts';

export const command: CommandModule = {
  command: 'submissions <command>',
  describe: "Read and delete a form's submissions",
  builder: (yargs) =>
    yargs
      .command(remove)
      .command(get)
      .command(list)
      .example([
        [
          '$0 submissions list form_2pn3z4prqzza1',
          "Shows a form's newest submissions",
        ],
        [
          '$0 submissions list --help',
          "Shows one command's options and examples",
        ],
      ]),
  handler: () => {},
};
