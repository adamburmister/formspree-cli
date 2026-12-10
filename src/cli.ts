#!/usr/bin/env node
import { config as loadEnv } from 'dotenv';
import yargs from 'yargs';
import { hideBin, Parser } from 'yargs/helpers';
import { command as deploy } from './cmds/deploy.ts';
import { command as forms } from './cmds/forms.ts';
import { command as init } from './cmds/init.ts';
import { command as login } from './cmds/login.ts';
import { command as logout } from './cmds/logout.ts';
import { command as open } from './cmds/open.ts';
import { command as projects } from './cmds/projects.ts';
import { command as submissions } from './cmds/submissions.ts';
import { command as whoami } from './cmds/whoami.ts';
import * as log from './log.ts';
import * as outcome from './outcome.ts';
import { Failed } from './outcome.ts';
import * as terminal from './terminal.ts';
import { commandOf, explain } from './usage.ts';
import { version } from './version.ts';
import { REFRESH, versionCheck } from './version_check.ts';
import { refresh } from './version_refresh.ts';

// A project's .env supplies deploy keys and the secrets formspree.json
// refers to. Quiet: dotenv would otherwise announce itself on stdout.
loadEnv({ quiet: true });

terminal.assumeWidth(process.stdout);
terminal.assumeWidth(process.stderr);

const argv = hideBin(process.argv);

// Started detached by the version check: ask the registry, and nothing else.
if (argv[0] === REFRESH) {
  await refresh();
  process.exit();
}

// JSON or text, decided once for the whole run. An agent reading the output
// gets JSON without asking for it; --json and --no-json say which, whoever
// is asking. It is decided before yargs parses, so a command line that
// yargs refuses is reported the same way.
const json = outcome.json(argv);

// Whether this run's text is dressed: in a terminal, every run that prints
// text starts with the banner and the version line. JSON is never dressed.
// Nor are `--version` and `open --url`, which print one value for a script
// to use as it is. Piped, the output is the command's alone. The flags are
// read as yargs reads them, so `--url=true` counts too.
const { url, version: versionAsked } = Parser([...argv], {
  boolean: ['url', 'version'],
  configuration: { 'populate--': true },
});
const dressed =
  !json && !url && !versionAsked && terminal.styled(process.stdout);

// The banner heads any command, its help, or what was wrong with the
// command line.
if (dressed) console.log(`\n${log.banner()}\n`);

const cli = yargs(argv)
  .scriptName('formspree')
  .version(version)
  // An option that can repeat takes one value each time, so the words
  // after it are still the command's own: `--email a@b.c Contact`.
  .parserConfiguration({ 'greedy-arrays': false })
  .usage('$0 <command>')
  // Piped somewhere, help isn't wrapped: each option and each example's
  // command stays on one line, to be read or copied whole.
  .wrap(
    terminal.styled(process.stdout)
      ? Math.min(120, yargs().terminalWidth())
      : null,
  )
  .example([
    ['$0 forms create "Contact" --email you@example.com', 'Creates a form'],
    ['$0 forms list --json', 'Lists your forms as JSON'],
    ['$0 forms create --help', "Shows one command's options and examples"],
  ])
  .command(deploy)
  .command(init)
  .command(login)
  .command(logout)
  .command(forms)
  .command(projects)
  .command(submissions)
  .command(open)
  .command(whoami)
  .demandCommand()
  // A mistyped option or command stops the command, rather than being
  // dropped and leaving it to run without what was asked for.
  .strict()
  .recommendCommands()
  .help()
  .alias('help', 'h')
  .option('skip-version-check', {
    type: 'boolean',
    describe: 'Skip checking the npm registry for updates',
  })
  .middleware((args) => {
    args.json = json;
    if (!dressed) return;

    log.preamble();

    if (!args.skipVersionCheck) versionCheck();
  });

// The commands that only hold others: `forms <command>` is named `forms`.
const groups = [forms, projects, submissions].map((group) =>
  String(group.command).replace(/ .*/, ''),
);

/**
 * Whether no command was named to run: a bare `formspree`, or a group
 * like `formspree forms` with nothing after it, whatever options came
 * with either.
 */
const namesNoCommand = (): boolean => {
  const words = argv.filter((arg) => !arg.startsWith('-'));
  const [first] = words;
  return first === undefined || (words.length === 1 && groups.includes(first));
};

/**
 * The help for the command being run, read for what an error needs: its
 * line of usage, and the names of the options it takes.
 */
const helpFacts = (): { usage: string | undefined; options: string[] } => {
  let help = '';
  cli.showHelp((text) => {
    help = text;
  });

  return {
    usage: help.split('\n').find((line) => line.trim()),
    options: [
      ...new Set(
        [...help.matchAll(/--([a-z][a-z-]+)/g)].map(([, name]) => name),
      ),
    ].filter((name) => name !== undefined),
  };
};

// yargs would print the command's whole help, then the error, and exit
// with 1. This says what's wrong and what was probably meant in a few
// lines, exits with the code for a command line that can't be used, and
// prints JSON with --json. Naming no command at all still gets the help:
// that's what was asked for, more or less.
cli.fail((message, error) => {
  // A bug in a command. yargs ignores what this throws, and parse()
  // rejects with the bug itself, which ends the run with its stack.
  if (!message && error) {
    if (json) outcome.unexpected(error);
    return;
  }

  const { usage, options } = helpFacts();
  const command = usage ? commandOf(usage) : 'formspree';

  if (!json && namesNoCommand()) {
    cli.showHelp('error');
    console.error('');
  }
  throw new Failed({
    code: 'INVALID_USAGE',
    message: explain(message, options, usage),
    next: [
      {
        step: 'see_help',
        detail: 'See what the command takes, with examples.',
        command: `${command} --help`,
      },
    ],
  });
});

// What yargs refused is reported as a command's failure is.
await outcome.attempt({ json }, async () => {
  await cli.parse();
});
