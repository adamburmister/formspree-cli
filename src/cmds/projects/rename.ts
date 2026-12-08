import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as log from '../../log.ts';
import * as projects from '../../projects.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  runner
    .options(yargs)
    .positional('project', {
      type: 'string',
      demandOption: true,
      describe: "The project's id",
    })
    .positional('name', {
      type: 'string',
      demandOption: true,
      describe: 'Its new name',
    });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const renamed = await formspree.updateProject(args.project, {
    name: args.name,
  });

  return {
    json: () => renamed,
    text: () =>
      log.success(`Project renamed: ${projects.line(renamed.project)}`),
  };
});

export const command: Command<typeof builder> = {
  command: 'rename <project> <name>',
  describe: 'Renames a project',
  builder: withExamples(builder, [
    [
      '$0 projects rename proj_2pn3r0jq7zz0t "Docs site"',
      'Renames the project',
    ],
  ]),
  handler,
};
