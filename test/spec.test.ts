import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vite-plus/test';
import { generate, OUTPUT } from '../scripts/generate.ts';

let fresh: string | undefined;

afterEach(() => {
  if (fresh) fs.rmSync(fresh, { recursive: true, force: true });
});

const files = (dir: string): Record<string, string> =>
  Object.fromEntries(
    fs
      .readdirSync(dir)
      .sort()
      .map((file) => [file, fs.readFileSync(path.join(dir, file), 'utf8')]),
  );

// The types and the operations are generated from the saved API document.
// A change to the document, or to the generator, has to be generated
// again: `npm run generate`.
it('keeps src/formspree/spec as the API document generates it', async () => {
  fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'formspree-spec-'));

  await generate(fresh);

  expect(files(OUTPUT)).toEqual(files(fresh));
});
