/**
 * Saves the production API's OpenAPI document to test/helpers/openapi.json,
 * then writes the types and the operations that the CLI reads from it. The
 * fake Formspree checks every answer it gives against that copy, so run
 * this when the server's API changes, and commit what it writes.
 */
import fs from 'node:fs';
import { generate, OUTPUT } from './generate.ts';

const SOURCE = 'https://formspree.io/api/v1/openapi.json';
const FILE = new URL('../test/helpers/openapi.json', import.meta.url);

const response = await fetch(SOURCE);
if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}`);
fs.writeFileSync(FILE, `${JSON.stringify(await response.json(), null, 2)}\n`);
console.log(`Saved ${SOURCE} to ${FILE.pathname}`);

await generate(OUTPUT);
console.log(`Wrote ${OUTPUT}`);
