import chalk from 'chalk';
import * as contents from './forms/contents.ts';
import type { Answers } from './forms/contents.ts';
import * as placement from './forms/placement.ts';
import type { Choices, Placement } from './forms/placement.ts';
import * as layout from './layout.ts';
import * as log from './log.ts';
import type { Prompts } from './prompt.ts';
import type {
  FieldRules,
  FormAction,
  FormDetail,
  FormSummary,
} from './types.ts';

/** A form's name, as the lists and questions show it. */
export const title = (form: FormSummary): string =>
  form.name || 'Untitled form';

/** A form on one line, as the lists show it. */
export const line = (form: FormSummary): string =>
  `${title(form)} ${chalk.gray(`(${form.id})`)}`;

const status = (value: FormAction['status']): string => {
  const text = value.replaceAll('_', ' ');
  return value === 'active' ? chalk.green(text) : chalk.yellow(text);
};

const action = (item: FormAction): string => {
  const name = item.app ?? item.type ?? 'action';
  const to = item.to?.length ? ` to ${item.to.join(', ')}` : '';
  return `${name}${to} ${chalk.gray('·')} ${status(item.status)}`;
};

const rule = (name: string, rules: FieldRules = {}): string => {
  const parts = Object.entries(rules).map(([key, value]) => {
    if (value === true) return key;
    return `${key} ${Array.isArray(value) ? value.join(' ') : value}`;
  });
  return parts.length ? `${name} ${chalk.gray(parts.join(', '))}` : name;
};

const captcha = (form: FormDetail): string | null => {
  if (form.captcha === undefined) return null;
  return form.captcha ? 'on' : 'off';
};

/**
 * A form's details: the rows that `get` and `update` print, and the note
 * that `create` prints. With `created` the form was just made, and its id
 * is in the Formspree red, since that's what to copy.
 */
/**
 * Where the form's HTML posts to. An older server sends it as
 * `submission_url` or only as `url`, and not in the links.
 */
export const submitUrl = (
  form: Pick<FormDetail, 'links' | 'submission_url' | 'url'>,
): string => form.links?.submit || form.submission_url || form.url;

export const details = (
  form: FormDetail,
  { created = false }: { created?: boolean } = {},
): layout.Pairs => {
  const dashboard = form.links?.dashboard;

  return [
    ['Submit to', chalk.cyan(submitUrl(form))],
    ['ID', created ? log.id(form.id) : form.id],
    ['HashID', form.hashid],
    ['Project', form.project_id],
    ['Key', form.key],
    [
      'Fields',
      Object.entries(form.fields ?? {}).map(([name, rules]) =>
        rule(name, rules),
      ),
    ],
    ['reCAPTCHA', captcha(form)],
    ['Actions', (form.actions ?? []).map(action)],
    ['Dashboard', dashboard && chalk.cyan(dashboard)],
  ];
};

/**
 * The form's page in the dashboard: where the API says it is, else worked
 * out from the form's endpoint.
 */
export const dashboardUrl = (form: FormDetail): string =>
  form.links?.dashboard ||
  submitUrl(form).replace(/\/f\/([^/]+)$/, '/forms/$1');

/**
 * Asks which of `choices` is meant, with `message` saying what for.
 * Resolves with the form.
 */
export const pick = (
  p: Prompts,
  message: string,
  choices: readonly FormSummary[],
): Promise<FormSummary> =>
  p.select<FormSummary>({
    message,
    options: choices.map((form) => ({
      value: form,
      label: title(form),
      hint: form.id,
    })),
    maxItems: 10,
  });

/** What `forms create` already knows before it asks anything. */
export type KnownForm = Placement & Choices & { name?: string | undefined };

/** What the questions add, under the options' names. */
export type FormAnswers = Answers & Placement & { name?: string };

/**
 * Asks for what `forms create` takes as options: the name, the placement,
 * then the contents. The name and the placement are asked for only when
 * the command line didn't give them. Everything can be left as it is,
 * except the account when the placement needs one.
 */
export const ask = async (
  p: Prompts,
  known: KnownForm,
): Promise<FormAnswers> => {
  const answers: FormAnswers = {};

  if (known.name === undefined) {
    answers.name = await p.text({
      message: 'Form name',
      placeholder: 'New Form',
      defaultValue: 'New Form',
    });
  }

  const placed = await placement.ask(p, known);
  return { ...answers, ...placed, ...(await contents.ask(p)) };
};
