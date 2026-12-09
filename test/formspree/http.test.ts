import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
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
  // test/formspree/routes.test.ts says what each operation's request is.
  // These say how a request is sent.
  it('sends a query, to the path under the endpoint', async () => {
    login(credentialsFile);
    answer(200, {});

    await connect({}).listSubmissions({
      form: 'form_1',
      limit: 5,
      content: false,
    });

    expect(requests()).toEqual([
      {
        method: 'get',
        url: `${ENDPOINT}/api/v1/submissions`,
        params: { form_id: 'form_1', limit: 5, exclude: 'content' },
      },
    ]);
  });

  it('sends a body as it is, with no query', async () => {
    login(credentialsFile);
    answer(200, {});

    await connect({}).updateProject('proj_1', { name: 'Docs' });

    expect(requests()).toEqual([
      {
        method: 'patch',
        url: `${ENDPOINT}/api/v1/projects/proj_1`,
        data: { name: 'Docs' },
      },
    ]);
  });

  it.each([
    ['no content', 204, ''],
    ['a body that the API document does not give it', 200, { ok: true }],
  ])('resolves a delete with nothing, after %s', async (_, status, body) => {
    login(credentialsFile);
    answer(status, body);

    await expect(connect({}).deleteForm('form_1')).resolves.toBeUndefined();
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
