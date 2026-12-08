import * as api from '../api.ts';
import type { ApiRequest, ApiResponse } from '../api.ts';
import type { Formspree, Idempotent } from '../formspree.ts';
import { Refused, RequestFailed } from '../formspree.ts';
import * as login from '../login.ts';
import * as messages from '../messages.ts';
import * as oauth from '../oauth.ts';

/**
 * Offers a login to a request that found none. Resolves with true once
 * there is a login to send the request again with.
 */
export type LoginOffer = (
  error: api.LoginRequired,
  endpoint: string,
) => Promise<boolean>;

export interface ConnectOptions {
  key?: string | undefined;
  offerLogin?: LoginOffer | undefined;
}

const segment = (id: string): string => encodeURIComponent(id);

const idempotencyHeaders = ({ idempotencyKey }: Idempotent = {}):
  Record<string, string> | undefined =>
  idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined;

const replayed = (response: ApiResponse): boolean =>
  String(response.headers?.['idempotent-replayed']).toLowerCase() === 'true';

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
      const bearer = api.apiKey(key);
      try {
        if (anonymous) return await api.anonymous<T>(endpoint, request);
        if (bearer) return await api.withKey<T>(endpoint, request, bearer);
        return await login.authorized(endpoint, (token) =>
          api.send<T>(endpoint, token, request),
        );
      } catch (error) {
        if (
          error instanceof api.LoginRequired ||
          error instanceof api.InvalidKey
        ) {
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
        error instanceof api.LoginRequired &&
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

    listProjects: ({ account } = {}) =>
      body({
        method: 'get',
        path: '/api/v1/projects',
        params: account ? { account_id: account } : undefined,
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

    listForms: ({ project } = {}) =>
      body({
        method: 'get',
        path: '/api/v1/forms',
        params: project ? { project_id: project } : undefined,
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
