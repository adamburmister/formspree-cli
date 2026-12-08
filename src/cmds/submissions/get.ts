import type { Argv } from 'yargs';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as runner from '../../runner.ts';
import * as submissions from '../../submissions.ts';

const builder = (yargs: Argv) =>
  runner.options(yargs).positional('submission', {
    type: 'string',
    demandOption: true,
    describe: "The submission's id, sub_…",
  });

const handler = runner.run(async (args: Args<typeof builder>, formspree) => {
  const found = await formspree.getSubmission(args.submission);

  return {
    json: () => found,
    text: () => {
      console.log('');
      submissions.show(found.submission);
    },
  };
});

export const command: Command<typeof builder> = {
  command: 'get <submission>',
  describe: 'Shows one submission with its fields',
  builder: withExamples(builder, [
    ['$0 submissions get sub_2pbfeqrs7zzbx', 'Shows the submission'],
  ]),
  handler,
};
