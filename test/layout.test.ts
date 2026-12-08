import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { block } from '../src/layout.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('block', () => {
  let logged: string[];

  beforeEach(() => {
    logged = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      logged.push(line);
    });
  });

  it('indents the lines between blank lines, on stdout', () => {
    block(['Contact form', 'Newsletter']);

    expect(logged).toEqual(['', '  Contact form', '  Newsletter', '']);
  });

  it('goes where `print` sends it', () => {
    const printed: string[] = [];

    block(['Contact form'], (line) => printed.push(line));

    expect(printed).toEqual(['', '  Contact form', '']);
    expect(logged).toEqual([]);
  });
});
