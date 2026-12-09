import type {
  AccountsResponse,
  CreateFormBody,
  CreateProjectBody,
  ExportFormat,
  ExportResponse,
  FormBody,
  FormResponse,
  FormsResponse,
  ProjectResponse,
  ProjectsResponse,
  SubmissionResponse,
  SubmissionsResponse,
  ValidationResult,
} from './types.ts';
import { isObject } from './util.ts';

export interface SubmissionsQuery {
  /** The form, by its id or hashid. */
  form: string;
  limit: number;
  /** Where the page starts: an earlier page's `next_cursor`. */
  cursor?: string | undefined;
  /** False leaves out each submission's fields. */
  content: boolean;
  /** Only submissions from this time on. */
  after?: Date | undefined;
  /** Only submissions before this time, not at it. */
  before?: Date | undefined;
}

export interface Idempotent {
  idempotencyKey?: string | undefined;
}

/**
 * What a create answers with: the API body, and whether it repeats an
 * earlier create with the same Idempotency-Key, so nothing new was made.
 */
export interface Created<T> {
  body: T;
  replayed: boolean;
}

/**
 * Each operation is named after the API's operationId and resolves with
 * the API body as it came, which --json prints unchanged (docs/adr/0001).
 *
 * An operation that fails rejects with a Failed: Refused when Formspree
 * says no, RequestFailed when no answer came back, and LoginRequired or
 * InvalidKey when the credential is missing or refused. The runner puts
 * the login offer around a command's first request, and the offer can
 * also end it in its own way.
 */
export interface Formspree {
  listAccounts(): Promise<AccountsResponse>;

  listProjects(query?: {
    account?: string | undefined;
  }): Promise<ProjectsResponse>;
  getProject(id: string): Promise<ProjectResponse>;
  createProject(
    body: CreateProjectBody,
    options?: Idempotent,
  ): Promise<Created<ProjectResponse>>;
  updateProject(id: string, body: { name: string }): Promise<ProjectResponse>;
  deleteProject(id: string): Promise<void>;

  listForms(query?: { project?: string | undefined }): Promise<FormsResponse>;
  getForm(id: string): Promise<FormResponse>;
  createForm(
    body: CreateFormBody,
    options?: Idempotent,
  ): Promise<Created<FormResponse>>;
  updateForm(id: string, body: FormBody): Promise<FormResponse>;
  deleteForm(id: string): Promise<void>;
  /** Needs no login. */
  validateSubmission(
    form: string,
    submission: Record<string, unknown>,
  ): Promise<ValidationResult>;

  listSubmissions(query: SubmissionsQuery): Promise<SubmissionsResponse>;
  getSubmission(id: string): Promise<SubmissionResponse>;
  deleteSubmission(id: string): Promise<void>;

  exportSubmissions(
    body: { form: string; format: ExportFormat },
    options?: Idempotent,
  ): Promise<Created<ExportResponse>>;
  getExport(id: string): Promise<ExportResponse>;
}

export class Refused extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly problem: string | undefined;
  readonly retryable: boolean;

  constructor(status: number, body: unknown) {
    super(`Refused (${status})`);
    this.name = 'Refused';
    this.status = status;
    this.body = body;
    const type = isObject(body) ? body.type : undefined;
    this.problem =
      typeof type === 'string' ? type.split('/').pop() || undefined : undefined;
    this.retryable = isObject(body) && body.retryable === true;
  }
}

/** An HTTP answer from the API: its status and its body. */
export interface Answer {
  status: number;
  data: unknown;
}

/**
 * Thrown when there is no usable token: never logged in, or the grant
 * was revoked or expired. The fix is always `formspree login`. `response`
 * is the API's 401, when it was the API that refused the token.
 */
export class LoginRequired extends Error {
  response: Answer | undefined;

  constructor(reason?: string, response?: Answer) {
    super(reason || 'Not logged in');
    this.name = 'LoginRequired';
    this.response = response;
  }
}

/**
 * Thrown when the server refuses an API key. Logging in won't help:
 * the key itself has to be fixed or replaced. `response` is the API's 401.
 */
export class InvalidKey extends Error {
  readonly response: Answer | undefined;

  constructor(reason?: string, response?: Answer) {
    super(reason || 'The API key was not accepted');
    this.name = 'InvalidKey';
    this.response = response;
  }
}

export class RequestFailed extends Error {
  readonly endpoint: string;

  constructor(endpoint: string, cause: unknown) {
    super(`Request to ${endpoint} failed`, { cause });
    this.name = 'RequestFailed';
    this.endpoint = endpoint;
  }
}

/**
 * Thrown in place of a request whose path would not hold its id: an empty
 * id, as from a script's unset variable, or "." or "..", which a URL reads
 * as a folder. Such a path is another route: the one for the whole list,
 * or the API's root.
 */
export class InvalidId extends Error {
  constructor(noun: string, id: string | undefined) {
    super(id ? `"${id}" is not a ${noun} id` : `The ${noun} id is empty`);
    this.name = 'InvalidId';
  }
}

export type Failed = Refused | RequestFailed | LoginRequired | InvalidKey;

export const failed = (error: unknown): error is Failed =>
  error instanceof Refused ||
  error instanceof RequestFailed ||
  error instanceof LoginRequired ||
  error instanceof InvalidKey;

export const optional = async <T>(request: Promise<T>): Promise<T | null> => {
  try {
    return await request;
  } catch (error) {
    if (failed(error)) return null;
    throw error;
  }
};
