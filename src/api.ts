import axios, { type AxiosResponse, type Method } from 'axios';
import * as oauth from './oauth.ts';
import type { Problem } from './types.ts';
import { userAgent } from './version.ts';

/** A v1 API request. `params` is the query string, `data` a JSON body. */
export interface ApiRequest {
  method: Method;
  path: string;
  params?: Record<string, string> | undefined;
  data?: unknown;
  headers?: Record<string, string> | undefined;
}

/** A v1 API response, whatever its status. */
export type ApiResponse<T = unknown> = Pick<
  AxiosResponse<T>,
  'status' | 'data' | 'headers'
>;

/**
 * Thrown when there is no usable token: never logged in, or the grant
 * was revoked or expired. The fix is always `formspree login`. `response`
 * is the API's 401, when it was the API that refused the token.
 */
export class LoginRequired extends Error {
  response: ApiResponse | undefined;

  constructor(reason?: string, response?: ApiResponse) {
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
  readonly response: ApiResponse | undefined;

  constructor(reason?: string, response?: ApiResponse) {
    super(reason || 'The API key was not accepted');
    this.name = 'InvalidKey';
    this.response = response;
  }
}

/**
 * The API key to use instead of the stored login: the --key flag, then
 * $FORMSPREE_API_KEY. Returns null when neither is set.
 */
export const apiKey = (flag?: string): string | null =>
  flag || process.env.FORMSPREE_API_KEY || null;

/**
 * Sends a v1 API request with a bearer credential: an OAuth access token
 * or an account key, which the server accepts the same way. Without a
 * bearer the request carries no credential.
 */
export const send = <T>(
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

/** Calls a v1 route that takes no credential, so it works with no login. */
export const anonymous = <T>(
  endpoint: string,
  request: ApiRequest,
): Promise<ApiResponse<T>> => send<T>(endpoint, null, request);

/**
 * Calls the v1 API with an API key. Keys are sent as they are: no
 * refresh, no lock.
 */
export const withKey = async <T>(
  endpoint: string,
  req: ApiRequest,
  key: string,
): Promise<ApiResponse<T>> => {
  const response = await send<T>(endpoint, key, req);
  if (response.status === 401) {
    const problem = response.data as Problem | null | undefined;
    throw new InvalidKey(problem?.detail, response);
  }
  return response;
};
