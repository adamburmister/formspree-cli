import fs from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';

/**
 * Checks bodies against test/helpers/openapi.json, the copy of the
 * production API's OpenAPI document that `npm run openapi` saves.
 */

type Content = Record<string, { schema?: { $ref?: string } }>;

interface Operation {
  operationId?: string;
  parameters?: { name: string; in: string; schema: object }[];
  requestBody?: { content?: Content };
  responses?: Record<string, { content?: Content }>;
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

const schemaName = (content: Content | undefined): string | undefined =>
  content?.['application/json']?.schema?.$ref?.split('/').pop();

/** Each operation's success schema by operationId, null for no body. */
const success = new Map<string, string | null>();
/** Each operation's request body schema, for those that take a body. */
const bodies = new Map<string, string>();
/** Each operation's query parameters, by name. */
const queries = new Map<string, Map<string, ValidateFunction>>();
/** The names of the headers that each operation declares. */
const headers = new Map<string, Set<string>>();
for (const path of Object.values(spec.paths)) {
  for (const operation of Object.values(path)) {
    const id = operation.operationId;
    if (!id) continue;
    const [, ok] =
      Object.entries(operation.responses ?? {}).find(([status]) =>
        status.startsWith('2'),
      ) ?? [];
    success.set(id, schemaName(ok?.content) ?? null);
    const body = schemaName(operation.requestBody?.content);
    if (body) bodies.set(id, body);
    queries.set(
      id,
      new Map(
        (operation.parameters ?? [])
          .filter((parameter) => parameter.in === 'query')
          .map((parameter) => [parameter.name, ajv.compile(parameter.schema)]),
      ),
    );
    headers.set(
      id,
      new Set(
        (operation.parameters ?? [])
          .filter((parameter) => parameter.in === 'header')
          .map((parameter) => parameter.name),
      ),
    );
  }
}

const schema = (name: string): ValidateFunction => {
  const validate = ajv.getSchema(`openapi.json#/components/schemas/${name}`);
  if (!validate) throw new Error(`The API document has no ${name} schema`);
  return validate;
};

const mismatch = (name: string, body: unknown): string | null => {
  const validate = schema(name);
  if (validate(body)) return null;
  return ajv.errorsText(validate.errors, { dataVar: name, separator: '; ' });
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

/** A field of a request that the server refuses, as its problem lists it. */
export interface FieldError {
  path: string;
  message: string;
}

/** Why production can't send `body` as a refusal, or null when it can. */
export const problemMismatch = (body: unknown): string | null =>
  mismatch('Problem', body);

/** What a request sends: its JSON body, its query parameters and its headers. */
export interface Sent {
  body?: unknown;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
}

const TYPES: Record<string, string> = {
  string: 'a valid string',
  integer: 'a valid integer',
  number: 'a valid number',
  boolean: 'a valid boolean',
  object: 'a valid dictionary',
  array: 'a valid list',
};

const either = (values: unknown[]): string => {
  const quoted = values.map((value) => `'${String(value)}'`);
  const last = quoted.pop() ?? '';
  return quoted.length ? `${quoted.join(', ')} or ${last}` : last;
};

const characters = (n: number): string => `${n} character${n === 1 ? '' : 's'}`;

/** An Ajv error in the words of Pydantic, which the server reports with. */
const message = ({ keyword, params, message }: ErrorObject): string => {
  switch (keyword) {
    case 'minLength':
      return `String should have at least ${characters(params.limit)}`;
    case 'maxLength':
      return `String should have at most ${characters(params.limit)}`;
    case 'pattern':
      return `String should match pattern '${params.pattern}'`;
    case 'minimum':
      return `Input should be greater than or equal to ${params.limit}`;
    case 'maximum':
      return `Input should be less than or equal to ${params.limit}`;
    case 'enum':
      return `Input should be ${either(params.allowedValues)}`;
    case 'additionalProperties':
      return 'Extra inputs are not permitted';
    case 'required':
      return 'Field required';
    case 'type':
      return `Input should be ${TYPES[params.type] ?? `a valid ${params.type}`}`;
    default:
      return message ?? 'Input is not valid';
  }
};

/**
 * One entry for each field that the server would name. Left out: the
 * branch of a nullable field that says it must be null, and the anyOf and
 * oneOf errors that say only that no branch matched.
 */
const fieldErrors = (
  errors: ErrorObject[] | null | undefined,
  prefix: string[] = [],
): FieldError[] => {
  const found = new Map<string, FieldError>();
  for (const error of errors ?? []) {
    const { keyword, params } = error;
    if (keyword === 'anyOf' || keyword === 'oneOf') continue;
    if (keyword === 'type' && params.type === 'null') continue;
    const path = [...prefix, ...error.instancePath.split('/').slice(1)];
    if (keyword === 'additionalProperties') {
      path.push(params.additionalProperty);
    }
    if (keyword === 'required') path.push(params.missingProperty);
    const entry = { path: path.join('.'), message: message(error) };
    found.set(`${entry.path} ${entry.message}`, entry);
  }
  return [...found.values()];
};

const check = (
  validate: ValidateFunction,
  value: unknown,
  prefix: string[] = [],
): FieldError[] => {
  if (validate(value)) return [];
  const errors = fieldErrors(validate.errors, prefix);
  // Every error said only that no branch matched: name the field, at least.
  return errors.length
    ? errors
    : [{ path: prefix.join('.'), message: ajv.errorsText(validate.errors) }];
};

/**
 * The fields of a request that the server refuses with a 422, as its
 * invalid-request problem lists them. None for a request that it takes.
 */
export const requestErrors = (operation: string, sent: Sent): FieldError[] => {
  const parameters = queries.get(operation);
  if (!parameters) throw new Error(`the API has no ${operation} operation`);
  for (const name of Object.keys(sent.headers ?? {})) {
    if (!headers.get(operation)?.has(name)) {
      throw new Error(`${operation} has no ${name} header`);
    }
  }
  const body = bodies.get(operation);
  const errors =
    body && sent.body !== undefined ? check(schema(body), sent.body) : [];
  for (const [name, value] of Object.entries(sent.query ?? {})) {
    if (value === undefined) continue;
    const validate = parameters.get(name);
    if (!validate) throw new Error(`${operation} has no ${name} parameter`);
    errors.push(...check(validate, value, [name]));
  }
  return errors;
};
