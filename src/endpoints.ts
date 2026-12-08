import chalk from 'chalk';
import * as log from './log.ts';
import * as terminal from './terminal.ts';

/** The endpoint a run talks to unless FORMSPREE_API_URL names another. */
export const DEFAULT = 'https://formspree.io';

/**
 * The endpoint this run talks to: $FORMSPREE_API_URL (for development
 * against a review app), else formspree.io. Trailing slashes are dropped
 * so credentials are keyed consistently.
 */
export const current = (): string =>
  (process.env.FORMSPREE_API_URL || DEFAULT).replace(/\/+$/, '');

/**
 * Says which endpoint is in use when it isn't formspree.io, so a stray
 * FORMSPREE_API_URL (say, from a project's .env) can't redirect a login
 * unnoticed. `print` is where the command's progress goes. On stdout at a
 * terminal the notice is styled like the lines around it. Anywhere else it
 * is a plain line on stderr, since piped, stdout is the command's output
 * and nothing else.
 */
export const notice = (endpoint: string, print: log.Print): void => {
  if (endpoint === DEFAULT) return;
  if (print === console.log && terminal.styled(process.stdout)) {
    log.meta(`Using ${log.variable(endpoint)} (FORMSPREE_API_URL)`);
    return;
  }
  console.error(chalk.gray(`Using ${endpoint} (FORMSPREE_API_URL)`));
};
