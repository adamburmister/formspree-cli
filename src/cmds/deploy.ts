import deployment from '@formspree/deploy';
import { JSON_BY_DEFAULT } from '../agent.ts';
import type { DeployResponse } from '@formspree/deploy';
import chalk from 'chalk';
import type { Argv } from 'yargs';
import type { Args, Command } from '../command.ts';
import { withExamples } from '../command.ts';
import * as layout from '../layout.ts';
import * as log from '../log.ts';
import * as outcome from '../outcome.ts';
import { Failed } from '../outcome.ts';
import * as spin from '../spinner.ts';
import { userAgent } from '../version.ts';

/** What the server found wrong with the configuration, a line each. */
const errorLines = ({ code, errors = [] }: DeployResponse['data']): string[] =>
  errors.map((error, index) => {
    const field =
      code === 'CONFIG_VALIDATION_ERROR' ? `${chalk.cyan(error.field)} ` : '';
    return `${index + 1}) ${field}${error.message}`;
  });

const printDeployLog = ({ log: lines }: DeployResponse['data']): void => {
  if (lines) layout.block(lines.map((line, index) => `${index + 1}) ${line}`));
};

// Keys whose values are secrets, so must come from the environment.
const SENSITIVE_KEYS = new Set([
  'apiKey',
  'apiSecret',
  'secretKey',
  'apiToken',
]);
const ENV_REFERENCE = /^\$([A-Za-z0-9_]+)$/;
// Each $NAME in the configuration's text. The deploy fills in these, and
// --env-allow checks these, so both must use this one pattern.
const ENV_NAMES = /\$([A-Za-z0-9_]+)/g;

// Where --env-allow is read from when the flag is not given.
const ENV_ALLOW_VARIABLE = 'FORMSPREE_DEPLOY_ENV_ALLOW';
// A pattern of --env-allow: an exact name, or a prefix and a `*`. A
// bare `*` would allow every variable, so it is not a pattern.
const ALLOW_PATTERN = /^[A-Za-z0-9_]+\*?$/;
// The CLI's own credentials and settings. A prefix such as FORMSPREE_*
// never allows them: --env-allow must name each one exactly.
const CLI_VARIABLES: ReadonlySet<string> = new Set([
  'FORMSPREE_DEPLOY_KEY',
  'FORMSPREE_API_KEY',
  ENV_ALLOW_VARIABLE,
]);

const builder = (yargs: Argv) =>
  yargs
    .option('config', {
      alias: 'c',
      type: 'string',
      describe: 'Site configuration',
    })
    .option('key', {
      alias: 'k',
      type: 'string',
      describe: 'Deploy key',
    })
    .option('endpoint', {
      alias: 'e',
      type: 'string',
      describe: 'API endpoint',
    })
    .option('force', {
      alias: 'f',
      type: 'boolean',
      default: false,
      describe:
        'Skip verifying that secrets reference environment variables and force the deployment via the API',
    })
    .option('env-allow', {
      type: 'string',
      array: true,
      describe: `Only let $NAME in the configuration read these environment variables: exact names, or prefixes that end in *, separated by commas. A bare * is not allowed. A prefix never allows FORMSPREE_DEPLOY_KEY, FORMSPREE_API_KEY, or ${ENV_ALLOW_VARIABLE}: name them exactly. Defaults to ${ENV_ALLOW_VARIABLE}. Without either, any variable can be read`,
    })
    .option('file', {
      type: 'string',
      default: 'formspree.json',
      describe: 'Path to the local `formspree.json` file',
    })
    .option('json', {
      type: 'boolean',
      describe: `Print the deployment's result as JSON. ${JSON_BY_DEFAULT}`,
    });

type DeployArgs = Args<typeof builder>;

/** The configuration parsed, or a failure that says it can't be. */
const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new Failed({
      code: 'CONFIG_INVALID',
      message: 'Configuration could not be parsed',
    });
  }
};

type Leaf = string | number | boolean | null;

/**
 * Calls `visit` with the key and value of every leaf of a JSON value:
 * each property that isn't itself an object or an array. Leaves directly
 * inside an array have no key, so they're skipped.
 */
const traverse = (
  value: unknown,
  visit: (key: string, value: Leaf) => void,
): void => {
  if (value === null || typeof value !== 'object') return;

  if (Array.isArray(value)) {
    for (const element of value) traverse(element, visit);
    return;
  }

  for (const [key, child] of Object.entries(value)) {
    if (child !== null && typeof child === 'object') {
      traverse(child, visit);
    } else {
      visit(key, child as Leaf);
    }
  }
};

/** Fails unless every secret in the configuration names a variable. */
const checkSecrets = (config: unknown): void => {
  const invalidKeys: string[] = [];
  traverse(config, (key, value) => {
    if (SENSITIVE_KEYS.has(key) && !ENV_REFERENCE.test(String(value))) {
      invalidKeys.push(key);
    }
  });
  if (!invalidKeys.length) return;

  throw new Failed({
    code: 'CONFIG_INVALID',
    message: `The following properties must reference environment variables: ${invalidKeys.join(', ')}`,
    next: [
      {
        step: 'reference_env',
        detail:
          'Set each property to $NAME, the name of an environment variable that holds its value. The -f flag overrides this check.',
      },
    ],
    extra: { properties: invalidKeys },
  });
};

/**
 * The configuration with each $NAME replaced by that variable's value.
 * Variables that aren't defined are reported together. The text already
 * parses, so every $NAME is inside a JSON string: each value goes in
 * escaped, so a quote or a backslash in it stays part of that string.
 */
const withSecrets = (raw: string): unknown => {
  const undefinedEnvRefs: string[] = [];
  const replaced = raw.replace(ENV_NAMES, (_match, variableName: string) => {
    const value = process.env[variableName];
    if (value) return JSON.stringify(value).slice(1, -1);
    undefinedEnvRefs.push(variableName);
    return 'undefined';
  });
  if (undefinedEnvRefs.length) {
    throw new Failed({
      code: 'CONFIG_INVALID',
      message: `The following environment variables were referenced but are not defined: ${undefinedEnvRefs.join(', ')}`,
      extra: { variables: undefinedEnvRefs },
    });
  }
  return parse(replaced);
};

/** Which variables `$NAME` can read, and where that list came from. */
interface AllowList {
  patterns: readonly string[];
  source: string;
}

/**
 * The patterns of --env-allow, or of FORMSPREE_DEPLOY_ENV_ALLOW without
 * the flag. Undefined when neither is set: then any variable can be read.
 */
const allowList = (args: DeployArgs): AllowList | undefined => {
  const fromVariable = process.env[ENV_ALLOW_VARIABLE];
  const given = args.envAllow ?? (fromVariable ? [fromVariable] : undefined);
  if (!given) return undefined;
  const source = args.envAllow ? '--env-allow' : ENV_ALLOW_VARIABLE;

  const patterns = given
    .flatMap((value) => value.split(','))
    .map((p) => p.trim());
  const invalid = patterns.filter((pattern) => !ALLOW_PATTERN.test(pattern));
  if (patterns.length && !invalid.length) return { patterns, source };

  throw new Failed({
    code: 'INVALID_USAGE',
    message: `${source} takes names of environment variables, or prefixes that end in *, separated by commas`,
    extra: { patterns: invalid },
    details: invalid.map((pattern) => `Not valid: ${JSON.stringify(pattern)}`),
  });
};

/** Fails if the configuration names a variable that the list leaves out. */
const checkAllowed = (raw: string, { patterns, source }: AllowList): void => {
  const allows = (name: string): boolean =>
    patterns.some((pattern) =>
      pattern.endsWith('*')
        ? !CLI_VARIABLES.has(name) && name.startsWith(pattern.slice(0, -1))
        : name === pattern,
    );
  const names = [...raw.matchAll(ENV_NAMES)].map(([, name]) => name!);
  const refused = [...new Set(names)].filter((name) => !allows(name));
  if (!refused.length) return;

  throw new Failed({
    code: 'ENV_NOT_ALLOWED',
    message: `The configuration references environment variables that ${source} does not allow: ${refused.join(', ')}`,
    next: [
      {
        step: 'allow_env',
        detail: `Use only the variables that ${source} allows, or add these to it.`,
      },
    ],
    extra: { variables: refused, allowed: patterns },
  });
};

/** The configuration to deploy, checked, with its secrets filled in. */
const readConfig = (args: DeployArgs): unknown => {
  const allowed = allowList(args);
  const raw = args.config || deployment.getRawConfig(args);
  if (!raw) {
    throw new Failed({
      code: 'CONFIG_MISSING',
      message: 'Configuration not provided',
      next: [
        {
          step: 'create_config',
          detail: 'Create a formspree.json to deploy.',
          command: 'formspree init',
        },
      ],
    });
  }
  const parsed = parse(raw);
  if (!args.force) checkSecrets(parsed);
  if (allowed) checkAllowed(raw, allowed);
  return withSecrets(raw);
};

/** The deploy key, from -k or from the environment. Fails without one. */
const deployKey = (args: DeployArgs): string => {
  const key = args.key || deployment.getDeployKey(args);
  if (key) return key;
  throw new Failed({
    code: 'DEPLOY_KEY_REQUIRED',
    message: 'Deploy key is required',
    next: [
      {
        step: 'set_deploy_key',
        detail:
          'Set FORMSPREE_DEPLOY_KEY to the deploy key found under "Settings" in the dashboard, or pass it with -k.',
      },
    ],
  });
};

/** How a deployment ended, from the server's answer. */
const ending = ({ status, data }: DeployResponse): outcome.Result => {
  if (status === 200) {
    return {
      json: () => data,
      text: () => {
        log.success(`Deployment succeeded ${chalk.gray(`(${data.id})`)}`);
        printDeployLog(data);
      },
    };
  }
  if (status === 401) {
    throw new Failed({
      code: 'INVALID_DEPLOY_KEY',
      message: 'Deploy key is not valid',
    });
  }
  if (status === 422) {
    throw new Failed({
      code: 'DEPLOY_FAILED',
      message: 'Deployment failed',
      // What the server found wrong with the configuration.
      extra: { status, reason: data.code, errors: data.errors ?? [] },
      details: errorLines(data),
    });
  }
  throw new Failed({
    code: 'DEPLOY_FAILED',
    message: 'Deployment failed',
    retryable: status >= 500,
    extra: { status },
  });
};

/** Sends the deployment, under a spinner. */
const send = async (
  request: Parameters<typeof deployment.request>[0],
): Promise<DeployResponse> => {
  const spinner = spin.start('Deploying');
  try {
    return await deployment.request(request);
  } catch {
    throw new Failed({
      code: 'DEPLOY_FAILED',
      message: 'Deployment failed unexpectedly',
      retryable: true,
    });
  } finally {
    spinner.clear();
  }
};

const handler = outcome.run(async (args: DeployArgs) => {
  const config = readConfig(args);
  const key = deployKey(args);
  const endpoint = args.endpoint || 'https://formspree.io';
  return ending(
    await send({ endpoint, config, force: args.force, key, userAgent }),
  );
});

export const command: Command<typeof builder> = {
  command: 'deploy',
  describe: 'Deploys formspree.json',
  builder: withExamples(builder, [
    [
      '$0 deploy -k <deploy-key>',
      'Deploys the formspree.json in this directory',
    ],
    [
      "$0 deploy --env-allow 'FORMSPREE_*'",
      'Lets the configuration read only variables whose names start with FORMSPREE_',
    ],
    [
      '$0 deploy --json',
      'Prints the result as JSON, with the key in FORMSPREE_DEPLOY_KEY',
    ],
  ]),
  handler,
};
