/**
 * Calls a command's handler with only the arguments a test cares about.
 * yargs fills in the rest in real use.
 */
export const run = <A>(
  command: { handler: (args: A) => void | Promise<void> },
  args: Partial<A> = {},
): void | Promise<void> => command.handler(args as A);
