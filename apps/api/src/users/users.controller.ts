import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { type CompanyUser, CreateUserInput, SetUserProjectsInput, UpdateUserInput } from '@seds/contracts';
import { appUser, company, membership, project, projectAssignment, refreshToken, role, type Tx } from '@seds/db';
import { and, asc, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { PasswordService } from '../auth/tokens.service';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { TenantDb } from '../db/db.module';

/** Company employees and their roles. Managed by the company's own administrator. */
@Controller('users')
export class UsersController {
  constructor(
    private readonly db: TenantDb,
    private readonly passwords: PasswordService,
  ) {}

  private select(tx: Tx) {
    return tx
      .select({
        id: appUser.id,
        name: appUser.name,
        email: appUser.email,
        phone: appUser.phone,
        roleId: membership.roleId,
        roleName: role.name,
        status: membership.status,
      })
      .from(membership)
      .innerJoin(appUser, eq(appUser.id, membership.userId))
      .innerJoin(role, eq(role.id, membership.roleId));
  }

  private async one(tx: Tx, companyId: string, userId: string): Promise<CompanyUser> {
    const [u] = await this.select(tx).where(and(eq(membership.companyId, companyId), eq(membership.userId, userId)));
    if (!u) throw notFound('User');
    return u;
  }

  @Tenant('core', 'user.manage')
  @Get()
  list(@TenantCtx() t: TenantContext): Promise<CompanyUser[]> {
    return this.db.run(t, (tx) => this.select(tx).where(eq(membership.companyId, t.companyId)).orderBy(asc(appUser.name)));
  }

  @Tenant('core', 'user.manage')
  @Get(':id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.one(tx, t.companyId, id));
  }

  @Tenant('core', 'user.manage')
  @Post()
  async create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(CreateUserInput, body);
    const passwordHash = input.password ? await this.passwords.hash(input.password) : null;
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: role.id }).from(role).where(and(eq(role.id, input.roleId), eq(role.companyId, t.companyId)));
      if (!r) throw new AppError(400, 'validation_failed', 'Choose a role', { roleId: ['Unknown role'] });

      const [c] = await tx.select({ limits: company.limits }).from(company).where(eq(company.id, t.companyId));
      if (c?.limits.maxUsers) {
        const [n] = await tx
          .select({ n: count() })
          .from(membership)
          .where(and(eq(membership.companyId, t.companyId), eq(membership.status, 'active')));
        if ((n?.n ?? 0) >= c.limits.maxUsers) throw conflict(`Your licence allows ${c.limits.maxUsers} active users`);
      }

      const identifier = input.email ?? input.phone!;
      const found = await tx.execute<{ id: string; is_platform_admin: boolean }>(
        sql`select id, is_platform_admin from auth_find_user(${identifier})`,
      );
      let userId = found.rows[0]?.id;
      if (found.rows[0]?.is_platform_admin) throw conflict('This email or phone belongs to a SEDS administrator');
      if (userId) {
        const [existing] = await tx
          .select({ id: membership.id })
          .from(membership)
          .where(and(eq(membership.companyId, t.companyId), eq(membership.userId, userId)));
        if (existing) throw conflict('This person is already a user of your company');
      } else {
        if (!passwordHash) throw new AppError(400, 'validation_failed', 'Set a password for the new user', { password: ['Required'] });
        const created = await tx.execute<{ id: string }>(
          sql`select create_app_user(${input.name}, ${input.email ?? null}, ${input.phone ?? null}, ${passwordHash}) as id`,
        );
        userId = created.rows[0]!.id;
      }
      await tx.insert(membership).values({ companyId: t.companyId, userId, roleId: input.roleId, createdBy: t.userId });
      const after = await this.one(tx, t.companyId, userId);
      await audit(tx, t, 'user.create', 'membership', userId, null, after);
      return after;
    });
  }

  @Tenant('core', 'user.manage')
  @Patch(':id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateUserInput, body);
    return this.db.run(t, async (tx) => {
      const before = await this.one(tx, t.companyId, id);
      if (id === t.userId) throw conflict('You cannot change your own role or status');
      if (input.roleId) {
        const [r] = await tx.select({ id: role.id }).from(role).where(and(eq(role.id, input.roleId), eq(role.companyId, t.companyId)));
        if (!r) throw new AppError(400, 'validation_failed', 'Choose a role', { roleId: ['Unknown role'] });
      }
      // Keep at least one active Owner so the company can always be administered.
      const losingOwner = (input.roleId && input.roleId !== before.roleId) || input.status === 'inactive';
      if (losingOwner) {
        const [owner] = await tx.select({ id: role.id }).from(role).where(and(eq(role.companyId, t.companyId), eq(role.systemKey, 'owner')));
        if (owner && before.roleId === owner.id) {
          const [n] = await tx
            .select({ n: count() })
            .from(membership)
            .where(and(eq(membership.companyId, t.companyId), eq(membership.roleId, owner.id), eq(membership.status, 'active'), ne(membership.userId, id)));
          if (!n?.n) throw conflict('The company needs at least one active Owner');
        }
      }
      await tx
        .update(membership)
        .set({ ...(input.roleId && { roleId: input.roleId }), ...(input.status && { status: input.status }) })
        .where(and(eq(membership.companyId, t.companyId), eq(membership.userId, id)));
      if (input.status === 'inactive') {
        await tx
          .update(refreshToken)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshToken.userId, id), eq(refreshToken.companyId, t.companyId), isNull(refreshToken.revokedAt)));
      }
      const after = await this.one(tx, t.companyId, id);
      await audit(tx, t, 'user.update', 'membership', id, before, after);
      return after;
    });
  }

  /** Projects a user is assigned to. Limits every permission their role holds "for assigned projects". */
  @Tenant('core', 'user.manage')
  @Get(':id/projects')
  projects(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      await this.one(tx, t.companyId, id);
      const rows = await tx
        .select({ projectId: projectAssignment.projectId })
        .from(projectAssignment)
        .where(and(eq(projectAssignment.companyId, t.companyId), eq(projectAssignment.userId, id)));
      return { projectIds: rows.map((r) => r.projectId) };
    });
  }

  @Tenant('core', 'user.manage')
  @Put(':id/projects')
  setProjects(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { projectIds } = parse(SetUserProjectsInput, body);
    const unique = [...new Set(projectIds)];
    return this.db.run(t, async (tx) => {
      await this.one(tx, t.companyId, id);
      if (unique.length) {
        const found = await tx.select({ id: project.id }).from(project).where(and(eq(project.companyId, t.companyId), inArray(project.id, unique)));
        if (found.length !== unique.length) throw new AppError(400, 'validation_failed', 'Unknown project', { projectIds: ['Unknown project'] });
      }
      const before = await tx.select({ projectId: projectAssignment.projectId }).from(projectAssignment).where(and(eq(projectAssignment.companyId, t.companyId), eq(projectAssignment.userId, id)));
      await tx.delete(projectAssignment).where(and(eq(projectAssignment.companyId, t.companyId), eq(projectAssignment.userId, id)));
      if (unique.length) await tx.insert(projectAssignment).values(unique.map((projectId) => ({ companyId: t.companyId, userId: id, projectId })));
      await audit(tx, t, 'user.projects', 'membership', id, before.map((b) => b.projectId), unique);
      return { projectIds: unique };
    });
  }
}
