import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { type Role, RoleInput } from '@seds/contracts';
import { membership, role, rolePermission, type Tx } from '@seds/db';
import { permissionDef } from '@seds/permissions';
import { and, asc, count, eq } from 'drizzle-orm';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { TenantDb } from '../db/db.module';

/** Company roles. Seeded with Owner, Accountant, Site manager and Data entry; editable per company. */
@Controller('roles')
export class RolesController {
  constructor(private readonly db: TenantDb) {}

  private async all(tx: Tx, companyId: string): Promise<Role[]> {
    const roles = await tx.select().from(role).where(eq(role.companyId, companyId)).orderBy(asc(role.createdAt));
    const perms = await tx.select().from(rolePermission).where(eq(rolePermission.companyId, companyId));
    const counts = await tx
      .select({ roleId: membership.roleId, n: count() })
      .from(membership)
      .where(and(eq(membership.companyId, companyId), eq(membership.status, 'active')))
      .groupBy(membership.roleId);
    return roles.map((r) => ({
      id: r.id,
      name: r.name,
      systemKey: r.systemKey,
      grants: perms
        .filter((p) => p.roleId === r.id)
        .map((p) => ({ key: p.permissionKey as Role['grants'][number]['key'], projectScoped: p.projectScoped })),
      userCount: counts.find((c) => c.roleId === r.id)?.n ?? 0,
    }));
  }

  private validate(input: RoleInput) {
    const seen = new Set<string>();
    for (const g of input.grants) {
      if (seen.has(g.key)) throw new AppError(400, 'validation_failed', `Permission ${g.key} is listed twice`);
      seen.add(g.key);
      if (g.projectScoped && !permissionDef(g.key).scopable) {
        throw new AppError(400, 'validation_failed', `${permissionDef(g.key).label} cannot be limited to assigned projects`);
      }
    }
  }

  private async writeGrants(tx: Tx, companyId: string, roleId: string, input: RoleInput) {
    await tx.delete(rolePermission).where(eq(rolePermission.roleId, roleId));
    if (input.grants.length) {
      await tx.insert(rolePermission).values(input.grants.map((g) => ({ companyId, roleId, permissionKey: g.key, projectScoped: g.projectScoped })));
    }
  }

  @Tenant('core', 'role.manage')
  @Get()
  list(@TenantCtx() t: TenantContext) {
    return this.db.run(t, (tx) => this.all(tx, t.companyId));
  }

  @Tenant('core', 'role.manage')
  @Post()
  create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(RoleInput, body);
    this.validate(input);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.insert(role).values({ companyId: t.companyId, name: input.name }).returning();
      await this.writeGrants(tx, t.companyId, r!.id, input);
      await audit(tx, t, 'role.create', 'role', r!.id, null, input);
      return (await this.all(tx, t.companyId)).find((x) => x.id === r!.id)!;
    });
  }

  @Tenant('core', 'role.manage')
  @Patch(':id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(RoleInput, body);
    this.validate(input);
    return this.db.run(t, async (tx) => {
      const before = (await this.all(tx, t.companyId)).find((x) => x.id === id);
      if (!before) throw notFound('Role');
      // The Owner role always holds everything, so a company cannot lock itself out.
      if (before.systemKey === 'owner') throw conflict('The Owner role cannot be changed');
      await tx.update(role).set({ name: input.name }).where(eq(role.id, id));
      await this.writeGrants(tx, t.companyId, id, input);
      const after = (await this.all(tx, t.companyId)).find((x) => x.id === id)!;
      await audit(tx, t, 'role.update', 'role', id, before, after);
      return after;
    });
  }
}
