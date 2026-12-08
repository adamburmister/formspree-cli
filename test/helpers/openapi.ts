import fs from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';

/**
 * Checks bodies against test/helpers/openapi.json, the copy of the
 * production API's OpenAPI document that `npm run openapi` saves.
 */

interface Operation {
  operationId?: string;
  responses?: Record<
    string,
    { content?: Record<string, { schema?: { $ref?: string } }> }
  >;
}

interface Document {
  paths: Record<string, Record<string, Operation>>;
  components: object;
}

const spec = JSON.parse(
  fs.readFileSync(new URL('./openapi.json', import.meta.url), 'utf8'),
) as Document;

// The schemas are the server's. Strict mode would refuse the OpenAPI keys
// around them, and the logger would write to the console the tests read.
const ajv = new Ajv2020({ allErrors: true, strict: false, logger: false });
ajv.addSchema({ $id: 'openapi.json', components: spec.components });

/** Each operation's success schema by operationId, null for no body. */
const success = new Map<string, string | null>();
for (const path of Object.values(spec.paths)) {
  for (const operation of Object.values(path)) {
    if (!operation.operationId) continue;
    const [, ok] =
      Object.entries(operation.responses ?? {}).find(([status]) =>
        status.startsWith('2'),
      ) ?? [];
    const ref = ok?.content?.['application/json']?.schema?.$ref;
    success.set(operation.operationId, ref?.split('/').pop() ?? null);
  }
}

const mismatch = (schema: string, body: unknown): string | null => {
  const validate = ajv.getSchema(`openapi.json#/components/schemas/${schema}`);
  if (!validate) throw new Error(`The API document has no ${schema} schema`);
  if (validate(body)) return null;
  return ajv.errorsText(validate.errors, { dataVar: schema, separator: '; ' });
};

/**
 * Why production can't send `body` as the success answer to `operation`,
 * or null when it can. `undefined` stands for an answer with no body.
 */
export const answerMismatch = (
  operation: string,
  body: unknown,
): string | null => {
  const schema = success.get(operation);
  if (schema === undefined) return `the API has no ${operation} operation`;
  if (schema === null) {
    return body === undefined ? null : `${operation} answers with no body`;
  }
  if (body === undefined) return `${operation} answers with a ${schema}`;
  return mismatch(schema, body);
};

/** Why production can't send `body` as a refusal, or null when it can. */
export const problemMismatch = (body: unknown): string | null =>
  mismatch('Problem', body);
