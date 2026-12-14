import { Injectable } from '@nestjs/common';
import type { CreateCompanyAdminInput, CreateCompanyInput, PlatformCompany, UpdateCompanyInput } from '@seds/contracts';
import {
  appUser,
  CHART_OF_ACCOUNTS,
  COMPANY_CATALOGS,
  company,
  companyProfile,
  DOCUMENT_SEQUENCES,
  membership,
  moduleEntitlement,
  platformAuditEvent,
  refreshToken,
  role,
  type Tx,
} from '@seds/db';
import { DEFAULT_ROLES, defaultGrants, isModuleKey, MODULE_KEYS, type ModuleKey, type SystemRoleKey } from '@seds/permissions';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AppError, conflict, notFound } from '../common/errors';
import { PlatformDb } from '../db/db.module';
import { PasswordService } from '../auth/tokens.service';
import { logoPalette } from '../storage/logo-palette';
import { IMAGE_TYPES, StorageService } from '../storage/storage.service';

interface Actor {
  userId: string;
  ip: string | null;
}

/**
 * SEDS console. Runs on the seds_platform database role, which can see
 * companies, licences, branding and users, but has no grants on business tables.
 */
@Injectable()
export class PlatformService {
  constructor(
    private readonly db: PlatformDb,
    private readonly passwords: PasswordService,
    private readonly storage: StorageService,
  ) {}

  async list(): Promise<PlatformCompany[]> {
    return this.db.run(async (tx) => {
      const rows = await tx.select({ id: company.id }).from(company).orderBy(asc(company.createdAt));
      return Promise.all(rows.map((r) => this.dto(tx, r.id)));
    });
  }

  get(id: string) {
    return this.db.run((tx) => this.dto(tx, id));
  }

  async create(input: CreateCompanyInput & { phones: string[]; modules: ModuleKey[] }, actor: Actor): Promise<PlatformCompany> {
    const passwordHash = await this.passwords.hash(input.admin.password);
    return this.db.run(async (tx) => {
      const seq = await tx.execute<{ n: string }>(sql`select nextval('company_code_seq')::text as n`);
      const code = `SEDS-${seq.rows[0]!.n.padStart(3, '0')}`;
      const [created] = await tx
        .insert(company)
        .values({
          code,
          name: input.name,
          licenceStart: input.licenceStart ?? null,
          licenceEnd: input.licenceEnd ?? null,
          limits: input.limits ?? {},
        })
        .returning({ id: company.id });
      const companyId = created!.id;
      await tx.insert(companyProfile).values({ companyId, address: input.address ?? null, phones: input.phones, email: input.email ?? null });
      await this.writeModules(tx, companyId, input.modules);

      const roles = (Object.keys(DEFAULT_ROLES) as SystemRoleKey[]).map((key) => ({
        name: DEFAULT_ROLES[key].name,
        systemKey: key,
        grants: defaultGrants(key),
      }));
      await tx.execute(
        sql`select provision_company(${companyId}::uuid, ${JSON.stringify(roles)}::jsonb, ${JSON.stringify(CHART_OF_ACCOUNTS)}::jsonb, ${JSON.stringify(DOCUMENT_SEQUENCES)}::jsonb)`,
      );
      for (const [kind, rows] of Object.entries(COMPANY_CATALOGS)) {
        await tx.execute(sql`select seed_company_catalog(${companyId}::uuid, ${kind}, ${JSON.stringify(rows)}::jsonb)`);
      }
      await this.attachAdmin(tx, companyId, input.admin, passwordHash, actor);
      await this.log(tx, actor, companyId, 'company.create', { code, name: input.name, modules: input.modules });
      return this.dto(tx, companyId);
    });
  }

  async update(id: string, input: UpdateCompanyInput, actor: Actor) {
    return this.db.run(async (tx) => {
      const [before] = await tx.select().from(company).where(eq(company.id, id));
      if (!before) throw notFound('Company');
      await tx
        .update(company)
        .set({
          ...(input.name !== undefined && { name: input.name }),
          ...(input.status !== undefined && { status: input.status }),
          ...(input.licenceStart !== undefined && { licenceStart: input.licenceStart }),
          ...(input.licenceEnd !== undefined && { licenceEnd: input.licenceEnd }),
          ...(input.limits !== undefined && { limits: input.limits }),
          updatedAt: new Date(),
        })
        .where(eq(company.id, id));
      if (input.status === 'suspended' && before.status !== 'suspended') {
        // Records are kept; every open session for this company ends.
        await tx
          .update(refreshToken)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshToken.companyId, id), isNull(refreshToken.revokedAt)));
      }
      await this.log(tx, actor, id, 'company.update', input);
      return this.dto(tx, id);
    });
  }

  async setModules(id: string, modules: ModuleKey[], actor: Actor) {
    return this.db.run(async (tx) => {
      await this.mustExist(tx, id);
      await this.writeModules(tx, id, modules);
      await this.log(tx, actor, id, 'company.modules', { modules });
      return this.dto(tx, id);
    });
  }

  async uploadLogo(id: string, file: { buffer: Buffer; mimetype: string; size: number } | undefined, actor: Actor) {
    const ext = file ? IMAGE_TYPES[file.mimetype] : undefined;
    if (!file || !ext) throw new AppError(400, 'validation_failed', 'Upload a PNG, JPEG or WebP image', { file: ['Unsupported file'] });
    return this.db.run(async (tx) => {
      await this.mustExist(tx, id);
      const key = this.storage.companyKey(id, 'branding', ext);
      await this.storage.put(key, file.buffer, file.mimetype);
      const palette = await logoPalette(file.buffer);
      await tx
        .update(companyProfile)
        .set({ logoKey: key, logoPalette: palette, brandColor: null, themeSidebarColor: null, themeAccentColor: null, updatedAt: new Date() })
        .where(eq(companyProfile.companyId, id));
      await this.log(tx, actor, id, 'company.logo', { key });
      return this.dto(tx, id);
    });
  }

  async createAdmin(id: string, input: CreateCompanyAdminInput, actor: Actor) {
    const passwordHash = await this.passwords.hash(input.password);
    return this.db.run(async (tx) => {
      await this.mustExist(tx, id);
      await this.attachAdmin(tx, id, input, passwordHash, actor);
      return this.dto(tx, id);
    });
  }

  async resetAdminPassword(companyId: string, userId: string, password: string, actor: Actor) {
    const passwordHash = await this.passwords.hash(password);
    await this.db.run(async (tx) => {
      const admins = await this.admins(tx, companyId);
      if (!admins.some((a) => a.id === userId)) throw notFound('Company administrator');
      await tx.update(appUser).set({ passwordHash, updatedAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(appUser.id, userId));
      await tx.update(refreshToken).set({ revokedAt: new Date() }).where(and(eq(refreshToken.userId, userId), isNull(refreshToken.revokedAt)));
      await this.log(tx, actor, companyId, 'company.admin_password_reset', { userId });
    });
  }

  // -------------------------------------------------------------------------

  private async attachAdmin(tx: Tx, companyId: string, input: CreateCompanyAdminInput, passwordHash: string, actor: Actor) {
    const identifier = input.email ?? input.phone!;
    const found = await tx.execute<{ id: string; is_platform_admin: boolean }>(sql`select id, is_platform_admin from auth_find_user(${identifier})`);
    let userId = found.rows[0]?.id;
    if (found.rows[0]?.is_platform_admin) throw conflict('A SEDS platform administrator cannot be a company user');
    if (!userId) {
      const created = await tx.execute<{ id: string }>(
        sql`select create_app_user(${input.name}, ${input.email ?? null}, ${input.phone ?? null}, ${passwordHash}) as id`,
      );
      userId = created.rows[0]!.id;
    }
    await tx.execute(sql`select grant_company_admin(${companyId}::uuid, ${userId}::uuid, ${actor.userId}::uuid)`);
    await this.log(tx, actor, companyId, 'company.admin_create', { userId });
  }

  private async writeModules(tx: Tx, companyId: string, modules: ModuleKey[]) {
    const wanted = new Set(modules.filter(isModuleKey));
    for (const key of MODULE_KEYS) {
      await tx
        .insert(moduleEntitlement)
        .values({ companyId, moduleKey: key, enabled: wanted.has(key) })
        .onConflictDoUpdate({
          target: [moduleEntitlement.companyId, moduleEntitlement.moduleKey],
          set: {
            enabled: wanted.has(key),
            enabledAt: sql`case when ${moduleEntitlement.enabled} = ${wanted.has(key)} then ${moduleEntitlement.enabledAt} else now() end`,
          },
        });
    }
  }

  private async mustExist(tx: Tx, id: string) {
    const [c] = await tx.select({ id: company.id }).from(company).where(eq(company.id, id));
    if (!c) throw notFound('Company');
  }

  private async admins(tx: Tx, companyId: string) {
    return tx
      .select({ id: appUser.id, name: appUser.name, email: appUser.email, phone: appUser.phone })
      .from(membership)
      .innerJoin(role, eq(role.id, membership.roleId))
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .where(and(eq(membership.companyId, companyId), eq(role.systemKey, 'owner'), eq(membership.status, 'active')))
      .orderBy(asc(membership.createdAt));
  }

  private async dto(tx: Tx, id: string): Promise<PlatformCompany> {
    const [c] = await tx
      .select({ company, logoKey: companyProfile.logoKey })
      .from(company)
      .leftJoin(companyProfile, eq(companyProfile.companyId, company.id))
      .where(eq(company.id, id));
    if (!c) throw notFound('Company');
    const mods = await tx
      .select({ key: moduleEntitlement.moduleKey })
      .from(moduleEntitlement)
      .where(and(eq(moduleEntitlement.companyId, id), eq(moduleEntitlement.enabled, true), inArray(moduleEntitlement.moduleKey, [...MODULE_KEYS])));
    return {
      id: c.company.id,
      code: c.company.code,
      name: c.company.name,
      status: c.company.status,
      licenceStart: c.company.licenceStart,
      licenceEnd: c.company.licenceEnd,
      limits: c.company.limits,
      modules: mods.map((m) => m.key).filter(isModuleKey),
      logoUrl: c.logoKey ? await this.storage.signedUrl(c.logoKey, 3600) : null,
      createdAt: c.company.createdAt.toISOString(),
      admins: await this.admins(tx, id),
    };
  }

  private async log(tx: Tx, actor: Actor, companyId: string | null, action: string, detail: unknown) {
    await tx.insert(platformAuditEvent).values({ userId: actor.userId, companyId, action, detail, ip: actor.ip });
  }
}
