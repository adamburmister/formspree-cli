import { vi } from 'vite-plus/test';
import { Refused } from '../../src/formspree.ts';
import type { Failed } from '../../src/formspree.ts';
import type {
  Created,
  Formspree,
  Idempotent,
  SubmissionsQuery,
} from '../../src/formspree.ts';
import type {
  Account,
  ActionInput,
  CreateFormBody,
  CreateProjectBody,
  ExportFormat,
  FormAction,
  FormBody,
  FormDetail,
  FormSummary,
  NextStep,
  Project,
  Submission,
  SubmissionExport,
  ValidationResult,
} from '../../src/types.ts';
import * as http from '../../src/formspree/http.ts';
import * as openapi from './openapi.ts';
import type { FieldError } from './openapi.ts';

const API = 'https://formspree.io/api/v1';

/** `T` with the fields `K` left for the fake to fill in. */
type Seed<T, K extends keyof T> = Omit<T, K | 'links'> &
  Partial<Pick<T, K>> & {
    links?: T extends { links?: infer L } ? Partial<L> : never;
  };

/**
 * What a test gives the fake to hold: an account, a project or a form
 * without the fields that the fake fills in when it sends one, as the
 * server does.
 */
export type AccountSeed = Omit<Account, 'links'>;
export type ProjectSeed = Seed<Project, 'account_id' | 'connections'>;
export type FormSeed = Seed<FormDetail, 'account_id' | 'created_at'>;

export type Operation = keyof Formspree;
type Answer<O extends Operation> = Awaited<ReturnType<Formspree[O]>>;

/** The operations that answer with a Created, which holds the body. */
const CREATES = new Set<Operation>([
  'createProject',
  'createForm',
  'exportSubmissions',
]);

// What the server fills in that a test has no reason to choose.
const CREATED_AT = '2026-01-05T09:30:00Z';
const NO_ACCOUNT = 'acct_00000000000000000000';

/**
 * A refusal's body, as the server's problem() builds one. It sends no
 * `instance` unless the request carries X-Request-Id, which the CLI does
 * not send, and `next_steps` only when there are some.
 */
const problemBody = (
  slug: string,
  status: number,
  title: string,
  category: string,
  detail: string,
  {
    retryable = false,
    steps = [],
    ...extensions
  }: { retryable?: boolean; steps?: NextStep[]; errors?: FieldError[] } = {},
) => ({
  type: `https://help.formspree.io/articles/api-errors/${slug}`,
  title,
  status,
  detail,
  category,
  retryable,
  owner_action_required: false,
  ...extensions,
  ok: false,
  error: { message: detail, code: slug.toUpperCase().replaceAll('-', '_') },
  ...(steps.length ? { next_steps: steps } : {}),
});

/**
 * A refusal with the given status and detail, for a test that does not
 * care which one: the extra fields replace or add to the body's own.
 */
export const problem = (
  status: number,
  detail: string,
  extra: Record<string, unknown> = {},
) => ({
  ...problemBody('x', status, 'A problem', 'validation', detail),
  ...extra,
});

/** The 422 for a request with fields that the server refuses. */
const invalidRequest = (errors: FieldError[], steps: NextStep[] = []) =>
  problemBody(
    'invalid-request',
    422,
    'The request is not valid',
    'validation',
    'Fix each field in errors, then send the request again.',
    { errors, steps },
  );

// The steps that the problems below carry, as the server's registry words
// them.
const listResources: NextStep = {
  step: 'list_resources',
  title: 'List what this API key can use',
  actor: 'agent',
  detail:
    'GET /api/v1/projects and GET /api/v1/forms return every id that you can use.',
};
/** An agent's step that lists the ids of one kind. */
const lister = (
  step: string,
  title: string,
  id: string,
  path: string,
): NextStep => ({
  step,
  title,
  actor: 'agent',
  detail: 'The list shows every id that you can use.',
  operation: { id, method: 'GET', href: `${API}${path}` },
});

const listSubmissions = lister(
  'list_submissions',
  "List the form's submissions",
  'listSubmissions',
  '/submissions',
);
const deleteForms: NextStep = {
  step: 'delete_forms',
  title: "Delete the project's forms",
  actor: 'agent',
  detail:
    'To list the forms, call GET /api/v1/forms?project_id=<project_id>. To delete each form, call DELETE /api/v1/forms/<form_id>.',
};

// Crockford base32 in lowercase, after a prefix: 13 characters, the first
// at most 7 so that the number fits in 63 bits. Read in either case.
const publicId = (prefix: string): RegExp =>
  new RegExp(`^${prefix}_[0-7][0-9a-hjkmnp-tv-z]{12}$`, 'i');

/**
 * The kinds of id whose shape the API checks before it looks one up, as
 * check_id names them, and the step that lists the right ones.
 */
const ID_KINDS = {
  acct: {
    name: 'an account id',
    example: 'acct_7d3f9a2c8e1b4f6a0c55',
    shaped: (id: string) => /^(acct_)?[0-9a-f]{20}$/i.test(id),
    step: lister(
      'list_accounts',
      'List the accounts that this API key can use',
      'listAccounts',
      '/accounts',
    ),
  },
  proj: {
    name: 'a project id',
    example: 'proj_2pn3r0jq7zz0t',
    // Or the bare number that older callers send.
    shaped: (id: string) =>
      publicId('proj').test(id) || (/^\d+$/.test(id) && Number(id) > 0),
    step: lister(
      'list_projects',
      'List the projects that this API key can use',
      'listProjects',
      '/projects',
    ),
  },
  form: {
    name: 'a form id',
    example: 'form_2pn3z4prqzza1',
    // Or a hashid. The fake can't decode one, so any 8 letters and digits
    // pass, as every hashid has today.
    shaped: (id: string) =>
      publicId('form').test(id) || /^[a-z0-9]{8}$/i.test(id),
    step: lister(
      'list_forms',
      'List the forms that this API key can use',
      'listForms',
      '/forms',
    ),
  },
  sub: {
    name: 'a submission id',
    example: 'sub_2pbfeqrs7zzbx',
    shaped: (id: string) => publicId('sub').test(id),
    step: listSubmissions,
  },
};
type IdKind = keyof typeof ID_KINDS;

/** The kind of id that a value looks like: its prefix, or a hashid's shape. */
const kindOf = (id: string): IdKind | undefined => {
  const [prefix = ''] = id.toLowerCase().split('_');
  if (id.includes('_')) {
    return Object.hasOwn(ID_KINDS, prefix) ? (prefix as IdKind) : undefined;
  }
  return ID_KINDS.form.shaped(id) ? 'form' : undefined;
};

/**
 * Refuses an id that can't be one of `kind`, with the 422 that the server
 * sends before it looks anything up. `param` is the name that the API
 * gives the id.
 */
const checkId = (param: string, kind: IdKind, id: string): void => {
  const wanted = ID_KINDS[kind];
  if (wanted.shaped(id)) return;
  const sent = kindOf(id);
  const what =
    sent && sent !== kind
      ? `That is ${ID_KINDS[sent].name}`
      : `That is not ${wanted.name}`;
  throw new Refused(
    422,
    invalidRequest(
      [
        {
          path: param,
          message: `${what}. ${param} must be ${wanted.name}, like ${wanted.example}.`,
        },
      ],
      [wanted.step],
    ),
  );
};

const missing = (detail: string, steps: NextStep[] = []) =>
  problemBody('not-found', 404, 'Not found', 'not_found', detail, { steps });

/**
 * The 404 for an id of the right shape that names nothing, by the kind of
 * id. Each route words its own detail.
 */
export const notFound = {
  project: missing(
    'No project with that project_id exists in the accounts that this API key can use.',
    [listResources],
  ),
  form: missing(
    'No form with that id exists in the accounts that this API key can use.',
    [listResources],
  ),
  submission: missing(
    'No submission with that id exists in the accounts that this API key can use.',
    [listSubmissions],
  ),
  export: missing(
    'No export with that id exists in the accounts that this API key can use. An export is kept for 4 hours.',
  ),
};

/** The 409 for a project that still has forms that are not deleted. */
export const projectNotEmpty = problemBody(
  'project-not-empty',
  409,
  'Project still has forms',
  'conflict',
  'You can delete a project only when it has no forms. Delete its forms first.',
  { steps: [deleteForms] },
);

/**
 * The 409 for a project whose forms are deleted but not yet removed. The
 * server removes a deleted form in the background, so this one passes.
 */
export const formsStillRemoving = problemBody(
  'project-not-empty',
  409,
  'Project still has forms',
  'conflict',
  'We are still removing the forms that you deleted from this project. Wait a few seconds, then try again.',
  { retryable: true },
);

/** The server's answer to a cursor that it did not give out. */
const invalidCursor = invalidRequest([
  {
    path: 'cursor',
    message: 'Send the next_cursor of the page before, unchanged.',
  },
]);

/** The dates that a list of submissions is limited to. */
interface Window {
  after?: Date | undefined;
  before?: Date | undefined;
}

// The server's cursors are opaque. These hold a position and the first
// page's window, in a shape that a CLI doing sums with it gets refused, as
// the server would. Unlike the server's, they don't keep the first page's
// total_count: the fake counts again, which differs only when submissions
// change between pages.
const CURSOR = /^3HQgJcTp1RX\.(\d+)(?:\.(\d*)(?:\.(\d+))?)?$/;

/** The cursor for the page that starts at `position` of the window. */
export const cursorAt = (
  position: number,
  { after, before }: Window = {},
): string =>
  [`3HQgJcTp1RX.${position}`, after?.getTime() ?? '', before?.getTime() ?? '']
    .join('.')
    .replace(/\.+$/, '');

const dateAt = (time: string | undefined): Date | undefined =>
  time ? new Date(Number(time)) : undefined;

/** Where a cursor's page starts, and the window that it keeps. */
const cursorOf = (cursor: string): { position: number; window: Window } => {
  const match = CURSOR.exec(cursor);
  if (!match) throw new Refused(422, invalidCursor);
  const [, position, after, before] = match;
  return {
    position: Number(position),
    window: { after: dateAt(after), before: dateAt(before) },
  };
};

/**
 * The window of a page: the request's, or the one that its cursor keeps.
 * As the server does, it refuses a request that changes the kept window.
 */
const windowOf = (
  query: SubmissionsQuery,
): { position: number; window: Window } => {
  if (query.cursor === undefined) return { position: 0, window: query };
  const { position, window } = cursorOf(query.cursor);
  const changed = (['after', 'before'] as const).filter(
    (end) =>
      query[end] !== undefined &&
      query[end].getTime() !== window[end]?.getTime(),
  );
  if (changed.length) {
    throw new Refused(
      422,
      invalidRequest(
        changed.map((end) => ({
          path: `created_${end}`,
          message: `Leave created_${end} out: the cursor keeps the first page's window. For another window, start again without a cursor.`,
        })),
      ),
    );
  }
  return { position, window };
};

const summary = ({
  fields: _fields,
  captcha: _captcha,
  actions: _actions,
  submission_url: _url,
  ...rest
}: FormDetail): FormSummary => rest;

/** The account as the server sends it, with its links. */
const sentAccount = (account: AccountSeed) => ({
  ...account,
  links: {
    self: `${API}/accounts/${account.id}`,
    projects: `${API}/projects?account_id=${account.id}`,
  },
});

const saved = (action: ActionInput): FormAction => {
  if ('app' in action) return { app: action.app, status: 'needs_connection' };
  if (action.type === 'email') {
    return {
      type: 'email',
      to: [action.to].flat(),
      status: 'pending_verification',
    };
  }
  return { type: action.type, status: 'active' };
};

export class FakeFormspree implements Formspree {
  accounts: AccountSeed[] = [
    { id: 'acct_aaaaaaaaaaaaaaaaaaaa', name: null, kind: 'personal' },
  ];
  projects: ProjectSeed[] = [];
  forms: FormSeed[] = [];
  submissions: Submission[] = [];
  exports: SubmissionExport[] = [];

  /** What the two creates send back as `next_steps`. */
  nextSteps: NextStep[] | undefined;
  validation: ValidationResult = { valid: true, errors: [] };
  progress: Partial<SubmissionExport>[] = [];

  readonly calls: { operation: Operation; args: unknown[] }[] = [];

  #answers: { operation: Operation; answer: unknown }[] = [];
  #failures: { operation: Operation; error: Failed; id?: string }[] = [];
  #replays = new Map<string, unknown>();
  #made = 0;
  #offSpec = false;

  /**
   * Stops checking what the fake sends against the production API, for
   * the rest of the test. For a body that production sends but the API
   * document gets wrong: an HTML page for a 405 or a 413, an empty 503, or
   * a legacy `{ error: { message, code } }` body, which the document files
   * as a problem.
   */
  offSpec(): void {
    this.#offSpec = true;
  }

  fail(
    operation: Operation,
    error: Failed,
    { id, times = 1 }: { id?: string; times?: number } = {},
  ): void {
    for (let i = 0; i < times; i++) {
      this.#failures.push({ operation, error, ...(id ? { id } : {}) });
    }
  }

  sent(operation: Operation): unknown[][] {
    return this.calls
      .filter((call) => call.operation === operation)
      .map((call) => call.args);
  }

  /** The last answer `operation` gave, as the server sent it. */
  answered<O extends Operation>(operation: O): Answer<O> {
    const found = this.#answers.findLast((a) => a.operation === operation);
    if (!found) throw new Error(`${operation} gave no answer`);
    return structuredClone(found.answer) as Answer<O>;
  }

  listAccounts() {
    return this.#serve('listAccounts', [], {}, () => ({
      accounts: this.accounts.map(sentAccount),
      links: { self: `${API}/accounts` },
    }));
  }

  listProjects(query?: { account?: string | undefined }) {
    const sent = { query: { account_id: query?.account } };
    return this.#serve('listProjects', [query], sent, () => {
      if (query?.account) checkId('account_id', 'acct', query.account);
      return {
        projects: this.projects
          .filter(
            (project) =>
              !query?.account || project.account_id === query.account,
          )
          .map((project) => this.#sentProject(project)),
      };
    });
  }

  getProject(id: string) {
    return this.#serve('getProject', [id], {}, () => ({
      project: this.#sentProject(this.#project(id)),
    }));
  }

  createProject(body: CreateProjectBody, options?: Idempotent) {
    return this.#serve('createProject', [body, options], { body }, () =>
      this.#idempotent('createProject', options, () => ({
        project: this.#sentProject(
          this.#newProject(body.name ?? null, body.account_id ?? undefined),
        ),
        ...this.#steps(),
      })),
    );
  }

  updateProject(id: string, body: { name: string }) {
    return this.#serve('updateProject', [id, body], { body }, () => {
      const project = { ...this.#project(id), name: body.name };
      this.projects = this.projects.map((p) => (p.id === id ? project : p));
      return { project: this.#sentProject(project) };
    });
  }

  deleteProject(id: string) {
    return this.#serve('deleteProject', [id], {}, () => {
      this.#project(id);
      if (this.forms.some((form) => form.project_id === id)) {
        throw new Refused(409, projectNotEmpty);
      }
      this.projects = this.projects.filter((project) => project.id !== id);
    });
  }

  listForms(query?: { project?: string | undefined }) {
    const sent = { query: { project_id: query?.project } };
    return this.#serve('listForms', [query], sent, () => {
      if (query?.project) this.#project(query.project);
      const forms = this.forms.filter(
        (form) => !query?.project || form.project_id === query.project,
      );
      return { forms: forms.map((form) => summary(this.#sentForm(form))) };
    });
  }

  getForm(id: string) {
    return this.#serve('getForm', [id], {}, () => ({
      form: this.#sentForm(this.#form(id)),
    }));
  }

  createForm(body: CreateFormBody, options?: Idempotent) {
    return this.#serve('createForm', [body, options], { body }, () =>
      this.#idempotent('createForm', options, () => {
        const project = body.project_id
          ? this.#project(String(body.project_id))
          : this.#namedProject(
              body.project ?? 'Default Project',
              body.account_id ?? undefined,
            );
        const hashid = `f${String(++this.#made).padStart(7, '0')}`;
        const form = this.#changed(
          {
            id: `form_${String(this.#made).padStart(13, '0')}`,
            name: null,
            project_id: project.id,
            hashid,
            url: `https://formspree.io/f/${hashid}`,
            key: null,
            links: { dashboard: `https://formspree.io/forms/${hashid}` },
          },
          body,
        );
        this.forms.push(form);
        return { form: this.#sentForm(form), ...this.#steps() };
      }),
    );
  }

  updateForm(id: string, body: FormBody) {
    return this.#serve('updateForm', [id, body], { body }, () => {
      const old = this.#form(id);
      const form = this.#changed(old, body);
      this.forms = this.forms.map((f) => (f === old ? form : f));
      return { form: this.#sentForm(form) };
    });
  }

  deleteForm(id: string) {
    return this.#serve('deleteForm', [id], {}, () => {
      const form = this.#form(id);
      this.forms = this.forms.filter((other) => other !== form);
      this.submissions = this.submissions.filter((s) => s.form_id !== form.id);
    });
  }

  validateSubmission(form: string, submission: Record<string, unknown>) {
    return this.#serve('validateSubmission', [form, submission], {}, () => {
      this.#form(form);
      return this.validation;
    });
  }

  listSubmissions(query: SubmissionsQuery) {
    const sent = {
      query: {
        form_id: query.form,
        limit: query.limit,
        cursor: query.cursor,
        exclude: query.content ? undefined : 'content',
        created_after: query.after?.toISOString(),
        created_before: query.before?.toISOString(),
      },
    };
    return this.#serve('listSubmissions', [query], sent, () => {
      const form = this.#form(query.form);
      const { position: start, window } = windowOf(query);
      const { after, before } = window;
      const matching = this.submissions
        .filter((submission) => {
          const at = new Date(submission.created_at);
          return (
            submission.form_id === form.id &&
            (!after || at >= after) &&
            (!before || at < before)
          );
        })
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const end = start + query.limit;
      const hasMore = end < matching.length;
      return {
        submissions: matching
          .slice(start, end)
          .map(({ fields, ...rest }) =>
            query.content && fields ? { ...rest, fields } : rest,
          ),
        total_count: matching.length,
        has_more: hasMore,
        next_cursor: hasMore ? cursorAt(end, window) : null,
        links: {
          self: `${API}/submissions?form_id=${form.id}`,
          form: `${API}/forms/${form.id}`,
        },
      };
    });
  }

  getSubmission(id: string) {
    return this.#serve('getSubmission', [id], {}, () => ({
      submission: this.#submission(id),
    }));
  }

  deleteSubmission(id: string) {
    return this.#serve('deleteSubmission', [id], {}, () => {
      const submission = this.#submission(id);
      this.submissions = this.submissions.filter((s) => s !== submission);
    });
  }

  exportSubmissions(
    body: { form: string; format: ExportFormat },
    options?: Idempotent,
  ) {
    const sent = { body: { form_id: body.form, format: body.format } };
    return this.#serve('exportSubmissions', [body, options], sent, () =>
      this.#idempotent('exportSubmissions', options, () => {
        const form = this.#form(body.form);
        const id = `exp_${++this.#made}`;
        const started: SubmissionExport = {
          id,
          form_id: form.id,
          status: 'pending',
          url: null,
          links: {
            self: `${API}/exports/${id}`,
            form: `${API}/forms/${form.id}`,
          },
        };
        this.exports.push(started);
        return { export: started };
      }),
    );
  }

  getExport(id: string) {
    return this.#serve('getExport', [id], {}, () => {
      const found = this.exports.find((e) => e.id === id);
      if (!found) throw new Refused(404, notFound.export);
      const checked = { ...found, ...this.progress.shift() };
      this.exports = this.exports.map((e) => (e === found ? checked : e));
      return { export: checked };
    });
  }

  /**
   * Answers one operation as the server would: logs the call, fails it if
   * a test said to, refuses what the server refuses in `sent`, the body
   * and query that the HTTP adapter sends for `args`, then makes the change
   * and keeps a copy of the answer. It throws when what it sends is not a
   * body that production can send.
   */
  async #serve<O extends Operation, T extends Answer<O>>(
    operation: O,
    args: unknown[],
    sent: openapi.Sent,
    answer: () => T,
  ): Promise<T> {
    while (args.length && args.at(-1) === undefined) args.pop();
    this.calls.push({ operation, args: structuredClone(args) });
    const failure = this.#failures.find(
      (f) => f.operation === operation && (!f.id || f.id === args[0]),
    );
    try {
      if (failure) {
        this.#failures = this.#failures.filter((f) => f !== failure);
        throw failure.error;
      }
      // The server's 422 for a body also gives an example of a valid one.
      // The API document has none, so the fake leaves it out.
      const refused = openapi.requestErrors(operation, sent);
      if (refused.length) throw new Refused(422, invalidRequest(refused));
      const given = structuredClone(answer());
      const body = CREATES.has(operation)
        ? (given as Created<unknown>).body
        : given;
      this.#check(operation, openapi.answerMismatch(operation, body));
      this.#answers.push({ operation, answer: given });
      return structuredClone(given);
    } catch (error) {
      if (error instanceof Refused) {
        this.#check(operation, openapi.problemMismatch(error.body));
      }
      throw error;
    }
  }

  #check(operation: Operation, mismatch: string | null): void {
    if (mismatch && !this.#offSpec) {
      throw new Error(`Production can't send this ${operation}: ${mismatch}`);
    }
  }

  /**
   * The project as the server sends it, with the fields that it fills in.
   * Only a partner's token gets no links, and the CLI never has one.
   */
  #sentProject(project: ProjectSeed) {
    const accountId = project.account_id ?? this.#account();
    return {
      connections: null,
      ...project,
      account_id: accountId,
      links: {
        self: `${API}/projects/${project.id}`,
        account: `${API}/accounts/${accountId}`,
        forms: `${API}/forms?project_id=${project.id}`,
        dashboard: `https://formspree.io/projects/${project.id}`,
        ...project.links,
      },
    };
  }

  /**
   * The form as the server sends it, with the fields that it fills in. It
   * always has its links, `validate` among them, as a project does.
   */
  #sentForm(form: FormSeed) {
    const project = this.projects.find((p) => p.id === form.project_id);
    return {
      account_id: project?.account_id ?? this.#account(),
      created_at: CREATED_AT,
      ...form,
      links: {
        self: `${API}/forms/${form.id}`,
        project: form.project_id ? `${API}/projects/${form.project_id}` : null,
        validate: `${API}/forms/${form.id}/validate`,
        submissions: `${API}/submissions?form_id=${form.id}`,
        dashboard: `https://formspree.io/forms/${form.hashid}`,
        ...form.links,
      },
    };
  }

  #account(): string {
    return this.accounts[0]?.id ?? NO_ACCOUNT;
  }

  #steps(): { next_steps?: NextStep[] } {
    return this.nextSteps ? { next_steps: this.nextSteps } : {};
  }

  #idempotent<T>(
    operation: Operation,
    options: Idempotent | undefined,
    create: () => T,
  ): Created<T> {
    const key =
      options?.idempotencyKey && `${operation} ${options.idempotencyKey}`;
    if (key && this.#replays.has(key)) {
      return { body: this.#replays.get(key) as T, replayed: true };
    }
    const body = create();
    if (key) this.#replays.set(key, structuredClone(body));
    return { body, replayed: false };
  }

  /**
   * The account's project with that name, made if missing, as the server
   * places a form that names no project_id.
   */
  #namedProject(name: string, account?: string): ProjectSeed {
    if (account) checkId('account_id', 'acct', account);
    const owner = account ?? this.#account();
    const found = this.projects.find(
      (project) =>
        project.name === name &&
        (project.account_id ?? this.#account()) === owner,
    );
    return found ?? this.#newProject(name, account);
  }

  #newProject(name: string | null, account?: string): ProjectSeed {
    if (account) checkId('account_id', 'acct', account);
    const id = `proj_${String(++this.#made).padStart(13, '0')}`;
    const project: ProjectSeed = {
      id,
      account_id: account ?? this.#account(),
      kind: 'cli',
      name,
      timezone: null,
      domain_whitelist: null,
      links: { dashboard: `https://formspree.io/projects/${id}` },
    };
    this.projects.push(project);
    return project;
  }

  #changed(form: FormSeed, body: FormBody): FormSeed {
    const { name, key, fields, captcha, actions } = body;
    return {
      ...form,
      ...(name !== undefined ? { name } : {}),
      ...(key !== undefined ? { key } : {}),
      ...(fields != null ? { fields: fields as FormSeed['fields'] } : {}),
      ...(captcha !== undefined ? { captcha } : {}),
      ...(actions != null ? { actions: actions.map(saved) } : {}),
    };
  }

  #project(id: string): ProjectSeed {
    checkId('project_id', 'proj', id);
    const project = this.projects.find((p) => p.id === id);
    if (!project) throw new Refused(404, notFound.project);
    return project;
  }

  #form(id: string): FormSeed {
    checkId('form_id', 'form', id);
    const form = this.forms.find((f) => f.id === id || f.hashid === id);
    if (!form) throw new Refused(404, notFound.form);
    return form;
  }

  #submission(id: string): Submission {
    checkId('submission_id', 'sub', id);
    const submission = this.submissions.find((s) => s.id === id);
    if (!submission) throw new Refused(404, notFound.submission);
    return submission;
  }
}

export const fakeFormspree = (): FakeFormspree => {
  const fake = new FakeFormspree();
  vi.spyOn(http, 'connect').mockReturnValue(fake);
  return fake;
};
