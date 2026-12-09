import { InvalidId } from '../formspree.ts';
import type { Formspree, Idempotent } from '../formspree.ts';
import { operations, ROOT } from './spec/operations.gen.ts';
import type { Operation, Requests } from './spec/operations.gen.ts';

/**
 * Each operation's route: how its arguments become a request. The method
 * and the path come from the API document, and so do the names a row may
 * use, so a row that the document does not allow fails the type check.
 * Both adapters of the port read a request here, and nowhere else says
 * what one is made of.
 */

type Name = keyof Formspree;

/**
 * The parts of a request to an operation, as the API document types them.
 * The document's types leave `headers` off an operation that declares none,
 * which would let a row send any.
 */
type Parts<K extends keyof Requests> = Omit<Requests[K], 'url'> &
  ('headers' extends keyof Requests[K] ? unknown : { headers?: never });

type Rows = {
  [K in Name]: (...args: Parameters<Formspree[K]>) => Parts<K>;
};

const idempotency = (options?: Idempotent) =>
  options?.idempotencyKey
    ? { 'Idempotency-Key': options.idempotencyKey }
    : undefined;

// An empty value is left out, as one that was never given is.
const rows: Rows = {
  listAccounts: () => ({}),

  listProjects: (query) => ({
    query: { account_id: query?.account || undefined },
  }),
  getProject: (id) => ({ path: { project_id: id } }),
  createProject: (body, options) => ({ body, headers: idempotency(options) }),
  updateProject: (id, body) => ({ path: { project_id: id }, body }),
  deleteProject: (id) => ({ path: { project_id: id } }),

  listForms: (query) => ({
    query: { project_id: query?.project || undefined },
  }),
  getForm: (id) => ({ path: { form_id: id } }),
  createForm: (body, options) => ({ body, headers: idempotency(options) }),
  updateForm: (id, body) => ({ path: { form_id: id }, body }),
  deleteForm: (id) => ({ path: { form_id: id } }),
  validateSubmission: (form, submission) => ({
    path: { form_id: form },
    // The document declares no body for it, but the server reads one: the
    // submission to check.
    body: submission as never,
  }),

  listSubmissions: ({ form, limit, cursor, content, after, before }) => ({
    query: {
      form_id: form,
      limit,
      cursor: cursor || undefined,
      exclude: content ? undefined : 'content',
      created_after: after?.toISOString(),
      created_before: before?.toISOString(),
    },
  }),
  getSubmission: (id) => ({ path: { submission_id: id } }),
  deleteSubmission: (id) => ({ path: { submission_id: id } }),

  exportSubmissions: ({ form, format }, options) => ({
    body: { form_id: form, format },
    headers: idempotency(options),
  }),
  getExport: (id) => ({ path: { export_id: id } }),
};

/** A row's parts, whichever operation it is for. */
interface AnyParts {
  path?: Record<string, string>;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
}

/** A request to the API, ready to send. */
export interface Request {
  method: Operation['method'];
  /** The path after the endpoint, with its parameters filled in. */
  path: string;
  /** The query parameters that have a value. */
  query?: Record<string, string | number>;
  /** The JSON body. */
  body?: unknown;
  headers?: Record<string, string>;
  /** It is sent with no credential. */
  anonymous: boolean;
  /** Its answer says whether it repeats an earlier request. */
  idempotent: boolean;
  /** Its answer has no body. */
  empty: boolean;
}

const build = (name: Name, args: unknown[]): Request => {
  const operation: Operation = operations[name];
  const row = rows[name] as (...args: unknown[]) => AnyParts;
  const { path = {}, query = {}, body, headers } = row(...args);

  const given = Object.entries(query).filter(
    (entry): entry is [string, string | number] => entry[1] !== undefined,
  );

  return {
    method: operation.method,
    path: `${ROOT}${operation.path.replace(
      /\{(\w+)\}/g,
      (_, parameter: string) => {
        const id = path[parameter];
        if (!id || id === '.' || id === '..') {
          throw new InvalidId(parameter.replace(/_id$/, ''), id);
        }
        return encodeURIComponent(id);
      },
    )}`,
    ...(given.length ? { query: Object.fromEntries(given) } : {}),
    ...(body === undefined ? {} : { body }),
    ...(headers ? { headers } : {}),
    anonymous: operation.anonymous === true,
    idempotent: operation.idempotent === true,
    empty: operation.empty === true,
  };
};

/** The request that the operation `name` makes of its arguments. */
export const request = <K extends Name>(
  name: K,
  ...args: Parameters<Formspree[K]>
): Request => build(name, args);

/**
 * The port, with each operation answered by `send` from its request. An
 * adapter that only sends requests is this and its `send`.
 */
export const port = (send: (request: Request) => unknown): Formspree =>
  Object.fromEntries(
    (Object.keys(rows) as Name[]).map((name) => [
      name,
      (...args: unknown[]) => send(build(name, args)),
    ]),
  ) as unknown as Formspree;
