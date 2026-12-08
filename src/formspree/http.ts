import axios, { type AxiosResponse, type Method } from 'axios';
import * as credentials from '../credentials.ts';
import type { Formspree, Idempotent } from '../formspree.ts';
import {
  InvalidKey,
  LoginRequired,
  Refused,
  RequestFailed,
} from '../formspree.ts';
import * as login from '../login.ts';
import * as messages from '../messages.ts';
import * as oauth from '../oauth.ts';
import type { Problem } from '../types.ts';
import { userAgent } from '../version.ts';

/** An API request. `params` is the query string, `data` a JSON body. */
interface ApiRequest {
  method: Method;
  path: string;
  params?: Record<string, string> | undefined;
  data?: unknown;
  headers?: Record<string, string> | undefined;
}

/** An API response, whatever its status. */
type ApiResponse<T = unknown> = Pick<
  AxiosResponse<T>,
  'status' | 'data' | 'headers'
>;

/**
 * Offers a login to a request that found none. Resolves with true once
 * there is a login to send the request again with.
 */
export type LoginOffer = (
  error: LoginRequired,
  endpoint: string,
) => Promise<boolean>;

export interface ConnectOptions {
  key?: string | undefined;
  offerLogin?: LoginOffer | undefined;
}

const segment = (id: string): string => encodeURIComponent(id);

const idempotencyHeaders = ({ idempotencyKey }: Idempotent = {}):
  | Record<string, string>
  | undefined =>
  idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;

const replayed = (response: ApiResponse): boolean =>
  String(response.headers?.['idempotent-replayed']).toLowerCase() === 'true';

/**
 * Sends an API request with a bearer credential: an OAuth access token or
 * an API key, which the server takes the same way. Without a bearer the
 * request carries no credential.
 */
const transport = <T>(
  endpoint: string,
  bearer: string | null,
  { method, path, params, data, headers }: ApiRequest,
): Promise<ApiResponse<T>> =>
  axios.request<T>({
    method,
    url: `${endpoint}${path}`,
    params,
    data,
    headers: {
      ...headers,
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      'User-Agent': userAgent,
    },
    timeout: oauth.REQUEST_TIMEOUT,
    validateStatus: () => true,
  });

/**
 * Sends an API request with an API key. Keys are sent as they are: no
 * refresh, no lock.
 */
const withKey = async <T>(
  endpoint: string,
  request: ApiRequest,
  key: string,
): Promise<ApiResponse<T>> => {
  const response = await transport<T>(endpoint, key, request);
  if (response.status === 401) {
    const problem = response.data as Problem | null | undefined;
    throw new InvalidKey(problem?.detail, response);
  }
  return response;
};

export const connect = ({
  key,
  offerLogin,
}: ConnectOptions = {}): Formspree => {
  let first = true;

  const send = async <T>(
    request: ApiRequest,
    { anonymous = false }: { anonymous?: boolean } = {},
  ): Promise<ApiResponse<T>> => {
    const endpoint = oauth.endpoint();
    // Only a command's first request offers a login. It is the one that
    // finds there is none, and nothing is on the screen yet for the
    // question to break into, such as a spinner.
    const offer = first ? offerLogin : undefined;
    // On stderr: a data command's stdout is its output.
    if (first) messages.usingEndpoint(endpoint, console.error);
    first = false;

    const attempt = async (): Promise<ApiResponse<T>> => {
      const bearer = credentials.apiKey(key);
      try {
        if (anonymous) return await transport<T>(endpoint, null, request);
        if (bearer) return await withKey<T>(endpoint, request, bearer);
        return await login.authorized(endpoint, (token) =>
          transport<T>(endpoint, token, request),
        );
      } catch (error) {
        if (error instanceof LoginRequired || error instanceof InvalidKey) {
          throw error;
        }
        throw new RequestFailed(endpoint, error);
      }
    };

    let response: ApiResponse<T>;
    try {
      response = await attempt();
    } catch (error) {
      const loggedIn =
        offer &&
        error instanceof LoginRequired &&
        (await offer(error, endpoint));
      if (!loggedIn) throw error;
      response = await attempt();
    }

    if (response.status >= 200 && response.status < 300) return response;
    throw new Refused(response.status, response.data);
  };

  const body = async <T>(
    request: ApiRequest,
    options?: { anonymous?: boolean },
  ): Promise<T> => (await send<T>(request, options)).data;

  const created = async <T>(request: ApiRequest) => {
    const response = await send<T>(request);
    return { body: response.data, replayed: replayed(response) };
  };

  const none = async (request: ApiRequest): Promise<void> => {
    await send(request);
  };

  return {
    listAccounts: () => body({ method: 'get', path: '/api/v1/accounts' }),

    listProjects: (query) =>
      body({
        method: 'get',
        path: '/api/v1/projects',
        params: query?.account ? { account_id: query.account } : undefined,
      }),
    getProject: (id) =>
      body({ method: 'get', path: `/api/v1/projects/${segment(id)}` }),
    createProject: (data, options) =>
      created({
        method: 'post',
        path: '/api/v1/projects',
        data,
        headers: idempotencyHeaders(options),
      }),
    updateProject: (id, data) =>
      body({ method: 'patch', path: `/api/v1/projects/${segment(id)}`, data }),
    deleteProject: (id) =>
      none({ method: 'delete', path: `/api/v1/projects/${segment(id)}` }),

    listForms: (query) =>
      body({
        method: 'get',
        path: '/api/v1/forms',
        params: query?.project ? { project_id: query.project } : undefined,
      }),
    getForm: (id) =>
      body({ method: 'get', path: `/api/v1/forms/${segment(id)}` }),
    createForm: (data, options) =>
      created({
        method: 'post',
        path: '/api/v1/forms',
        data,
        headers: idempotencyHeaders(options),
      }),
    updateForm: (id, data) =>
      body({ method: 'patch', path: `/api/v1/forms/${segment(id)}`, data }),
    deleteForm: (id) =>
      none({ method: 'delete', path: `/api/v1/forms/${segment(id)}` }),
    validateSubmission: (form, data) =>
      body(
        {
          method: 'post',
          path: `/api/v1/forms/${segment(form)}/validate`,
          data,
        },
        { anonymous: true },
      ),

    listSubmissions: ({ form, limit, cursor, content, after, before }) =>
      body({
        method: 'get',
        path: '/api/v1/submissions',
        params: {
          form_id: form,
          limit: String(limit),
          ...(cursor ? { cursor } : {}),
          ...(content ? {} : { exclude: 'content' }),
          ...(after ? { created_after: after.toISOString() } : {}),
          ...(before ? { created_before: before.toISOString() } : {}),
        },
      }),
    getSubmission: (id) =>
      body({ method: 'get', path: `/api/v1/submissions/${segment(id)}` }),
    deleteSubmission: (id) =>
      none({ method: 'delete', path: `/api/v1/submissions/${segment(id)}` }),

    exportSubmissions: ({ form, format }, options) =>
      created({
        method: 'post',
        path: '/api/v1/exports',
        data: { form_id: form, format },
        headers: idempotencyHeaders(options),
      }),
    getExport: (id) =>
      body({ method: 'get', path: `/api/v1/exports/${segment(id)}` }),
  };
};
