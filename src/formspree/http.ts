import axios, { type AxiosResponse } from 'axios';
import * as endpoints from '../endpoints.ts';
import type { Formspree } from '../formspree.ts';
import {
  InvalidKey,
  LoginRequired,
  Refused,
  RequestFailed,
} from '../formspree.ts';
import * as login from '../login.ts';
import { userAgent } from '../version.ts';
import * as routes from './routes.ts';

// How long to wait for an answer before the request counts as failed.
const REQUEST_TIMEOUT = 15 * 1000;

/** An API response, whatever its status. */
type ApiResponse = Pick<AxiosResponse<unknown>, 'status' | 'data' | 'headers'>;

export interface ConnectOptions {
  key?: string | undefined;
}

const replayed = (response: ApiResponse): boolean =>
  String(response.headers?.['idempotent-replayed']).toLowerCase() === 'true';

/**
 * Sends a request with a bearer credential: an OAuth access token or an
 * API key, which the server takes the same way. Without a bearer the
 * request carries no credential.
 */
const transport = (
  endpoint: string,
  bearer: string | null,
  { method, path, query, body, headers }: routes.Request,
): Promise<ApiResponse> =>
  axios.request<unknown>({
    method,
    url: `${endpoint}${path}`,
    params:
      query &&
      Object.fromEntries(
        Object.entries(query).map(([name, value]) => [name, String(value)]),
      ),
    data: body,
    headers: {
      ...headers,
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      'User-Agent': userAgent,
    },
    timeout: REQUEST_TIMEOUT,
    validateStatus: () => true,
  });

/**
 * Sends a request with the run's credential, which the login module picks,
 * or with none for an anonymous request. Rejects with RequestFailed when
 * no answer comes back.
 */
const sendWithCredential = async (
  request: routes.Request,
  key: string | undefined,
): Promise<ApiResponse> => {
  const endpoint = endpoints.current();
  try {
    if (request.anonymous) return await transport(endpoint, null, request);
    return await login.withCredential(endpoint, key, (bearer) =>
      transport(endpoint, bearer, request),
    );
  } catch (error) {
    if (error instanceof LoginRequired || error instanceof InvalidKey) {
      throw error;
    }
    throw new RequestFailed(endpoint, error);
  }
};

/**
 * The Formspree port over HTTP. Every operation is sent the same way: its
 * route says what the request is, and the answer comes back as the API
 * sent it.
 */
export const connect = ({ key }: ConnectOptions = {}): Formspree => {
  const send = async (request: routes.Request): Promise<unknown> => {
    const response = await sendWithCredential(request, key);
    if (response.status < 200 || response.status >= 300) {
      throw new Refused(response.status, response.data);
    }
    // No Content: a delete's answer.
    if (response.status === 204) return undefined;
    return request.idempotent
      ? { body: response.data, replayed: replayed(response) }
      : response.data;
  };

  return routes.port(send);
};
