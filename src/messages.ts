import chalk from 'chalk';
import * as log from './log.ts';
import * as terminal from './terminal.ts';
import { DEFAULT_ENDPOINT } from './oauth.ts';

/**
 * Says which server is in use when it isn't formspree.io, so a stray
 * FORMSPREE_API_URL (say, from a project's .env) can't redirect a login
 * unnoticed. With `stderr` it stays out of stdout, which --json keeps for
 * the response.
 */
export const usingEndpoint = (
  endpoint: string,
  { stderr = false }: { stderr?: boolean | undefined } = {},
): void => {
  if (endpoint === DEFAULT_ENDPOINT) return;
  // Piped, stdout is the command's output and nothing else.
  if (stderr || !terminal.styled(process.stdout)) {
    console.error(chalk.gray(`Using ${endpoint} (FORMSPREE_API_URL)`));
    return;
  }
  log.meta(`Using ${log.variable(endpoint)} (FORMSPREE_API_URL)`);
};

export const loginRequired = (reason: string): void => {
  log.error(reason);
  console.error('');
  console.error(`  Run ${chalk.gray('$')} formspree login`);
  console.error('');
};
