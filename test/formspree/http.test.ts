import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import type { Formspree } from '../../src/formspree.ts';
import {
  InvalidKey,
  LoginRequired,
  optional,
  Refused,
  RequestFailed,
} from '../../src/formspree.ts';
import { connect } from '../../src/formspree/http.ts';
import { useTempConfigDir, post } from '../helpers/oauth.ts';
import {
  ENDPOINT,
  answer,
  headers,
  login,
  request,
  requests,
} from '../helpers/http.ts';
import { problem } from '../helpers/formspree.ts';

vi.mock('axios');

const project = { id: 'proj_2pn3r0jq7zz0t', name: 'Marketing site' };

let credentialsFile: string;

beforeEach(() => {
  credentialsFile = useTempConfigDir();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  request.mockReset();
  post.mockReset();
  process.exitCode = undefined;
});

describe('each operation', () => {
  type Case = [
    name: string,
    send: (formspree: Formspree) => Promise<unknown>,
    sent: Record<string, unknown>,
  ];

  const since = new Date('2026-12-01T00:00:00Z');
  const until = new Date('2026-12-08T00:00:00Z');

  const cases: Case[] = [
    [
      'listAccounts',
      (f) => f.listAccounts(),
      { method: 'get', url: '/api/v1/accounts' },
    ],
    [
      'listProjects',
      (f) => f.listProjects(),
      { method: 'get', url: '/api/v1/projects' },
    ],
    [
      'listProjects in an account',
      (f) => f.listProjects({ account: 'acct_1' }),
      {
        method: 'get',
        url: '/api/v1/projects',
        params: { account_id: 'acct_1' },
      },
    ],
    [
      'getProject',
      (f) => f.getProject('proj_1'),
      { method: 'get', url: '/api/v1/projects/proj_1' },
    ],
    [
      'createProject',
      (f) => f.createProject({ name: 'Docs' }),
      { method: 'post', url: '/api/v1/projects', data: { name: 'Docs' } },
    ],
    [
      'updateProject',
      (f) => f.updateProject('proj_1', { name: 'Docs' }),
      {
        method: 'patch',
        url: '/api/v1/projects/proj_1',
        data: { name: 'Docs' },
      },
    ],
    [
      'deleteProject',
      (f) => f.deleteProject('proj_1'),
      { method: 'delete', url: '/api/v1/projects/proj_1' },
    ],
    [
      'listForms',
      (f) => f.listForms(),
      { method: 'get', url: '/api/v1/forms' },
    ],
    [
      'listForms in a project',
      (f) => f.listForms({ project: 'proj_1' }),
      { method: 'get', url: '/api/v1/forms', params: { project_id: 'proj_1' } },
    ],
    [
      'getForm',
      (f) => f.getForm('form_1'),
      { method: 'get', url: '/api/v1/forms/form_1' },
    ],
    [
      'createForm',
      (f) => f.createForm({ name: 'Contact', project_id: 'proj_1' }),
      {
        method: 'post',
        url: '/api/v1/forms',
        data: { name: 'Contact', project_id: 'proj_1' },
      },
    ],
    [
      'updateForm',
      (f) => f.updateForm('form_1', { name: 'Contact' }),
      {
        method: 'patch',
        url: '/api/v1/forms/form_1',
        data: { name: 'Contact' },
      },
    ],
    [
      'deleteForm',
      (f) => f.deleteForm('form_1'),
      { method: 'delete', url: '/api/v1/forms/form_1' },
    ],
    [
      'validateSubmission',
      (f) => f.validateSubmission('xyzabcde', { email: 'ada@example.com' }),
      {
        method: 'post',
        url: '/api/v1/forms/xyzabcde/validate',
        data: { email: 'ada@example.com' },
      },
    ],
    [
      'listSubmissions',
      (f) => f.listSubmissions({ form: 'form_1', limit: 20, content: true }),
      {
        method: 'get',
        url: '/api/v1/submissions',
        params: { form_id: 'form_1', limit: '20' },
      },
    ],
    [
      'listSubmissions, a later page without content, in a date window',
      (f) =>
        f.listSubmissions({
          form: 'form_1',
          limit: 5,
          cursor: 'c2',
          content: false,
          after: since,
          before: until,
        }),
      {
        method: 'get',
        url: '/api/v1/submissions',
        params: {
          form_id: 'form_1',
          limit: '5',
          cursor: 'c2',
          exclude: 'content',
          created_after: '2026-12-01T00:00:00.000Z',
          created_before: '2026-12-08T00:00:00.000Z',
        },
      },
    ],
    [
      'getSubmission',
      (f) => f.getSubmission('sub_1'),
      { method: 'get', url: '/api/v1/submissions/sub_1' },
    ],
    [
      'deleteSubmission',
      (f) => f.deleteSubmission('sub_1'),
      { method: 'delete', url: '/api/v1/submissions/sub_1' },
    ],
    [
      'exportSubmissions',
      (f) => f.exportSubmissions({ form: 'form_1', format: 'csv' }),
      {
        method: 'post',
        url: '/api/v1/exports',
        data: { form_id: 'form_1', format: 'csv' },
      },
    ],
    [
      'getExport',
      (f) => f.getExport('exp_1'),
      { method: 'get', url: '/api/v1/exports/exp_1' },
    ],
  ];

  it('has a route case for every operation', () => {
    const covered = new Set(cases.map(([name]) => name.split(/[ ,]/)[0]));

    expect(covered).toEqual(new Set(Object.keys(connect({}))));
  });

  it.each(cases)('%s sends its route', async (_, send, sent) => {
    login(credentialsFile);
    answer(200, {});

    await send(connect({}));

    expect(requests()).toEqual([{ ...sent, url: `${ENDPOINT}${sent.url}` }]);
  });

  it('resolves with the API body as it came', async () => {
    login(credentialsFile);
    const body = { projects: [project], links: { self: 'x' } };
    answer(200, body);

    await expect(connect({}).listProjects()).resolves.toEqual(body);
  });

  it('sends the stored login', async () => {
    login(credentialsFile);
    answer(200, { forms: [] });

    await connect({}).listForms();

    expect(headers().Authorization).toBe('Bearer fso_access_0');
  });

  it('sends an API key in place of the login', async () => {
    answer(200, { forms: [] });

    await connect({ key: 'fsk_1' }).listForms();

    expect(headers().Authorization).toBe('Bearer fsk_1');
  });

  it('sends the API key from FORMSPREE_API_KEY in place of the login', async () => {
    vi.stubEnv('FORMSPREE_API_KEY', 'fsk_from_env');
    answer(200, { forms: [] });

    await connect({}).listForms();

    expect(headers().Authorization).toBe('Bearer fsk_from_env');
  });

  it('validates a submission with no credential, and needs no login', async () => {
    answer(200, { valid: true, errors: [] });

    await expect(
      connect({}).validateSubmission('xyzabcde', {}),
    ).resolves.toEqual({ valid: true, errors: [] });
    expect(headers().Authorization).toBeUndefined();
  });

  it('puts an id into the path as one segment', async () => {
    login(credentialsFile);
    answer(200, {});

    await connect({}).getForm('../accounts?x=1');

    expect(requests()[0]?.url).toBe(
      `${ENDPOINT}/api/v1/forms/..%2Faccounts%3Fx%3D1`,
    );
  });

  describe('a create', () => {
    it('sends the idempotency key, and says when the answer is a replay', async () => {
      login(credentialsFile);
      answer(
        201,
        { form: { id: 'form_1' } },
        { 'idempotent-replayed': 'true' },
      );

      const created = await connect({}).createForm(
        { name: 'Contact' },
        { idempotencyKey: 'k-1' },
      );

      expect(headers()['Idempotency-Key']).toBe('k-1');
      expect(created).toEqual({
        body: { form: { id: 'form_1' } },
        replayed: true,
      });
    });

    it('sends no idempotency key unless given one', async () => {
      login(credentialsFile);
      answer(201, { project: { id: 'proj_1' } });

      const created = await connect({}).createProject({});

      expect(headers()['Idempotency-Key']).toBeUndefined();
      expect(created.replayed).toBe(false);
    });
  });

  it('rejects with Refused, naming the problem, when the API says no', async () => {
    login(credentialsFile);
    const body = problem(409, 'The project has forms.', {
      type: 'https://help.formspree.io/articles/api-errors/project-not-empty',
      retryable: true,
    });
    answer(409, body);

    const error = await connect({})
      .deleteProject('proj_1')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Refused);
    expect(error).toMatchObject({
      status: 409,
      problem: 'project-not-empty',
      retryable: true,
      body,
    });
  });

  it('rejects with Refused for an answer with no problem in it', async () => {
    login(credentialsFile);
    answer(502, '<html>Bad gateway</html>');

    const error = await connect({})
      .listForms()
      .catch((e: unknown) => e);

    expect(error).toMatchObject({
      status: 502,
      problem: undefined,
      retryable: false,
    });
  });

  it('rejects with RequestFailed when no answer comes back', async () => {
    login(credentialsFile);
    const cause = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
    });
    request.mockRejectedValue(cause);

    const error = await connect({})
      .listForms()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RequestFailed);
    expect(error).toMatchObject({ endpoint: ENDPOINT, cause });
  });

  it('rejects with InvalidKey for an API key the server refuses', async () => {
    answer(401, problem(401, 'This API key was revoked.'));

    await expect(connect({ key: 'fsk_revoked' }).listForms()).rejects.toThrow(
      InvalidKey,
    );
  });
});

describe('optional', () => {
  it.each([
    ['a refusal', new Refused(404, problem(404, 'Not found'))],
    ['no answer', new RequestFailed(ENDPOINT, new Error('reset'))],
    ['no login', new LoginRequired()],
    ['a rejected key', new InvalidKey()],
  ])('resolves with null after %s', async (_, error) => {
    await expect(optional(Promise.reject(error))).resolves.toBeNull();
  });

  it('lets an error that is not a failure through', async () => {
    const bug = new TypeError('a bug');

    await expect(optional(Promise.reject(bug))).rejects.toBe(bug);
  });
});
