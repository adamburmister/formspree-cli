import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as layout from '../../layout.ts';
import * as projects from '../../projects.ts';
import * as runner from '../../runner.ts';

const builder = (yargs: Argv) =>
  runner.options(yargs).positional('project', {
    type: 'string',
    demandOption: true,
    describe: "The project's id",
  });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const found = await formspree.getProject(args.project);

  return {
    json: () => found,
    text: () => {
      layout.block([projects.line(found.project)]);
      layout.rows(projects.details(found.project));
    },
  };
});

export const command: Command<typeof builder> = {
  command: 'get <project>',
  describe: 'Shows a project',
  builder: withExamples(builder, [
    ['$0 projects get proj_2pn3r0jq7zz0t', 'Shows the project'],
  ]),
  handler,
};
