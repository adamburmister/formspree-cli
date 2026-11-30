import chalk from 'chalk';
import type { Argv } from 'yargs';
import * as api from '../../api.ts';
import type { ApiResponse } from '../../api.ts';
import * as browser from '../../browser.ts';
import * as claims from '../../claim.ts';
import type { Args, Command } from '../../command.ts';
import { withExamples } from '../../command.ts';
import * as forms from '../../forms.ts';
import * as log from '../../log.ts';
import * as messages from '../../messages.ts';
import * as oauth from '../../oauth.ts';
import * as prompt from '../../prompt.ts';
import type {
  AccountsResponse,
  CreateFormBody,
  FormResponse,
  ProjectsResponse,
} from '../../types.ts';
import * as v1 from '../../v1.ts';

const builder = (yargs: Argv) =>
  forms
    .bodyOptions(v1.interactiveOption(v1.idempotencyOption(v1.options(yargs))))
    .positional('name', {
      type: 'string',
      describe: "The form's name",
    })
    .option('project', {
      type: 'string',
      describe: 'The project to create it in, by its id',
    })
    .option('project-name', {
      type: 'string',
      describe:
        'The project to create it in, by name. Made if missing. Without either, the form lands in "Default Project"',
    })
    .option('account', {
      type: 'string',
      describe:
        'The account to create it on, by its acct_ id. Needed only when you can use several',
    })
    .conflicts('project', ['project-name', 'account']);

type CreateArgs = Args<typeof builder>;

/** The questions a create was asked through, for it to finish off. */
interface Session {
  /** Stops the spinner, which says so if the form wasn't created. */
  settled(response: ApiResponse<FormResponse> | null): void;
  /** Ends the questions, once the form's details are under them. */
  close(): void;
}

/** The request body the options and answers add up to. */
const payload = (args: CreateArgs): CreateFormBody => {
  const data: CreateFormBody = forms.body(args);
  if (args.project !== undefined) data.project_id = args.project;
  if (args.projectName !== undefined) data.project = args.projectName;
  if (args.account !== undefined) data.account_id = args.account;
  return data;
};

/**
 * Creates the form and prints it: its details in a note, the HTML for it
 * bare, so it copies clean, and what's left to do in a box. With a
 * `session` the note is drawn as the last part of the questions. `data` is
 * the body when the caller has already built it, which reads --stdin.
 */
const create = async (
  args: CreateArgs,
  session?: Session,
  data: CreateFormBody = payload(args),
): Promise<void> => {
  const response = await v1.call<FormResponse>(
    args,
    {
      method: 'post',
      path: '/api/v1/forms',
      data,
      headers: v1.idempotencyHeaders(args),
    },
    { settled: session?.settled },
  );
  if (!response) return;

  v1.print(args, response, ({ form, next_steps }) => {
    if (v1.replayed(response)) {
      log.meta(
        'An earlier request used this idempotency key. Nothing new was created.',
      );
    }
    if (session) {
      forms.note(form, { guide: true });
      session.close();
    } else {
      forms.note(form);
      console.log('');
    }
    forms.embed(form);
    // The snippet is how to wire the endpoint, so that step isn't repeated.
    v1.nextSteps(next_steps, { rewrite: { wire_endpoint: null } });
  });
};

/**
 * Prints the claim link for a form: as JSON for a script, else opened in
 * the browser where there is one, and printed either way.
 */
const showClaim = async (
  args: CreateArgs,
  endpoint: string,
  url: string,
): Promise<void> => {
  messages.usingEndpoint(endpoint, { stderr: args.json });

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          claim_url: url,
          next_steps: [
            {
              step: 'claim_form',
              detail:
                'Give the user this link. Once they log in or sign up there, Formspree creates the form and shows its endpoint, for them to paste back.',
              url,
            },
            {
              step: 'or_log_in',
              detail:
                'Or log in, so the CLI creates forms itself and prints their endpoints.',
              command: 'formspree login --json',
            },
          ],
        },
        null,
        2,
      ),
    );
    return;
  }

  const opens = browser.available();
  log.progress(
    opens
      ? 'Not logged in. Opening this link in your browser to claim the form:'
      : 'Not logged in. Open this link in your browser to claim the form:',
  );
  console.log('');
  console.log(`  ${chalk.cyan(url)}`);
  console.log('');
  if (opens && !(await browser.open(url))) {
    log.meta("The browser didn't open. Open the link yourself.");
  }
  log.meta('Formspree creates the form once you log in or sign up there.');
};

/**
 * Says why the form needs a login, when a claim link can't hold it.
 */
const needsLogin = (problem: string): void => {
  log.meta(`${problem}, so creating this form needs a login.`, console.error);
};

/**
 * Handles a create that has no login or key to send: it asks for the
 * values when `asking`, then prints a link that makes the form once it's
 * opened and logged in on formspree.io. Resolves with `done` once the
 * command has nothing left to do.
 *
 * When a link can't hold the form as the options give it, it says why and
 * resolves with `done: false`: the caller carries on to offer a login.
 * `data` is then the form to create with, so the options aren't read
 * twice.
 */
const claim = async (
  args: CreateArgs,
  asking: boolean,
): Promise<{ done: true } | { done: false; data: CreateFormBody }> => {
  const endpoint = oauth.endpoint();
  const data = payload(args);
  const first = claims.link(endpoint, data);
  if ('problem' in first) {
    needsLogin(first.problem);
    return { done: false, data };
  }
  if (!asking) {
    await showClaim(args, endpoint, first.url);
    return { done: true };
  }

  let filled = args;
  await prompt.session(async (p) => {
    p.intro('New form');
    // Nothing is listed: there's no login to list accounts or projects.
    const answers = await forms.ask(p, {
      name: args.name,
      projectName: args.projectName,
      accounts: [],
      projects: [],
      claim: true,
    });
    filled = { ...args, ...answers };
    p.outro('Claim it in your browser with the link below.');
  });

  // Only the length can have changed what the link holds. The answers go
  // on to the offer to log in, so nothing is asked twice.
  const last = claims.link(endpoint, payload(filled));
  if ('problem' in last) {
    needsLogin(last.problem);
    await create(filled);
    return { done: true };
  }
  await showClaim(filled, endpoint, last.url);
  return { done: true };
};

const handler = v1.run(async (args: CreateArgs) => {
  // The options that say what the form is. With none of them, in a
  // terminal, the command asks instead. --project, --project-name and
  // --account only say where it goes: each answers its own question, and
  // the rest are still asked.
  const contents = [
    args.formKey,
    args.email,
    args.webhook,
    args.app,
    args.redirect,
    args.recaptcha,
    args.from,
    args.stdin,
  ];
  const asking = v1.asks(args, contents);

  // With no login to create it with, the form goes into a link instead.
  let data: CreateFormBody | undefined;
  if (!api.hasCredential(oauth.endpoint(), args.key)) {
    const claimed = await claim(args, asking);
    if (claimed.done) return;
    data = claimed.data;
  }

  if (!asking) {
    await create(args, undefined, data);
    return;
  }

  const owners = await v1.call<AccountsResponse>(args, {
    method: 'get',
    path: '/api/v1/accounts',
  });
  if (!owners) return;

  // The projects are only for the project question. A login that can't
  // list them can still name one.
  const placed = args.project !== undefined || args.projectName !== undefined;
  const listed = placed
    ? null
    : await v1.call<ProjectsResponse>(
        args,
        { method: 'get', path: '/api/v1/projects' },
        { optional: true },
      );

  await prompt.session(async (p) => {
    p.intro('New form');
    const answers = await forms.ask(p, {
      name: args.name,
      project: args.project,
      projectName: args.projectName,
      account: args.account,
      accounts: owners.data.accounts,
      projects: listed?.data.projects ?? [],
    });

    const spinner = p.spinner({ guide: false });
    spinner.start('Creating the form');
    await create(
      { ...args, ...answers },
      {
        settled: (response) => {
          // The note under it says so: no line of the spinner's own.
          if (response) {
            spinner.clear();
          } else {
            spinner.error('The form was not created');
          }
        },
        // The snippet is printed outside the prompts, so it copies clean.
        close: () => p.outro('Add it to your site with the HTML below.'),
      },
    );
  });
});

export const command: Command<typeof builder> = {
  command: 'create [name]',
  describe: 'Creates a form on Formspree',
  builder: withExamples(builder, [
    ['$0 forms create', 'Asks for each value, in a terminal'],
    [
      '$0 forms create "Contact" --email you@example.com',
      'Creates it from the options, with no questions',
    ],
    [
      '$0 forms create "Contact" --project proj_2pn3r0jq7zz0t --app slack --json',
      'In one project, printing the new form as JSON',
    ],
    [
      '$0 forms create "Contact" --email you@example.com --json',
      'With no login, prints a link that creates it once you log in on the web',
    ],
    [
      '$0 forms create --from contact.json',
      'Creates it from a JSON file, which can hold field rules',
    ],
  ]),
  handler,
};
