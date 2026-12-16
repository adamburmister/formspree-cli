import chalk from 'chalk';
import * as endpoints from './endpoints.ts';
import type { Formspree, SubmissionsQuery } from './formspree.ts';
import * as layout from './layout.ts';
import * as log from './log.ts';
import { Failed } from './outcome.ts';
import type { Result } from './outcome.ts';
import * as prompt from './prompt.ts';
import type { Prompts } from './prompt.ts';
import type { Submission, SubmissionsResponse } from './types.ts';

/**
 * How many submissions a page holds in a terminal. The API's default is
 * 50, which scrolls the first ones out of sight.
 */
export const PAGE_SIZE = 20;

/** The most the API sends in one page. */
export const MAX_PAGE_SIZE = 100;

/** When a submission came in, in the reader's time zone. */
export const when = (createdAt: string): string => {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return createdAt;
  return date.toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const TIME =
  /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * Reads a date or a time typed for `flag`. A date is its midnight. With
 * no Z or offset it is in the reader's time zone, as `when` shows times.
 * Anything else is refused, and so is a day that no month has.
 */
export const parseTime = (flag: string, text: string): Date => {
  const [, day, time = '00:00', zone = ''] = TIME.exec(text) ?? [];
  const date = new Date(`${day}T${time}${zone}`);
  // Date turns 2026-02-30 into 2 March.
  const real =
    day !== undefined &&
    !Number.isNaN(date.getTime()) &&
    new Date(`${day}T00:00Z`).toISOString().startsWith(day);
  if (!real) {
    throw new Failed({
      code: 'INVALID_INPUT',
      message: `${flag} must be a date or a time, like 2026-12-01 or 2026-12-01T09:00:00Z`,
    });
  }
  return date;
};

/** A field's value as lines: text keeps its own, anything else is JSON. */
const lines = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value === '' ? [chalk.gray('(empty)')] : value.split(/\r?\n/);
  }
  if (value === null || value === undefined) return [chalk.gray('(none)')];
  return [JSON.stringify(value)];
};

/** The first text a submission holds, cut to fit on one line. */
const preview = (submission: Submission, width = 40): string => {
  const text = Object.values(submission.fields ?? {}).find(
    (value): value is string => typeof value === 'string' && value !== '',
  );
  if (!text) return '';
  const line = text.split(/\r?\n/)[0] ?? '';
  return line.length > width ? `${line.slice(0, width - 1)}…` : line;
};

/** The length of the longest field name in `submissions`. */
const nameWidth = (submissions: readonly Submission[]): number =>
  Math.max(
    0,
    ...submissions.flatMap((submission) =>
      Object.keys(submission.fields ?? {}).map((name) => name.length),
    ),
  );

/**
 * Prints one submission: its id and time, over its fields. `width` is how
 * wide the field names' column is, when it has to match other submissions.
 */
export const show = (submission: Submission, width = 0): void => {
  console.log(`  ${submission.id}  ${chalk.gray(when(submission.created_at))}`);
  const pairs = Object.entries(submission.fields ?? {}).map(
    ([name, value]) => [name, lines(value)] as const,
  );
  layout.rows(pairs, width);
  if (!pairs.length) console.log('');
};

/**
 * Prints a page of submissions: each in a block of its fields, or, when
 * the page has none (`--no-content`), as a table of ids and times. Every
 * block's values start in the same column, whatever its field names.
 */
const showPage = (submissions: readonly Submission[]): void => {
  if (submissions.some((submission) => submission.fields)) {
    console.log('');
    const width = nameWidth(submissions);
    for (const submission of submissions) show(submission, width);
    return;
  }
  layout.block(
    layout.columns(
      ['ID', 'Received'],
      submissions.map((submission) => [
        submission.id,
        when(submission.created_at),
      ]),
    ),
  );
};

/** Refuses a page size the API would refuse. */
export const checkLimit = (limit: number): void => {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new Failed({
      code: 'INVALID_INPUT',
      message: `--limit must be a whole number from 1 to ${MAX_PAGE_SIZE}`,
    });
  }
};

/**
 * An end of the date window, as `when` shows a time, with the seconds and
 * the fraction only when it has them: the reader sees the time they typed.
 */
const end = (date: Date): string => {
  const fraction = date.getMilliseconds() !== 0;
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(fraction || date.getSeconds() !== 0 ? { second: '2-digit' } : {}),
    ...(fraction ? { fractionalSecondDigits: 3 } : {}),
  });
};

/** The date window in the reader's time zone, like `since … and before …`. */
const windowText = ({ after, before }: SubmissionsQuery): string =>
  [after && `since ${end(after)}`, before && `before ${end(before)}`]
    .filter(Boolean)
    .join(' and ');

/** How far back a list reaches when the plan's API history limit cuts it. */
const lastDays = (days: number): string =>
  days === 1 ? 'the last day' : `the last ${days} days`;

/**
 * The days that the plan's API history limit cuts a list to, or null when
 * the plan reads everything, or the server has no such limit yet.
 */
export const historyDays = (data: SubmissionsResponse): number | null =>
  data.max_history_days ?? null;

/**
 * Says that the plan cuts the list to `days`, and where to upgrade. The
 * API gives an upgrade link with a refusal, but not with a cut list, so
 * the note builds one.
 */
export const historyNote = (days: number): string =>
  `On this plan, the list reaches only ${lastDays(days)}. The full history needs an upgrade: ${endpoints.current()}/plans`;

/** The command that lists the page after `cursor`, with the same options. */
const nextCommand = (
  cursor: string,
  { form, limit, content }: SubmissionsQuery,
): string =>
  [
    `formspree submissions list ${form}`,
    ...(limit === PAGE_SIZE ? [] : [`--limit ${limit}`]),
    ...(content ? [] : ['--no-content']),
    `--cursor ${cursor}`,
  ].join(' ');

/**
 * The pages of a form's submissions, from the query's cursor to the last.
 * Each page's cursor comes from the one before it.
 */
async function* pages(
  formspree: Formspree,
  query: SubmissionsQuery,
): AsyncGenerator<SubmissionsResponse> {
  let { cursor } = query;
  for (;;) {
    const page = await formspree.listSubmissions({ ...query, cursor });
    yield page;
    if (!page.has_more || !page.next_cursor) return;
    cursor = page.next_cursor;
  }
}

/**
 * The first line of a list: how many submissions it has, or why it has
 * none. `days` is the plan's API history limit, or null when it has none.
 */
const heading = (
  data: SubmissionsResponse,
  query: SubmissionsQuery,
  days: number | null,
): string => {
  const window = windowText(query);
  if (data.submissions.length) {
    const count = data.total_count;
    return [`${count} ${count === 1 ? 'submission' : 'submissions'}`, window]
      .filter(Boolean)
      .join(' ');
  }
  if (query.cursor) return 'No more submissions';
  if (window) return `No submissions ${window}`;
  return days === null
    ? 'No submissions yet'
    : `No submissions in ${lastDays(days)}`;
};

/**
 * Prints a form's submissions a page at a time. In a terminal it asks
 * before the next one; elsewhere it ends with the command that prints the
 * next one. With `all` it prints every page without asking.
 */
const browse = async (
  formspree: Formspree,
  query: SubmissionsQuery,
  all: boolean,
): Promise<void> => {
  let first = true;

  for await (const data of pages(formspree, query)) {
    if (first) {
      first = false;
      const days = historyDays(data);
      log.meta(heading(data, query, days));
      if (days !== null) log.meta(historyNote(days));
      if (!data.submissions.length) return;
    }
    showPage(data.submissions);

    if (all || !data.has_more || !data.next_cursor) continue;

    if (!prompt.attended()) {
      log.meta(`More submissions: ${nextCommand(data.next_cursor, query)}`);
      return;
    }
    const more = await prompt.session((p) =>
      p.confirm({
        message: `Show the next ${query.limit}?`,
        initialValue: true,
      }),
    );
    if (!more) return;
  }
};

/**
 * A form's submissions. As JSON they are the page the API sent, or with
 * `all` every page's submissions together, with `max_history_days` as the
 * API sent it: the plan's limit in days, null, or no key at all. A person
 * gets them a page at a time, as `browse` prints them.
 */
export const list = (
  formspree: Formspree,
  query: SubmissionsQuery,
  { all = false }: { all?: boolean | undefined } = {},
): Result => ({
  json: async () => {
    if (!all) return formspree.listSubmissions(query);

    const gathered: Submission[] = [];
    // Every page of a list gives the same limit. If the server gives none,
    // the JSON has no such key.
    let days: SubmissionsResponse['max_history_days'];
    for await (const page of pages(formspree, query)) {
      days = page.max_history_days;
      gathered.push(...page.submissions);
    }
    return { submissions: gathered, max_history_days: days };
  },
  text: () => browse(formspree, query, all),
});

/**
 * Asks which of `choices` is meant, with `message` saying what for.
 * Resolves with the submission.
 */
export const pick = (
  p: Prompts,
  message: string,
  choices: readonly Submission[],
): Promise<Submission> =>
  p.select<Submission>({
    message,
    options: choices.map((submission) => ({
      value: submission,
      label: [when(submission.created_at), preview(submission)]
        .filter(Boolean)
        .join('  '),
      hint: submission.id,
    })),
    maxItems: 10,
  });
