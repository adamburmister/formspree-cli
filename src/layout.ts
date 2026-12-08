import { stripVTControlCharacters } from 'node:util';
import chalk from 'chalk';
import type { Print } from './log.ts';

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

/** Prints label and value pairs as a table, indented, then a blank line. */
export const rows = (pairs: Pairs, minWidth = 0): void => {
  const lines = table(pairs, minWidth);
  for (const line of lines) console.log(`  ${line}`);
  if (lines.length) console.log('');
};
