import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Grant, ModuleKey, PermissionKey, RouteModule } from '@seds/permissions';
import type { Request } from 'express';

/**
 * Every route declares exactly one access rule. A test enumerates all routes
 * and fails if any is missing, so nothing is reachable by accident.
 *
 * - public:        no sign-in (login, refresh, signed file links, health)
 * - authenticated: any signed-in user, company optional (/me, switch company)
 * - platform:      SEDS platform administrators only
 * - tenant:        an active member of an active company, with the module enabled
 *                  and, when given, the permission held
 */
export type AccessRule =
  | { kind: 'public' }
  | { kind: 'authenticated' }
  | { kind: 'platform' }
  | { kind: 'tenant'; module: RouteModule; permission: PermissionKey | PermissionKey[] | 'member' };

export const ACCESS_KEY = 'seds:access';

export const Public = () => SetMetadata(ACCESS_KEY, { kind: 'public' } satisfies AccessRule);
export const Authenticated = () => SetMetadata(ACCESS_KEY, { kind: 'authenticated' } satisfies AccessRule);
export const PlatformOnly = () => SetMetadata(ACCESS_KEY, { kind: 'platform' } satisfies AccessRule);
/**
 * Tenant route: `@Tenant('finance', 'ledger.read')`, `@Tenant('core', 'member')` for any member,
 * or a list of permissions of which the user needs any one.
 */
export const Tenant = (module: RouteModule, permission: PermissionKey | PermissionKey[] | 'member') =>
  SetMetadata(ACCESS_KEY, { kind: 'tenant', module, permission } satisfies AccessRule);

/** Who is calling, from a verified access token. */
export interface AuthContext {
  userId: string;
  companyId: string | null;
  isPlatformAdmin: boolean;
  /** true when the token came from a cookie (web) rather than a bearer header (mobile). */
  viaCookie: boolean;
}

/** Tenant context loaded by the access guard for tenant routes. */
export interface TenantContext {
  companyId: string;
  userId: string;
  roleId: string;
  modules: ModuleKey[];
  grants: Grant[];
  /** Projects the user is assigned to; limits project-scoped grants. */
  assignedProjectIds: string[];
  ip: string | null;
}

export interface SedsRequest extends Request {
  auth?: AuthContext;
  tenant?: TenantContext;
}

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<SedsRequest>();
  if (!req.auth) throw new Error('Auth context missing: route is not authenticated');
  return req.auth;
});

export const TenantCtx = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantContext => {
  const req = ctx.switchToHttp().getRequest<SedsRequest>();
  if (!req.tenant) throw new Error('Tenant context missing: route is not a tenant route');
  return req.tenant;
});

export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string | null => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return req.ip ?? null;
});
