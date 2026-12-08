import deployment from '@formspree/deploy';
import { JSON_BY_DEFAULT } from '../agent.ts';
import type { DeployResponse } from '@formspree/deploy';
import chalk from 'chalk';
import type { Argv } from 'yargs';
import type { Args, Command } from '../command.ts';
import { withExamples } from '../command.ts';
import * as log from '../log.ts';
import * as outcome from '../outcome.ts';
import { Failed } from '../outcome.ts';
import * as spin from '../spinner.ts';
import { traverse } from '../traverse.ts';
import { userAgent } from '../version.ts';

/** What the server found wrong with the configuration, a line each. */
const errorLines = ({ code, errors = [] }: DeployResponse['data']): string[] =>
  errors.map((error, index) => {
    const field =
      code === 'CONFIG_VALIDATION_ERROR' ? `${chalk.cyan(error.field)} ` : '';
    return `${index + 1}) ${field}${error.message}`;
  });

const printDeployLog = ({ log: lines }: DeployResponse['data']): void => {
  if (!lines) return;

  console.log('');
  lines.forEach((line, index) => {
    console.log(`  ${index + 1}) ${line}`);
  });
  console.log('');
};

// Keys whose values are secrets, so must come from the environment.
const SENSITIVE_KEYS = new Set([
  'apiKey',
  'apiSecret',
  'secretKey',
  'apiToken',
]);
const ENV_REFERENCE = /^\$([A-Za-z0-9_]+)$/;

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
    .option('file', {
      type: 'string',
      default: 'formspree.json',
      describe: 'Path to the local `formspree.json` file',
    })
    .option('json', {
      type: 'boolean',
      describe: `Print the deployment's result as JSON. ${JSON_BY_DEFAULT}`,
    });

const handler = outcome.run(async (args: Args<typeof builder>) => {
  const rawConfig = args.config || deployment.getRawConfig(args);
  const endpoint = args.endpoint || 'https://formspree.io';

  if (!rawConfig) {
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

  let parsedRawConfig: unknown;

  try {
    parsedRawConfig = JSON.parse(rawConfig);
  } catch {
    throw new Failed({
      code: 'CONFIG_INVALID',
      message: 'Configuration could not be parsed',
    });
  }

  // Traverse the config and validate that certain specially-named keys
  // reference environment variables.
  const invalidKeys: string[] = [];

  traverse(parsedRawConfig, (key, value) => {
    if (SENSITIVE_KEYS.has(key) && !ENV_REFERENCE.test(String(value))) {
      invalidKeys.push(key);
    }
  });

  if (!args.force && invalidKeys.length > 0) {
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
  }

  // Replace environment variable $-references with the actual values.
  // References to variables that aren't defined are collected and
  // reported together.
  const undefinedEnvRefs: string[] = [];

  const rawConfigWithSecrets = rawConfig.replace(
    /\$([A-Za-z0-9_]+)/gi,
    (_match, variableName: string) => {
      const value = process.env[variableName];
      if (value) return value;
      undefinedEnvRefs.push(variableName);
      return 'undefined';
    },
  );

  if (undefinedEnvRefs.length > 0) {
    throw new Failed({
      code: 'CONFIG_INVALID',
      message: `The following environment variables were referenced but are not defined: ${undefinedEnvRefs.join(', ')}`,
      extra: { variables: undefinedEnvRefs },
    });
  }

  let config: unknown;

  try {
    config = JSON.parse(rawConfigWithSecrets);
  } catch {
    throw new Failed({
      code: 'CONFIG_INVALID',
      message: 'Configuration could not be parsed',
    });
  }

  const key = args.key || deployment.getDeployKey(args);

  if (!key) {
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
  }

  const spinner = spin.start('Deploying');
  let response: DeployResponse;
  try {
    response = await deployment.request({
      endpoint,
      config,
      force: args.force,
      key,
      userAgent,
    });
  } catch {
    throw new Failed({
      code: 'DEPLOY_FAILED',
      message: 'Deployment failed unexpectedly',
      retryable: true,
    });
  } finally {
    spinner.clear();
  }
  const { status, data } = response;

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
      '$0 deploy --json',
      'Prints the result as JSON, with the key in FORMSPREE_DEPLOY_KEY',
    ],
  ]),
  handler,
};
