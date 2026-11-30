import { DEFAULT_NAME } from './forms.ts';
import type { CreateFormBody } from './types.ts';
import { isObject } from './util.ts';

/**
 * A link that creates a form once whoever opens it logs in or signs up on
 * formspree.io, or why the form can't be put in one.
 */
export type ClaimLink = { url: string } | { problem: string };

/**
 * The longest query the server reads. Its request line is limited to 4094
 * bytes, and `GET /claim?` with ` HTTP/1.1` takes 20 of them.
 */
export const MAX_QUERY = 4074;

// What a claim link can't carry, by the name it's given in the message.
// The server drops these without a word, so they are refused here.
const UNCARRIED: Record<string, string> = {
  key: 'a form key',
  redirect: 'a redirect',
  project_id: 'a project id',
  account_id: 'an account id',
};

// The keys of the form that become a param of their own.
const CARRIED = new Set(['name', 'project', 'fields', 'actions', 'captcha']);

type Param = readonly [key: string, value: string | null];

/**
 * Each kind of action, as the params it becomes. A value of null is a
 * bare param, which is all an app needs.
 */
const ACTIONS: Record<string, (item: Record<string, unknown>) => Param[]> = {
  email: ({ to }) => [['action.email', [to].flat().join(',')]],
  webhook: ({ url }) => [['action.webhook', String(url)]],
  autoresponse: ({ type: _type, ...config }) =>
    Object.entries(config).map(([key, value]): Param => [
      `action.autoresponse.${key}`,
      String(value),
    ]),
};

/**
 * Percent-encodes a param's key or value. The characters the rule syntax
 * uses (`,` `:` `/` `@`) stay as they are, which keeps the link short and
 * readable, and a space is a `+`.
 */
const encode = (text: string): string =>
  encodeURIComponent(text)
    .replace(/%(2C|3A|2F|40)/g, (_match, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replaceAll('%20', '+');

/** One rule as it is written after a field's type, or null to leave it out. */
const rule = (name: string, value: unknown): string | null => {
  if (value === true) return name;
  if (value === false || value === null || value === undefined) return null;
  return `${name}:${Array.isArray(value) ? value.join(';') : String(value)}`;
};

const fieldParams = (fields: Record<string, unknown>): Param[] | string => {
  const params: Param[] = [];
  for (const [name, rules] of Object.entries(fields)) {
    if (!isObject(rules)) return `fields.${name}`;
    // The server reads the first item as the type, so a field with none
    // says it's text.
    const { type = 'text', ...rest } = rules;
    const items = [
      String(type),
      ...Object.entries(rest).flatMap(([key, value]) => rule(key, value) ?? []),
    ];
    params.push([`field.${name}`, items.join(',')]);
  }
  return params;
};

const actionParams = (actions: unknown[]): Param[] | string => {
  const params: Param[] = [];
  for (const [index, item] of actions.entries()) {
    if (isObject(item) && typeof item.app === 'string') {
      params.push([`action.${item.app}`, null]);
      continue;
    }
    const kind = isObject(item) ? item.type : undefined;
    const build = typeof kind === 'string' ? ACTIONS[kind] : undefined;
    if (!isObject(item) || !build) return `actions.${index}`;
    params.push(...build(item));
  }
  return params;
};

const list = (items: string[]): string =>
  items.length > 1
    ? `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`
    : (items[0] ?? '');

/**
 * Builds the link that creates `form` on the server at `endpoint`, or says
 * what it can't carry. Nothing is sent: the link only holds the form,
 * for the server to create when someone opens it and logs in.
 *
 * A form with no name is named as the questions name it, since the server
 * refuses a link without one.
 */
export const link = (endpoint: string, form: CreateFormBody): ClaimLink => {
  const missing = Object.entries(form)
    .filter(([key, value]) => value !== undefined && !CARRIED.has(key))
    .map(([key]) => UNCARRIED[key] ?? key);

  const params: Param[] = [
    [
      'name',
      typeof form.name === 'string' && form.name ? form.name : DEFAULT_NAME,
    ],
  ];
  if (form.project) params.push(['project', String(form.project)]);

  // What is in the form but isn't shaped as the API takes it.
  const { fields = {}, actions = [] } = form;
  const found = [
    isObject(fields) ? fieldParams(fields) : 'fields',
    Array.isArray(actions) ? actionParams(actions) : 'actions',
  ];
  for (const result of found) {
    if (typeof result === 'string') missing.push(result);
    else params.push(...result);
  }

  const { captcha } = form;
  if (isObject(captcha) && typeof captcha.type === 'string') {
    params.push(['captcha', captcha.type]);
  } else if (captcha !== null && captcha !== undefined) {
    missing.push('captcha');
  }

  if (missing.length) {
    return { problem: `A claim link can't carry ${list(missing)}` };
  }

  const query = params
    .map(([key, value]) =>
      value === null ? encode(key) : `${encode(key)}=${encode(value)}`,
    )
    .join('&');
  if (query.length > MAX_QUERY) {
    return {
      problem: `The claim link would be ${query.length} bytes long, over the ${MAX_QUERY} Formspree takes`,
    };
  }
  return { url: `${endpoint}/claim?${query}` };
};
