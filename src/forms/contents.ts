import type { Argv, InferredOptionTypes } from 'yargs';
import * as input from '../input.ts';
import * as prompt from '../prompt.ts';
import type { Prompts } from '../prompt.ts';
import type { ActionInput, FormBody } from '../types.ts';
import { isObject } from '../util.ts';

/**
 * The options that set a form's contents (see CONTEXT.md), apart from
 * --from and --stdin. A form's name and placement are not among them.
 */
const OPTIONS = {
  'form-key': {
    type: 'string',
    describe: "The form's key, for /p/<project_id>/f/<key>",
  },
  email: {
    type: 'string',
    array: true,
    describe: 'Email submissions to this address. Repeat for several',
  },
  webhook: {
    type: 'string',
    describe: 'POST submissions to this URL',
  },
  app: {
    type: 'string',
    array: true,
    describe:
      'Send submissions to this app, connected later in the dashboard. Repeat for several',
  },
  redirect: {
    type: 'string',
    describe: 'Where to send people after they submit',
  },
  recaptcha: {
    type: 'boolean',
    describe: 'Turn reCAPTCHA on, or off with --no-recaptcha',
  },
} as const;

type Parsed = InferredOptionTypes<typeof OPTIONS>;

/** `form-key` as `formKey`: the name yargs also gives an option. */
type Camel<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<Camel<Tail>>}`
  : S;

/** What the content options parse to, under the names a handler reads. */
export type Contents = {
  [K in keyof Parsed & string as Camel<K>]?: Parsed[K];
};

/** What a command that takes the content options is given. */
type ContentArgs = Contents & input.Source;

/** What the questions set: every content but the form key. */
export type Answers = Omit<Contents, 'formKey'>;

/** The content options, and --from and --stdin for a whole form as JSON. */
export const options = <T>(yargs: Argv<T>) =>
  input.options(
    yargs.options(OPTIONS),
    'A JSON file with the form as in formspree.json (name, key, fields, captcha, actions), plus redirect. Flags win',
  );

/** Each content option's value, when it was given. */
type Values = { [K in keyof Contents]-?: NonNullable<Contents[K]> };

/** What a content option sets: the form's fields, and its actions. */
interface Target {
  data: FormBody;
  actions: ActionInput[];
}

/**
 * How each content option sets the request body: a field of the form, or
 * an action. Typed by the options, so an option with no entry here does
 * not compile. The entries run in this order, so it is the order of the
 * body's fields and of its actions.
 */
const SET: {
  [K in keyof Values]: (value: Values[K], target: Target) => void;
} = {
  formKey: (key, { data }) => {
    data.key = key;
  },
  email: (to, { actions }) => {
    if (to.length) actions.push({ type: 'email', to });
  },
  webhook: (url, { actions }) => {
    actions.push({ type: 'webhook', url });
  },
  app: (apps, { actions }) => {
    for (const app of apps) actions.push({ app });
  },
  redirect: (url, { data }) => {
    data.redirect = url;
  },
  recaptcha: (on, { data }) => {
    data.captcha = on ? { type: 'recaptcha' } : null;
  },
};

const NAMES = Object.keys(SET) as (keyof Values)[];

/**
 * Whether the command line gave any of the form's contents. A create that
 * was given some asks no questions.
 */
export const given = (args: ContentArgs): boolean =>
  input.given(args) || NAMES.some((name) => args[name] !== undefined);

/**
 * What makes two actions the same kind: the API takes one of each. It's
 * undefined for an entry that isn't an action at all, which a file can
 * hold: that's of no kind, so no flag replaces it, and it's sent on for
 * the API to refuse.
 */
const kindOf = (item: unknown): string | undefined => {
  if (!isObject(item)) return undefined;
  if ('app' in item) return `app:${String(item.app)}`;
  return typeof item.type === 'string' ? item.type : undefined;
};

/**
 * The request body for a create or update: the --from or --stdin JSON,
 * with the name and each content option set over it. A flag's action
 * replaces the JSON's action of the same type or app, since the API takes
 * one of each.
 */
export const body = (
  args: ContentArgs & { name?: string | undefined },
): FormBody => {
  // Whatever the file holds is sent as it is: the API says what's wrong.
  const data = input.read(args) as FormBody;
  const actions: ActionInput[] = [];
  const target: Target = { data, actions };

  const set = <K extends keyof Values>(name: K): void => {
    const value = args[name];
    if (value !== undefined) SET[name](value as Values[K], target);
  };

  if (args.name !== undefined) data.name = args.name;
  for (const name of NAMES) set(name);

  if (actions.length) {
    const named = new Set(actions.map(kindOf));
    const kept = (Array.isArray(data.actions) ? data.actions : []).filter(
      (item) => !named.has(kindOf(item)),
    );
    data.actions = [...kept, ...actions];
  }

  return data;
};

const split = (answer: string): string[] =>
  answer.split(/[\s,]+/).filter(Boolean);

// The apps the API takes as an { app } action, for the question to list:
// the id the API and --app know each by, and the name people know it by.
// They mirror the server's list, so an app added there is missing here
// until this is updated; --app still takes it.
const APPS: Readonly<Record<string, string>> = {
  activecampaign: 'ActiveCampaign',
  airtable: 'Airtable',
  asana: 'Asana',
  constantcontact: 'Constant Contact',
  convertkit: 'ConvertKit',
  discord: 'Discord',
  freshdesk: 'Freshdesk',
  github: 'GitHub',
  gladly: 'Gladly',
  googlesheets: 'Google Sheets',
  gorgias: 'Gorgias',
  hubspot: 'HubSpot',
  klaviyo: 'Klaviyo',
  linear: 'Linear',
  mailchimp: 'Mailchimp',
  mailerlite: 'MailerLite',
  notion: 'Notion',
  pipedrive: 'Pipedrive',
  salesforce: 'Salesforce',
  slack: 'Slack',
  stripe: 'Stripe',
  telegram: 'Telegram',
  trello: 'Trello',
  zapier: 'Zapier',
  zendesk: 'Zendesk',
};

// Validation for the prompts: what the API would refuse is caught at the
// question, not after the whole form is filled in.
const emailsOrNothing = (value: string | undefined): string | undefined => {
  const valid = split(value ?? '').every((address) =>
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address),
  );
  return valid ? undefined : 'Enter email addresses, with commas between them';
};

const urlOrNothing = (value: string | undefined): string | undefined => {
  const url = prompt.entered(value);
  if (!url || /^https?:\/\/\S+$/.test(url)) return undefined;
  return 'Enter a URL that starts with http:// or https://';
};

/**
 * Asks for a new form's contents, apart from the form key: few forms need
 * one, and --form-key is there for those. Each can be left as it is.
 */
export const ask = async (p: Prompts): Promise<Answers> => {
  const answers: Answers = {};

  const emails = prompt.entered(
    await p.text({
      message: 'Email submissions to (optional)',
      placeholder: 'you@example.com, team@example.com',
      validate: emailsOrNothing,
    }),
  );
  if (emails) answers.email = split(emails);

  answers.webhook = prompt.entered(
    await p.text({
      message: 'Webhook URL (optional)',
      placeholder: 'https://example.com/hook',
      validate: urlOrNothing,
    }),
  );

  const apps = await p.multiselect<string>({
    message: 'Apps to connect (optional)',
    options: Object.entries(APPS).map(([app, label]) => ({
      value: app,
      label,
      // What --app takes for it.
      hint: app,
    })),
    required: false,
    maxItems: 10,
  });
  if (apps.length) answers.app = apps;

  answers.redirect = prompt.entered(
    await p.text({
      message: 'Redirect after submitting (optional)',
      placeholder: 'https://example.com/thanks',
      validate: urlOrNothing,
    }),
  );

  // Off is where a new form starts, so that's where the question does.
  answers.recaptcha = await p.select<boolean>({
    message: 'reCAPTCHA',
    options: [
      { value: true, label: 'On' },
      { value: false, label: 'Off' },
    ],
    initialValue: false,
  });

  return answers;
};
