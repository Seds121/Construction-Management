import { Injectable } from '@nestjs/common';
import { companyProfile, company, membership, moduleEntitlement, projectAssignment, role, rolePermission, appUser, type Tx } from '@seds/db';
import type { Me } from '@seds/contracts';
import { resolveCompanyTheme } from '@seds/domain';
import { isModuleKey, isPermissionKey, type Grant, type ModuleKey } from '@seds/permissions';
import { and, asc, eq } from 'drizzle-orm';
import { TenantDb } from '../db/db.module';
import { StorageService } from '../storage/storage.service';

export interface MembershipAccess {
  companyStatus: 'active' | 'suspended';
  membershipStatus: 'active' | 'inactive';
  roleId: string;
  roleName: string;
  modules: ModuleKey[];
  grants: Grant[];
  assignedProjectIds: string[];
}

/** Reads what a user may do in a company. Used by the access guard and by GET /me. */
@Injectable()
export class AccessLoader {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly storage: StorageService,
  ) {}

  async loadInTx(tx: Tx, companyId: string, userId: string): Promise<MembershipAccess | null> {
    const [row] = await tx
      .select({
        companyStatus: company.status,
        membershipStatus: membership.status,
        roleId: membership.roleId,
        roleName: role.name,
      })
      .from(membership)
      .innerJoin(company, eq(company.id, membership.companyId))
      .innerJoin(role, eq(role.id, membership.roleId))
      .where(and(eq(membership.companyId, companyId), eq(membership.userId, userId)));
    if (!row) return null;
    const mods = await tx
      .select({ key: moduleEntitlement.moduleKey })
      .from(moduleEntitlement)
      .where(and(eq(moduleEntitlement.companyId, companyId), eq(moduleEntitlement.enabled, true)));
    const perms = await tx
      .select({ key: rolePermission.permissionKey, projectScoped: rolePermission.projectScoped })
      .from(rolePermission)
      .where(eq(rolePermission.roleId, row.roleId));
    const assigned = perms.some((p) => p.projectScoped)
      ? await tx
          .select({ id: projectAssignment.projectId })
          .from(projectAssignment)
          .where(and(eq(projectAssignment.companyId, companyId), eq(projectAssignment.userId, userId)))
      : [];
    return {
      ...row,
      modules: mods.map((m) => m.key).filter(isModuleKey),
      grants: perms.filter((p) => isPermissionKey(p.key)).map((p) => ({ key: p.key as Grant['key'], projectScoped: p.projectScoped })),
      assignedProjectIds: assigned.map((a) => a.id),
    };
  }

  load(companyId: string, userId: string) {
    return this.tenantDb.run({ companyId, userId }, (tx) => this.loadInTx(tx, companyId, userId));
  }

  /** Active memberships in active companies, oldest first. */
  async memberships(userId: string) {
    return this.tenantDb.asUser(userId, (tx) =>
      tx
        .select({
          companyId: membership.companyId,
          companyName: company.name,
          companyStatus: company.status,
          roleName: role.name,
        })
        .from(membership)
        .innerJoin(company, eq(company.id, membership.companyId))
        .innerJoin(role, eq(role.id, membership.roleId))
        .where(and(eq(membership.userId, userId), eq(membership.status, 'active')))
        .orderBy(asc(membership.createdAt)),
    );
  }

  /** The user's own welcome-screen and tour choices. */
  async updatePrefs(userId: string, input: { welcomeHidden?: boolean; tourDone?: boolean }) {
    const set: Partial<typeof appUser.$inferInsert> = {};
    if (input.welcomeHidden !== undefined) set.welcomeHidden = input.welcomeHidden;
    if (input.tourDone !== undefined) set.tourDoneAt = input.tourDone ? new Date() : null;
    if (Object.keys(set).length === 0) return;
    await this.tenantDb.asUser(userId, (tx) => tx.update(appUser).set(set).where(eq(appUser.id, userId)));
  }

  async buildMe(userId: string, companyId: string | null): Promise<Me> {
    const memberships = await this.memberships(userId);
    const base = await this.tenantDb.asUser(userId, async (tx) => {
      const [u] = await tx
        .select({
          id: appUser.id,
          name: appUser.name,
          email: appUser.email,
          phone: appUser.phone,
          isPlatformAdmin: appUser.isPlatformAdmin,
          welcomeHidden: appUser.welcomeHidden,
          tourDoneAt: appUser.tourDoneAt,
        })
        .from(appUser)
        .where(eq(appUser.id, userId));
      return u;
    });
    if (!base) throw new Error('User vanished');
    const { tourDoneAt, ...user } = base;
    const me: Me = {
      user: { ...user, tourDone: tourDoneAt !== null },
      company: null,
      role: null,
      modules: [],
      grants: [],
      memberships: memberships
        .filter((m) => m.companyStatus === 'active')
        .map(({ companyId: id, companyName, roleName }) => ({ companyId: id, companyName, roleName })),
    };
    if (!companyId) return me;

    return this.tenantDb.run({ companyId, userId }, async (tx) => {
      const access = await this.loadInTx(tx, companyId, userId);
      if (!access || access.membershipStatus !== 'active') return me;
      const profile = await this.profileInTx(tx, companyId);
      return {
        ...me,
        company: profile,
        role: { id: access.roleId, name: access.roleName },
        modules: access.modules,
        grants: access.grants,
      };
    });
  }

  async profileInTx(tx: Tx, companyId: string) {
    const [p] = await tx
      .select({
        companyId: company.id,
        code: company.code,
        name: company.name,
        status: company.status,
        logoKey: companyProfile.logoKey,
        brandColor: companyProfile.brandColor,
        address: companyProfile.address,
        phones: companyProfile.phones,
        email: companyProfile.email,
        bankDetails: companyProfile.bankDetails,
        documentFooter: companyProfile.documentFooter,
        quotationTerms: companyProfile.quotationTerms,
        aiQuotationEnabled: companyProfile.aiQuotationEnabled,
        agreementParty: companyProfile.agreementParty,
        signatoryName: companyProfile.signatoryName,
        signatoryCnic: companyProfile.signatoryCnic,
        signatoryPhone: companyProfile.signatoryPhone,
        logoPalette: companyProfile.logoPalette,
        themeSidebarColor: companyProfile.themeSidebarColor,
        themeAccentColor: companyProfile.themeAccentColor,
        themeDefault: companyProfile.themeDefault,
        themeUserSwitch: companyProfile.themeUserSwitch,
        themePdf: companyProfile.themePdf,
      })
      .from(company)
      .leftJoin(companyProfile, eq(companyProfile.companyId, company.id))
      .where(eq(company.id, companyId));
    if (!p) throw new Error('Company not visible');
    const { logoKey, ...rest } = p;
    const logoPalette = rest.logoPalette ?? [];
    return {
      ...rest,
      logoPalette,
      themeDefault: rest.themeDefault ?? 'company',
      themeUserSwitch: rest.themeUserSwitch ?? true,
      themePdf: rest.themePdf ?? true,
      companyTheme: resolveCompanyTheme({
        logoPalette,
        brandColor: rest.brandColor,
        sidebarColor: rest.themeSidebarColor,
        accentColor: rest.themeAccentColor,
      }),
      phones: rest.phones ?? [],
      aiQuotationEnabled: rest.aiQuotationEnabled ?? false,
      logoUrl: logoKey ? await this.storage.signedUrl(logoKey, 3600) : null,
    };
  }
}
