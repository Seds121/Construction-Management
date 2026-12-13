'use client';
import { ApiRequestError, createApiClient } from '@seds/api-client';

/** Same-origin client: Next.js proxies /api/v1 to the API and the API keeps tokens in httpOnly cookies. */
export const api = createApiClient({
  baseUrl: '',
  client: 'web',
  onSignedOut: () => {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) window.location.href = '/login';
  },
});

export function errorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) return err.body.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}

export function fieldErrors(err: unknown): Record<string, string[]> {
  return err instanceof ApiRequestError ? (err.body.fields ?? {}) : {};
}
