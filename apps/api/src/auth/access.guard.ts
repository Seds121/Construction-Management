import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CORE_MODULE } from '@seds/permissions';
import { ACCESS_KEY, type AccessRule, type SedsRequest } from '../common/access';
import { AppError, forbidden, unauthenticated } from '../common/errors';
import { AccessLoader } from './access-loader.service';
import { TokensService } from './tokens.service';

export const ACCESS_COOKIE = 'seds_at';
export const REFRESH_COOKIE = 'seds_rt';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The one global guard. For every request, in order:
 *   1. the route must declare an access rule (otherwise it is refused)
 *   2. the access token must be valid (unless public)
 *   3. platform routes need a SEDS platform admin
 *   4. tenant routes: company active → member active → module enabled → permission held
 * Project scope (site managers limited to assigned projects) is the fifth check. It
 * depends on which project a request touches, so handlers apply it with the helpers
 * in common/scope.ts; the guard loads the user's assigned projects for them.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly access: AccessLoader,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!rule) throw new AppError(403, 'forbidden', 'Route has no access rule');
    if (rule.kind === 'public') return true;

    const req = ctx.switchToHttp().getRequest<SedsRequest>();
    const header = req.headers.authorization;
    const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const cookie = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
    const token = bearer ?? cookie;
    if (!token) throw unauthenticated();
    const claims = this.tokens.verifyAccess(token);
    if (!claims) throw unauthenticated('Your session has expired');

    const viaCookie = !bearer;
    // Cookie-authenticated writes must come from our own scripts (custom header forces a CORS preflight).
    if (viaCookie && !SAFE_METHODS.has(req.method) && !req.headers['x-requested-with']) {
      throw forbidden('Missing request header');
    }
    req.auth = { userId: claims.sub, companyId: claims.cid, isPlatformAdmin: claims.pa, viaCookie };

    if (rule.kind === 'authenticated') return true;
    if (rule.kind === 'platform') {
      if (!claims.pa) throw forbidden();
      return true;
    }

    // Tenant route
    if (!claims.cid) throw forbidden('Choose a company first');
    const a = await this.access.load(claims.cid, claims.sub);
    if (!a) throw new AppError(403, 'forbidden', 'You are not a member of this company');
    if (a.companyStatus !== 'active') throw new AppError(403, 'company_suspended', 'This company account is suspended');
    if (a.membershipStatus !== 'active') throw new AppError(403, 'forbidden', 'Your access to this company has been removed');
    if (rule.module !== CORE_MODULE && !a.modules.includes(rule.module)) {
      // Behave as if the route does not exist for this company.
      throw new AppError(404, 'module_disabled', 'This feature is not enabled for your company');
    }
    if (rule.permission !== 'member') {
      const needed = Array.isArray(rule.permission) ? rule.permission : [rule.permission];
      if (!a.grants.some((g) => needed.includes(g.key))) throw forbidden();
    }

    req.tenant = {
      companyId: claims.cid,
      userId: claims.sub,
      roleId: a.roleId,
      modules: a.modules,
      grants: a.grants,
      assignedProjectIds: a.assignedProjectIds,
      ip: req.ip ?? null,
    };
    return true;
  }
}
