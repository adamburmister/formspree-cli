import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { plain } from './helpers/oauth.ts';
import { note } from '../src/prompt.ts';
import { assumeWidth } from '../src/terminal.ts';

// The real @clack/prompts: these check what it draws for the CLI.

let stdout: string;
let stderr: string;

beforeEach(() => {
  stdout = '';
  stderr = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const lines = (text: string): string[] => plain(text).trimEnd().split('\n');

describe('note', () => {
  const DETAILS = 'Submit to  https://formspree.io/f/xyzabcde\nreCAPTCHA  off';

  it('sets the text apart under its title, closed on its own', () => {
    note(DETAILS, 'Form details');

    expect(lines(stdout)).toEqual([
      '◇  Form details ───────────────────────────────╮',
      '│                                              │',
      '│  Submit to  https://formspree.io/f/xyzabcde  │',
      '│  reCAPTCHA  off                              │',
      '│                                              │',
      '╰──────────────────────────────────────────────╯',
    ]);
    expect(stderr).toBe('');
  });

  it('joins the line of the questions above it with `guide`', () => {
    note(DETAILS, 'Form details', { guide: true });

    const drawn = lines(stdout);
    expect(drawn[0]).toBe('│');
    expect(drawn[1]).toMatch(/^◇ {2}Form details ─+╮$/);
    // Left open at the bottom, for the session's outro to close.
    expect(drawn.at(-1)).toMatch(/^├─+╯$/);
  });

  it("leaves the text's colors as they are, not dimmed", () => {
    const colored = '\u001b[36mhttps://formspree.io\u001b[39m';

    note(colored, 'Form details');

    expect(stdout).toContain(colored);
    expect(stdout).not.toContain('\u001b[2m\u001b[36m');
  });
});

describe('in a terminal that reports 0 columns', () => {
  beforeEach(() => {
    Object.defineProperty(process.stdout, 'columns', {
      value: 0,
      configurable: true,
      writable: true,
    });
    // As the CLI does when it starts.
    assumeWidth(process.stdout);
  });

  afterEach(() => {
    Reflect.deleteProperty(process.stdout, 'columns');
  });

  // clack fits a frame to the width, and throws when the width is 0.
  it('draws a note, a line to each line of text', () => {
    note('reCAPTCHA  off', 'Form details');

    expect(lines(stdout)).toEqual([
      '◇  Form details ───╮',
      '│                  │',
      '│  reCAPTCHA  off  │',
      '│                  │',
      '╰──────────────────╯',
    ]);
  });
});

describe('piped somewhere', () => {
  let logged: string[];

  beforeEach(() => {
    vi.stubEnv('FORCE_COLOR', '0');
    logged = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      logged.push(line);
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prints a note as its title and text, with nothing drawn', () => {
    note('Submit to  https://formspree.io/f/x\nreCAPTCHA  off', 'Form details');

    expect(logged).toEqual([
      'Form details',
      '',
      '  Submit to  https://formspree.io/f/x',
      '  reCAPTCHA  off',
    ]);
    expect(stdout).toBe('');
  });
});
