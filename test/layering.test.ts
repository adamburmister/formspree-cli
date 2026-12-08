import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vite-plus/test';

const CMDS = path.join(import.meta.dirname, '..', 'src', 'cmds');

// A command says what happened. Whether that is printed as JSON, and on
// which stream, is for src/outcome.ts to decide.
it('leaves --json to outcome: no command reads args.json', () => {
  const reading = fs
    .readdirSync(CMDS, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .filter((file) =>
      fs.readFileSync(path.join(CMDS, file), 'utf8').includes('args.json'),
    );

  expect(reading).toEqual([]);
});
