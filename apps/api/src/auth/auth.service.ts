import { Injectable } from '@nestjs/common';
import type { LoginInput, LoginResult, TokenPair } from '@seds/contracts';
import { appUser, refreshToken } from '@seds/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { AppError, unauthenticated } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { AccessLoader } from './access-loader.service';
import { PasswordService, TokensService } from './tokens.service';

interface FoundUser {
  id: string;
  name: string;
  password_hash: string;
  status: 'active' | 'disabled';
  is_platform_admin: boolean;
  locked_until: Date | null;
}

@Injectable()
export class AuthService {
  /** Verified against when the user does not exist, so timing does not reveal valid identifiers. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly tenantDb: TenantDb,
    private readonly tokens: TokensService,
    private readonly passwords: PasswordService,
    private readonly access: AccessLoader,
  ) {}

  async login(input: LoginInput, device: string | null): Promise<LoginResult> {
    const db = this.tenantDb.db;
    const found = await db.execute<FoundUser & Record<string, unknown>>(sql`select * from auth_find_user(${input.identifier})`);
    const user = found.rows[0];
    if (!user) {
      this.dummyHash ??= this.passwords.hash('no-such-user-placeholder');
      await this.passwords.verify(await this.dummyHash, input.password);
      throw new AppError(401, 'invalid_credentials', 'Email, phone or password is incorrect');
    }
    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      throw new AppError(429, 'rate_limited', 'Too many failed sign-ins. Try again in 15 minutes.');
    }
    const ok = await this.passwords.verify(user.password_hash, input.password);
    await db.execute(sql`select auth_record_login(${user.id}::uuid, ${ok})`);
    if (!ok || user.status !== 'active') {
      throw new AppError(401, 'invalid_credentials', 'Email, phone or password is incorrect');
    }

    const companyId = user.is_platform_admin ? null : await this.pickCompany(user.id, input.companyId);
    const tokens = await this.issue(user.id, companyId, user.is_platform_admin, device);
    return { ...tokens, me: await this.access.buildMe(user.id, companyId) };
  }

  /** The requested company if the user may open it, otherwise their first active one. */
  private async pickCompany(userId: string, requested?: string): Promise<string> {
    const memberships = await this.access.memberships(userId);
    const active = memberships.filter((m) => m.companyStatus === 'active');
    if (!memberships.length) throw new AppError(403, 'forbidden', 'Your account has no company access');
    if (!active.length) throw new AppError(403, 'company_suspended', 'This company account is suspended');
    const chosen = active.find((m) => m.companyId === requested) ?? active[0]!;
    return chosen.companyId;
  }

  async refresh(token: string | undefined, device: string | null): Promise<TokenPair & { companyId: string | null }> {
    if (!token) throw unauthenticated();
    const hash = this.tokens.hashRefresh(token);
    const db = this.tenantDb.db;
    const [row] = await db.select().from(refreshToken).where(eq(refreshToken.tokenHash, hash));
    if (!row) throw unauthenticated('Your session has ended. Please sign in again.');
    if (row.revokedAt) {
      // A rotated token was used again: assume theft and end every session of this user.
      await db
        .update(refreshToken)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshToken.userId, row.userId), isNull(refreshToken.revokedAt)));
      throw unauthenticated('Your session has ended. Please sign in again.');
    }
    if (row.expiresAt < new Date()) throw unauthenticated('Your session has expired. Please sign in again.');

    const user = await this.tenantDb.asUser(row.userId, async (tx) => {
      const [u] = await tx.select({ status: appUser.status, pa: appUser.isPlatformAdmin }).from(appUser).where(eq(appUser.id, row.userId));
      return u;
    });
    if (!user || user.status !== 'active') throw unauthenticated();

    let companyId = row.companyId;
    if (companyId) {
      const memberships = await this.access.memberships(row.userId);
      if (!memberships.some((m) => m.companyId === companyId && m.companyStatus === 'active')) companyId = null;
    }
    const pair = await this.issue(row.userId, companyId, user.pa, device ?? row.device, row.id);
    return { ...pair, companyId };
  }

  async logout(token: string | undefined) {
    if (!token) return;
    await this.tenantDb.db
      .update(refreshToken)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshToken.tokenHash, this.tokens.hashRefresh(token)), isNull(refreshToken.revokedAt)));
  }

  async switchCompany(userId: string, companyId: string, currentRefresh: string | undefined, device: string | null): Promise<LoginResult> {
    const memberships = await this.access.memberships(userId);
    const m = memberships.find((x) => x.companyId === companyId);
    if (!m) throw new AppError(404, 'not_found', 'Company not found');
    if (m.companyStatus !== 'active') throw new AppError(403, 'company_suspended', 'This company account is suspended');
    await this.logout(currentRefresh);
    const pair = await this.issue(userId, companyId, false, device);
    return { ...pair, me: await this.access.buildMe(userId, companyId) };
  }

  private async issue(userId: string, companyId: string | null, pa: boolean, device: string | null, replaces?: string): Promise<TokenPair> {
    const { token, hash } = this.tokens.newRefreshToken();
    const db = this.tenantDb.db;
    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(refreshToken)
        .values({ userId, companyId, tokenHash: hash, device, expiresAt: new Date(Date.now() + this.tokens.refreshTtlMs) })
        .returning({ id: refreshToken.id });
      if (replaces) {
        await tx.update(refreshToken).set({ revokedAt: new Date(), replacedBy: created!.id }).where(eq(refreshToken.id, replaces));
      }
    });
    return {
      accessToken: this.tokens.signAccess({ sub: userId, cid: companyId, pa }),
      refreshToken: token,
      expiresIn: this.tokens.accessTtl,
    };
  }
}
