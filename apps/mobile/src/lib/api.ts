import { ApiRequestError, createApiClient } from '@seds/api-client';
import * as SecureStore from 'expo-secure-store';

const ACCESS = 'seds.access';
const REFRESH = 'seds.refresh';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';

let signedOutListener: (() => void) | null = null;
export function onSignedOut(fn: () => void) {
  signedOutListener = fn;
}

/** Tokens live in the device keychain / keystore, never in plain storage. */
export const tokens = {
  get: () => SecureStore.getItemAsync(ACCESS),
  getRefresh: () => SecureStore.getItemAsync(REFRESH),
  async set(access: string, refresh: string) {
    await SecureStore.setItemAsync(ACCESS, access);
    await SecureStore.setItemAsync(REFRESH, refresh);
  },
  async clear() {
    await SecureStore.deleteItemAsync(ACCESS);
    await SecureStore.deleteItemAsync(REFRESH);
  },
};

export const api = createApiClient({
  baseUrl: API_URL,
  client: 'mobile',
  getAccessToken: tokens.get,
  getRefreshToken: tokens.getRefresh,
  onTokens: (t) => tokens.set(t.accessToken, t.refreshToken),
  onSignedOut: () => {
    void tokens.clear();
    signedOutListener?.();
  },
});

/** Signed file links from the local storage driver are relative to the API. */
export const absoluteUrl = (url: string | null | undefined) => (url && url.startsWith('/') ? `${API_URL}${url}` : (url ?? null));

export function errorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) return err.body.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}
