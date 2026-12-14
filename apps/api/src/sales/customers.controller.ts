import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { type Customer, CustomerInput, ListQuery, UpdateCustomerInput } from '@seds/contracts';
import { customer, project, quotation, type Tx } from '@seds/db';
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { AccessLoader } from '../auth/access-loader.service';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, notFound, parse } from '../common/errors';
import { projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { nextDocumentNumber } from '../finance/posting.service';
import { buildStatement } from './views';

const StatementQuery = z.object({ projectId: z.uuid().optional() });

function toCustomer(c: typeof customer.$inferSelect): Customer {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    phone: c.phone,
    relation: c.relation,
    cnic: c.cnic,
    address: c.address,
    notes: c.notes,
    status: c.status,
    createdAt: c.createdAt.toISOString(),
  };
}

/** Customers are internal records only; they never log in. */
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly db: TenantDb,
    private readonly access: AccessLoader,
    private readonly documents: DocumentsService,
  ) {}

  private async one(tx: Tx, companyId: string, id: string) {
    const [c] = await tx.select().from(customer).where(and(eq(customer.id, id), eq(customer.companyId, companyId)));
    if (!c) throw notFound('Customer');
    return c;
  }

  @Tenant('core', 'party.read_minimal')
  @Get()
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(ListQuery.extend({ status: z.enum(['active', 'archived', 'all']).default('active') }), query);
    return this.db.run(t, async (tx) => {
      const where: SQL[] = [eq(customer.companyId, t.companyId)];
      if (q.status !== 'all') where.push(eq(customer.status, q.status));
      if (q.q) where.push(or(ilike(customer.name, `%${q.q}%`), ilike(customer.code, `%${q.q}%`), ilike(customer.phone, `%${q.q}%`))!);
      const [total] = await tx.select({ n: count() }).from(customer).where(and(...where));
      const rows = await tx
        .select()
        .from(customer)
        .where(and(...where))
        .orderBy(asc(customer.name))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items: rows.map(toCustomer), total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('core', 'party.read_minimal')
  @Get(':id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const c = toCustomer(await this.one(tx, t.companyId, id));
      const projects = await tx
        .select({ id: project.id, code: project.code, name: project.name, status: project.status })
        .from(project)
        .where(and(eq(project.companyId, t.companyId), eq(project.customerId, id)))
        .orderBy(desc(project.lastActivityAt));
      const quotations = t.grants.some((g) => g.key === 'quotation.create')
        ? await tx
            .select({ id: quotation.id, number: quotation.number, version: quotation.version, status: quotation.status, total: quotation.total })
            .from(quotation)
            .where(and(eq(quotation.companyId, t.companyId), eq(quotation.customerId, id)))
            .orderBy(desc(quotation.createdAt))
        : [];
      return { ...c, projects, quotations };
    });
  }

  @Tenant('projects', 'customer.manage')
  @Post()
  create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(CustomerInput, body);
    return this.db.run(t, async (tx) => {
      const code = await nextDocumentNumber(tx, t.companyId, 'customer');
      const [row] = await tx
        .insert(customer)
        .values({ companyId: t.companyId, code, name: input.name, phone: input.phone ?? null, relation: input.relation ?? null, cnic: input.cnic ?? null, address: input.address ?? null, notes: input.notes ?? null, createdBy: t.userId })
        .returning();
      await audit(tx, t, 'customer.create', 'customer', row!.id, null, row);
      return toCustomer(row!);
    });
  }

  @Tenant('projects', 'customer.manage')
  @Patch(':id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateCustomerInput, body);
    return this.db.run(t, async (tx) => {
      const before = await this.one(tx, t.companyId, id);
      const [after] = await tx
        .update(customer)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(customer.id, id), eq(customer.companyId, t.companyId)))
        .returning();
      await audit(tx, t, 'customer.update', 'customer', id, before, after);
      return toCustomer(after!);
    });
  }

  private async statement(t: TenantContext, id: string, query: unknown) {
    const { projectId: requested } = parse(StatementQuery, query);
    return this.db.run(t, async (tx) => {
      await this.one(tx, t.companyId, id);
      const scope = projectScope(t, 'party.read_balance');
      const where = [eq(project.companyId, t.companyId), eq(project.customerId, id)];
      if (scope !== null) where.push(inArray(project.id, scope.length ? scope : ['00000000-0000-0000-0000-000000000000']));
      const projects = await tx.select({ id: project.id }).from(project).where(and(...where));
      const projectId = requested ?? (projects.length === 1 ? projects[0]!.id : undefined);
      if (!projectId) throw new AppError(400, 'validation_failed', 'Choose a project for the statement', { projectId: ['Required'] });
      if (!projects.some((p) => p.id === projectId)) throw notFound('Project');
      return buildStatement(tx, this.access, t.companyId, id, projectId);
    });
  }

  /** Customer payment statement: contract value, dated payments, total received, remaining balance. */
  @Tenant('core', 'party.read_balance')
  @Get(':id/statement')
  getStatement(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.statement(t, id, query);
  }

  @Tenant('core', 'party.read_balance')
  @Get(':id/statement/document')
  async statementDocument(
    @TenantCtx() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    const s = await this.statement(t, id, { projectId: query.projectId });
    const brand = await this.db.run(t, (tx) => this.documents.brand(tx, t.companyId));
    await this.documents.send(res, query.format, `statement-${s.project.code}`, this.documents.statement(brand, s));
  }
}
