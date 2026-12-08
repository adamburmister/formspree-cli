import { stripVTControlCharacters } from 'node:util';
import * as clack from '@clack/prompts';
import chalk from 'chalk';
import type { Print } from './log.ts';
import * as terminal from './terminal.ts';

type Cell = string | readonly string[] | null | undefined | false;

/** Labels with their values, for `table` and `rows`. */
export type Pairs = ReadonlyArray<readonly [label: string, value: Cell]>;

/**
 * Lays label and value pairs out in two columns, a line each, skipping
 * empty values. A value can be an array of lines. The label column is as
 * wide as its widest label, and at least `minWidth`: tables printed one
 * after another line up when they share it.
 */
export const table = (pairs: Pairs, minWidth = 0): string[] => {
  const shown = pairs
    .map(([label, value]) => [label, value ? [value].flat() : []] as const)
    .filter(([, lines]) => lines.length);
  const width = Math.max(minWidth, ...shown.map(([label]) => label.length));

  return shown.flatMap(([label, lines]) =>
    lines.map((line, i) => {
      const head = (i === 0 ? label : '').padEnd(width);
      return `${chalk.gray(head)}  ${line}`;
    }),
  );
};

/**
 * Lays rows out under gray column headers, each column as wide as its
 * widest cell. A cell can be colored: widths count only what's shown.
 * The last column isn't padded, so no line ends in spaces.
 */
export const columns = (
  headers: readonly string[],
  cells: ReadonlyArray<readonly string[]>,
): string[] => {
  const shown = (cell: string): number => stripVTControlCharacters(cell).length;
  const widths = headers.map((header, i) =>
    Math.max(header.length, ...cells.map((row) => shown(row[i] ?? ''))),
  );
  const pad = (cell: string, i: number, last: boolean): string =>
    last ? cell : cell + ' '.repeat(widths[i]! - shown(cell));
  const line = (row: readonly string[]): string =>
    row.map((cell, i) => pad(cell, i, i === row.length - 1)).join('  ');

  return [chalk.gray(line(headers)), ...cells.map(line)];
};

/** Prints lines indented under a blank line, with a blank line after. */
export const block = (
  lines: readonly string[],
  print: Print = console.log,
): void => {
  print('');
  for (const line of lines) print(`  ${line}`);
  print('');
};

/**
 * Frames lines of a command's output in a titled box, as wide as they
 * are. It goes to stdout, with the rest of the output, unless it belongs
 * to an error: then `stderr` sends it there.
 *
 * The frame is for a terminal. Piped, it's the title and the lines, with
 * nothing drawn. A line can hold a newline from the API's text, and each
 * part of it is indented.
 */
export const box = (
  title: string,
  lines: readonly string[],
  { stderr = false }: { stderr?: boolean } = {},
): void => {
  const output = stderr ? process.stderr : process.stdout;
  const message = lines.join('\n');

  if (!terminal.styled(output)) {
    const print = stderr ? console.error : console.log;
    print(`  ${title}:`);
    for (const line of message.split('\n')) print(`  ${line}`);
    return;
  }

  // clack's defaults are the terminal's full width and square corners.
  clack.box(message, ` ${title} `, {
    output,
    withGuide: false,
    width: 'auto',
    rounded: true,
    formatBorder: (border) => chalk.gray(border),
  });
};

/** Prints label and value pairs as a table, indented, then a blank line. */
export const rows = (pairs: Pairs, minWidth = 0): void => {
  const lines = table(pairs, minWidth);
  for (const line of lines) console.log(`  ${line}`);
  if (lines.length) console.log('');
};
