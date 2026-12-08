import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { plain } from './helpers/oauth.ts';
import { block, box, note, type Pairs } from '../src/layout.ts';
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

describe('box', () => {
  it('frames the lines under its title, as wide as the lines, with round corners', () => {
    box('HTML', ['<form>', '  <button>Send</button>', '</form>']);

    expect(lines(stdout)).toEqual([
      '╭─ HTML ─────────────────────╮',
      '│  <form>                    │',
      '│    <button>Send</button>   │',
      '│  </form>                   │',
      '╰────────────────────────────╯',
    ]);
    expect(stderr).toBe('');
  });

  it('goes to stderr when it belongs to an error', () => {
    box('Next steps', ['- Upgrade the plan.'], { stderr: true });

    expect(lines(stderr)[0]).toMatch(/^╭─ Next steps ─+╮$/);
    expect(stdout).toBe('');
  });

  it("leaves the lines' colors as they are", () => {
    const colored = '\u001b[36mhttps://formspree.io\u001b[39m';

    box('Next steps', [colored]);

    expect(stdout).toContain(colored);
  });
});

describe('note', () => {
  // A value that is empty has no line.
  const DETAILS: Pairs = [
    ['Submit to', 'https://formspree.io/f/xyzabcde'],
    ['Key', null],
    ['reCAPTCHA', 'off'],
  ];

  it('lays the pairs out as a table under its title, closed on its own', () => {
    note('Form details', DETAILS);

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
    note('Form details', DETAILS, { guide: true });

    const drawn = lines(stdout);
    expect(drawn[0]).toBe('│');
    expect(drawn[1]).toMatch(/^◇ {2}Form details ─+╮$/);
    // Left open at the bottom, for the session's outro to close.
    expect(drawn.at(-1)).toMatch(/^├─+╯$/);
  });

  it("leaves the values' colors as they are, not dimmed", () => {
    const colored = '\u001b[36mhttps://formspree.io\u001b[39m';

    note('Form details', [['Dashboard', colored]]);

    expect(stdout).toContain(colored);
    // Nothing in the note is dim: the label's gray starts its line.
    expect(stdout).not.toContain('\u001b[2m');
  });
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
  it('draws a box', () => {
    box('Next steps', ['- Upgrade the plan.']);

    expect(lines(stdout)).toEqual([
      '╭─ Next steps ───────────╮',
      '│  - Upgrade the plan.   │',
      '╰────────────────────────╯',
    ]);
  });

  it('draws a note, a line to each line of the table', () => {
    note('Form details', [['reCAPTCHA', 'off']]);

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
  let errors: string[];

  beforeEach(() => {
    vi.stubEnv('FORCE_COLOR', '0');
    logged = [];
    errors = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      logged.push(line);
    });
    vi.spyOn(console, 'error').mockImplementation((line: string) => {
      errors.push(line);
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prints a box as its title and lines, with nothing drawn', () => {
    box('Next steps', [
      '- Verify you@example.com.',
      '  https://formspree.io/account',
    ]);

    expect(logged).toEqual([
      '  Next steps:',
      '  - Verify you@example.com.',
      '    https://formspree.io/account',
    ]);
    expect(stdout).toBe('');
  });

  it('indents each part of a line that holds a newline', () => {
    box('Next steps', ['- Verify the address.\n  It expires in a day.']);

    expect(logged).toEqual([
      '  Next steps:',
      '  - Verify the address.',
      '    It expires in a day.',
    ]);
  });

  it('prints a box that belongs to an error on stderr', () => {
    box('Next steps', ['- Upgrade the plan.'], { stderr: true });

    expect(errors).toEqual(['  Next steps:', '  - Upgrade the plan.']);
    expect(logged).toEqual([]);
  });
  it('prints a note as a success line over its table, with nothing drawn', () => {
    note('Form created: Contact form', [
      ['Submit to', 'https://formspree.io/f/x'],
      ['reCAPTCHA', 'off'],
    ]);

    expect(logged.map((line) => plain(line))).toEqual([
      '✔ Form created: Contact form',
      '',
      '  Submit to  https://formspree.io/f/x',
      '  reCAPTCHA  off',
    ]);
    expect(stdout).toBe('');
  });
});
