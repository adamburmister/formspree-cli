import chalk from 'chalk';
import { dashboardUrl, submitUrl } from '../forms.ts';
import * as layout from '../layout.ts';
import type { FieldRules, FieldType, FormDetail } from '../types.ts';

const escape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

// The input type for each type a field's rules can name.
const INPUT_TYPES: Record<FieldType, string> = {
  text: 'text',
  email: 'email',
  numeric: 'number',
  'datetime-local': 'datetime-local',
  url: 'url',
  file: 'file',
};

// The dashboard's example fields. The snippet always has them: a form's
// rules say what its fields must be, not which fields it has.
const EXAMPLE_LABELS: Record<string, string> = {
  email: 'Your email',
  message: 'Your message',
};

const label = (name: string): string =>
  EXAMPLE_LABELS[name] ?? name.charAt(0).toUpperCase() + name.slice(1);

const control = (name: string, rules: FieldRules): string => {
  const required = rules.required ? ' required' : '';
  // A message is free text, unless the form's rules give it another type:
  // a file, say, which a textarea couldn't send.
  if (name === 'message' && (!rules.type || rules.type === 'text')) {
    return `<textarea name="message"${required}></textarea>`;
  }
  const type = (rules.type && INPUT_TYPES[rules.type]) || 'text';
  return `<input type="${type}" name="${escape(name)}"${required}>`;
};

/**
 * The HTML to paste into a site, as the dashboard shows it for a new form:
 * an email and a message. A form with field rules also gets an input for
 * each field they name, with its type and whether it's required, so the
 * snippet passes the form's own validation. The message comes last.
 */
const snippet = (
  form: Pick<FormDetail, 'fields' | 'links' | 'submission_url' | 'url'>,
): string => {
  const rules = form.fields ?? {};
  const named = Object.keys(rules).filter((name) => name !== 'message');
  const names = [
    ...named,
    ...(named.includes('email') ? [] : ['email']),
    'message',
  ];
  const fields = names.map((name) => ({
    name,
    rules: rules[name] ?? (name === 'email' ? { type: 'email' as const } : {}),
  }));
  const uploads = fields.some((field) => field.rules.type === 'file');

  return [
    '<!-- modify this form HTML and place wherever you want your form -->',
    '<form',
    `  action="${escape(submitUrl(form))}"`,
    '  method="POST"',
    ...(uploads ? ['  enctype="multipart/form-data"'] : []),
    '>',
    ...fields.flatMap((field) => [
      '  <label>',
      `    ${escape(label(field.name))}:`,
      `    ${control(field.name, field.rules)}`,
      '  </label>',
    ]),
    '  <!-- your other form fields go here -->',
    '  <button type="submit">Send</button>',
    '</form>',
  ].join('\n');
};

/**
 * Colors the snippet's HTML: comments, tags, attribute names and values.
 * It changes no characters, so the text copies as it is.
 */
const highlight = (html: string): string =>
  html
    .split('\n')
    .map((line) => {
      if (/^\s*<!--/.test(line)) return chalk.gray(line);

      return line
        .replace(
          /([\w-]+)=("[^"]*")/g,
          (_match, name: string, value: string) =>
            `${chalk.yellow(name)}=${chalk.green(value)}`,
        )
        .replace(/ required(?=>)/g, ` ${chalk.yellow('required')}`)
        .replace(
          /(<\/?)([a-z]+)/g,
          (_match, open: string, name: string) =>
            `${chalk.gray(open)}${chalk.cyan(name)}`,
        )
        .replace(/>/g, chalk.gray('>'));
    })
    .join('\n');

/**
 * Where the dashboard keeps more snippets for the form: React, Ajax and
 * the rest.
 */
const examplesUrl = (form: FormDetail): string =>
  `${dashboardUrl(form)}/integration`;

/**
 * Prints how to put a new form on a site: the snippet, and the link to
 * more examples. The snippet has nothing drawn around it, so that it
 * copies out of the terminal as it is.
 */
export const embed = (form: FormDetail): void => {
  for (const line of highlight(snippet(form)).split('\n')) {
    console.log(`  ${line}`);
  }
  console.log('');
  layout.rows([['Code examples', chalk.cyan(examplesUrl(form))]]);
};
