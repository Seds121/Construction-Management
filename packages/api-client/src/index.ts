/**
 * Typed client for the SEDS ERP API, used by the web and mobile apps.
 *
 * Web: baseUrl "" (same origin through the Next.js proxy), tokens live in
 * httpOnly cookies the API sets, so `getAccessToken` is omitted.
 * Mobile: baseUrl is the API origin, tokens are kept in SecureStore and passed
 * through the token callbacks; a 401 triggers one refresh and a retry.
 */
import type {
  ApiError,
  CompanyProfile,
  CompanyUser,
  CreateCompanyAdminInput,
  CreateCompanyInput,
  CreateUserInput,
  JournalEntry,
  LoginInput,
  LoginResult,
  Me,
  MoneyAccount,
  PlatformCompany,
  ResetPasswordInput,
  ReverseEntryInput,
  Role,
  RoleInput,
  SetModulesInput,
  SetOpeningBalanceInput,
  TokenPair,
  UpdateCompanyInput,
  UpdateProfileInput,
  UpdateUserInput,
} from '@seds/contracts';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: ApiError,
  ) {
    super(body.message);
    this.name = 'ApiRequestError';
  }
}

export interface ClientOptions {
  baseUrl: string;
  /** "web" makes the API set httpOnly cookies instead of relying on the bearer header. */
  client: 'web' | 'mobile';
  getAccessToken?: () => Promise<string | null> | string | null;
  getRefreshToken?: () => Promise<string | null> | string | null;
  onTokens?: (tokens: TokenPair) => Promise<void> | void;
  onSignedOut?: () => void;
  fetch?: typeof fetch;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** A random key per form submission so retries never post twice. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function createApiClient(opts: ClientOptions) {
  const doFetch = opts.fetch ?? fetch;
  let refreshing: Promise<boolean> | null = null;

  async function raw(method: Method, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { 'x-client': opts.client, 'x-requested-with': 'seds', ...headers };
    const token = await opts.getAccessToken?.();
    if (token) h.authorization = `Bearer ${token}`;
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    return doFetch(`${opts.baseUrl}/api/v1${path}`, {
      method,
      headers: h,
      body: payload,
      credentials: 'include',
    });
  }

  async function refresh(): Promise<boolean> {
    if (!refreshing) {
      refreshing = (async () => {
        const refreshToken = (await opts.getRefreshToken?.()) ?? undefined;
        const res = await raw('POST', '/auth/refresh', { refreshToken });
        if (!res.ok) return false;
        const tokens = (await res.json()) as TokenPair;
        await opts.onTokens?.(tokens);
        return true;
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function request<T>(method: Method, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
    let res = await raw(method, path, body, headers);
    if (res.status === 401 && !path.startsWith('/auth/')) {
      if (await refresh()) res = await raw(method, path, body, headers);
    }
    if (res.status === 401 && !path.startsWith('/auth/login')) opts.onSignedOut?.();
    if (!res.ok) {
      let err: ApiError;
      try {
        err = (await res.json()) as ApiError;
      } catch {
        err = { code: 'internal', message: `Request failed (${res.status})` };
      }
      throw new ApiRequestError(res.status, err);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  const get = <T>(path: string) => request<T>('GET', path);
  const post = <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('POST', path, body, headers);
  const patch = <T>(path: string, body?: unknown) => request<T>('PATCH', path, body);
  const put = <T>(path: string, body?: unknown) => request<T>('PUT', path, body);

  return {
    request,
    auth: {
      login: async (input: LoginInput) => {
        const result = await post<LoginResult>('/auth/login', input);
        await opts.onTokens?.(result);
        return result;
      },
      logout: async () => {
        const refreshToken = (await opts.getRefreshToken?.()) ?? undefined;
        await post<void>('/auth/logout', { refreshToken });
      },
      switchCompany: async (companyId: string) => {
        const result = await post<LoginResult>('/auth/switch-company', { companyId });
        await opts.onTokens?.(result);
        return result;
      },
      me: () => get<Me>('/me'),
    },
    platform: {
      listCompanies: () => get<PlatformCompany[]>('/platform/companies'),
      getCompany: (id: string) => get<PlatformCompany>(`/platform/companies/${id}`),
      createCompany: (input: CreateCompanyInput) => post<PlatformCompany>('/platform/companies', input),
      updateCompany: (id: string, input: UpdateCompanyInput) => patch<PlatformCompany>(`/platform/companies/${id}`, input),
      setModules: (id: string, input: SetModulesInput) => put<PlatformCompany>(`/platform/companies/${id}/modules`, input),
      uploadLogo: (id: string, file: Blob, filename = 'logo') => {
        const fd = new FormData();
        fd.append('file', file, filename);
        return post<PlatformCompany>(`/platform/companies/${id}/logo`, fd);
      },
      createAdmin: (id: string, input: CreateCompanyAdminInput) => post<PlatformCompany>(`/platform/companies/${id}/admin`, input),
      resetAdminPassword: (id: string, userId: string, input: ResetPasswordInput) =>
        post<void>(`/platform/companies/${id}/admin/${userId}/password`, input),
    },
    company: {
      profile: () => get<CompanyProfile>('/company/profile'),
      updateProfile: (input: UpdateProfileInput) => patch<CompanyProfile>('/company/profile', input),
      uploadLogo: (file: Blob, filename = 'logo') => {
        const fd = new FormData();
        fd.append('file', file, filename);
        return post<CompanyProfile>('/company/logo', fd);
      },
    },
    users: {
      list: () => get<CompanyUser[]>('/users'),
      get: (id: string) => get<CompanyUser>(`/users/${id}`),
      create: (input: CreateUserInput) => post<CompanyUser>('/users', input),
      update: (id: string, input: UpdateUserInput) => patch<CompanyUser>(`/users/${id}`, input),
    },
    roles: {
      list: () => get<Role[]>('/roles'),
      create: (input: RoleInput) => post<Role>('/roles', input),
      update: (id: string, input: RoleInput) => patch<Role>(`/roles/${id}`, input),
    },
    finance: {
      accounts: () => get<MoneyAccount[]>('/accounts'),
      setOpeningBalance: (id: string, input: SetOpeningBalanceInput, idempotencyKey: string) =>
        post<JournalEntry>(`/accounts/${id}/opening-balance`, input, { 'idempotency-key': idempotencyKey }),
      entry: (id: string) => get<JournalEntry>(`/entries/${id}`),
      reverse: (id: string, input: ReverseEntryInput, idempotencyKey: string) =>
        post<JournalEntry>(`/entries/${id}/reverse`, input, { 'idempotency-key': idempotencyKey }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
