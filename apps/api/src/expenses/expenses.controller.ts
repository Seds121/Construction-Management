import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { type Expense, type ExpenseCategory, ExpenseCategoryInput, ExpenseInput, ExpenseListQuery, IDEMPOTENCY_HEADER, ReverseEntryInput } from '@seds/contracts';
import { appUser, expense, expenseCategory, moneyAccount, project, type Tx } from '@seds/db';
import { money } from '@seds/domain';
import type { PermissionKey } from '@seds/permissions';
import { and, asc, count, desc, eq, gte, ilike, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { assertAttachmentUsable, attachmentView } from '../attachments/attachments';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse, pgCode } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { resolveMoneyAccount } from '../finance/money-account';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey } from '../finance/reverse-hooks';
import { reverseRecord } from '../finance/reverse-record';
import { ProjectsService } from '../sales/projects.service';
import { StorageService } from '../storage/storage.service';

/** Who may read expense records (entry staff, accounts and the owner's dashboard). */
export const EXPENSE_READ: PermissionKey[] = ['expense.create', 'ledger.read', 'dashboard.company'];

ON_REVERSE.expense = async (tx, entryId, reversalId) => {
  const [e] = await tx
    .update(expense)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(expense.journalEntryId, entryId))
    .returning({ projectId: expense.projectId });
  if (e?.projectId) await tx.update(project).set({ lastActivityAt: new Date() }).where(eq(project.id, e.projectId));
};

/**
 * Company expenses (10A). A company expense is overhead (Dr overhead expense);
 * a project expense is a direct cost of that one project (Dr project other cost).
 * Either way it is recorded once and paid from the company account.
 */
@Controller()
export class ExpensesController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly projects: ProjectsService,
    private readonly storage: StorageService,
    private readonly documents: DocumentsService,
  ) {}

  // ------------------------------------------------------------ categories

  @Tenant('expenses', ['expense.create', 'ledger.read', 'dashboard.company', 'party.read_minimal'])
  @Get('expense-categories')
  categories(@TenantCtx() t: TenantContext): Promise<ExpenseCategory[]> {
    return this.db.run(t, (tx) =>
      tx
        .select({ id: expenseCategory.id, name: expenseCategory.name, status: expenseCategory.status })
        .from(expenseCategory)
        .where(eq(expenseCategory.companyId, t.companyId))
        .orderBy(asc(expenseCategory.name)),
    );
  }

  @Tenant('expenses', 'account.manage')
  @Post('expense-categories')
  createCategory(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(ExpenseCategoryInput, body);
    return this.db.run(t, async (tx) => {
      try {
        const [row] = await tx.insert(expenseCategory).values({ companyId: t.companyId, name: input.name, status: input.status ?? 'active' }).returning();
        await audit(tx, t, 'expense_category.create', 'expense_category', row!.id, null, input);
        return row;
      } catch (e) {
        if (pgCode(e).code === '23505') throw conflict('A category with this name already exists');
        throw e;
      }
    });
  }

  @Tenant('expenses', 'account.manage')
  @Patch('expense-categories/:id')
  updateCategory(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(ExpenseCategoryInput.partial(), body);
    return this.db.run(t, async (tx) => {
      try {
        const [row] = await tx.update(expenseCategory).set(input).where(and(eq(expenseCategory.id, id), eq(expenseCategory.companyId, t.companyId))).returning();
        if (!row) throw notFound('Category');
        await audit(tx, t, 'expense_category.update', 'expense_category', id, null, input);
        return row;
      } catch (e) {
        if (pgCode(e).code === '23505') throw conflict('A category with this name already exists');
        throw e;
      }
    });
  }

  // -------------------------------------------------------------- expenses

  async expense(tx: Tx, t: TenantContext, id: string): Promise<Expense> {
    const [r] = await tx
      .select({
        e: expense,
        category: { id: expenseCategory.id, name: expenseCategory.name },
        project: { id: project.id, code: project.code, name: project.name },
        account: { id: moneyAccount.id, name: moneyAccount.name },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(expense)
      .innerJoin(expenseCategory, eq(expenseCategory.id, expense.categoryId))
      .leftJoin(project, eq(project.id, expense.projectId))
      .innerJoin(moneyAccount, eq(moneyAccount.id, expense.moneyAccountId))
      .leftJoin(appUser, eq(appUser.id, expense.enteredBy))
      .where(and(eq(expense.id, id), eq(expense.companyId, t.companyId)));
    if (!r) throw notFound('Expense');
    const e = r.e;
    return {
      id: e.id,
      number: e.number,
      category: r.category,
      date: e.date,
      amount: e.amount,
      method: e.method,
      reference: e.reference,
      description: e.description,
      allocation: e.allocation,
      project: r.project?.id ? r.project : null,
      moneyAccount: r.account,
      attachment: await attachmentView(tx, this.storage, t.companyId, e.attachmentId),
      status: e.status,
      journalEntryId: e.journalEntryId,
      reversalEntryId: e.reversalEntryId,
      enteredBy: r.user?.id ? r.user : { id: e.enteredBy, name: 'Former user' },
      createdAt: e.createdAt.toISOString(),
    };
  }

  @Tenant('expenses', EXPENSE_READ)
  @Get('expenses')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(ExpenseListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: (SQL | undefined)[] = [eq(expense.companyId, t.companyId)];
      if (q.categoryId) where.push(eq(expense.categoryId, q.categoryId));
      if (q.projectId) where.push(eq(expense.projectId, q.projectId));
      if (q.allocation) where.push(eq(expense.allocation, q.allocation));
      if (q.method) where.push(eq(expense.method, q.method));
      if (q.from) where.push(gte(expense.date, q.from));
      if (q.to) where.push(lte(expense.date, q.to));
      if (q.q) where.push(or(ilike(expense.number, `%${q.q}%`), ilike(expense.description, `%${q.q}%`), ilike(expenseCategory.name, `%${q.q}%`)));
      const base = () => tx.select({ n: count(), total: sql<string>`coalesce(sum(${expense.amount}) filter (where ${expense.status} = 'posted'), 0)::text` });
      const [agg] = await base()
        .from(expense)
        .innerJoin(expenseCategory, eq(expenseCategory.id, expense.categoryId))
        .where(and(...where));
      const items = await tx
        .select({
          id: expense.id,
          number: expense.number,
          date: expense.date,
          amount: expense.amount,
          method: expense.method,
          description: expense.description,
          allocation: expense.allocation,
          status: expense.status,
          category: { id: expenseCategory.id, name: expenseCategory.name },
          project: { id: project.id, code: project.code, name: project.name },
        })
        .from(expense)
        .innerJoin(expenseCategory, eq(expenseCategory.id, expense.categoryId))
        .leftJoin(project, eq(project.id, expense.projectId))
        .where(and(...where))
        .orderBy(desc(expense.date), desc(expense.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return {
        items: items.map((i) => ({ ...i, project: i.project?.id ? i.project : null })),
        total: agg?.n ?? 0,
        page: q.page,
        limit: q.limit,
        totalAmount: money(agg?.total ?? 0).toFixed(2),
      };
    });
  }

  @Tenant('expenses', EXPENSE_READ)
  @Get('expenses/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.expense(tx, t, id));
  }

  @Tenant('expenses', 'expense.create')
  @Post('expenses')
  async create(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(ExpenseInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [cat] = await tx.select().from(expenseCategory).where(and(eq(expenseCategory.id, input.categoryId), eq(expenseCategory.companyId, t.companyId)));
      if (!cat) throw notFound('Category');
      if (cat.status !== 'active') throw new AppError(400, 'validation_failed', 'This category is archived', { categoryId: ['Archived'] });
      let p: { id: string; code: string } | null = null;
      if (input.allocation === 'project') {
        const [row] = await tx.select({ id: project.id, code: project.code }).from(project).where(and(eq(project.id, input.projectId!), eq(project.companyId, t.companyId)));
        if (!row) throw notFound('Project');
        p = row;
      }
      const acc = await resolveMoneyAccount(tx, t, input.moneyAccountId);
      await assertAttachmentUsable(tx, t, input.attachmentId);
      const amount = money(input.amount).toFixed(2);
      const number = await nextDocumentNumber(tx, t.companyId, 'expense');
      const dims = { projectId: p?.id ?? null };
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'expense',
        date: input.date,
        memo: `Expense ${number} · ${cat.name}${p ? ` · ${p.code}` : ''}`,
        idempotencyKey: idem,
        lines: [
          { account: p ? 'project_other_cost' : 'overhead_expense', debit: amount, ...dims },
          { account: { id: acc.ledgerAccountId }, credit: amount, ...dims },
        ],
      });
      const [row] = await tx
        .insert(expense)
        .values({
          companyId: t.companyId,
          number,
          categoryId: cat.id,
          date: input.date,
          amount,
          method: input.method,
          reference: input.reference ?? null,
          description: input.description,
          allocation: input.allocation,
          projectId: p?.id ?? null,
          moneyAccountId: acc.id,
          attachmentId: input.attachmentId ?? null,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: expense.id });
      if (p) await this.projects.touch(tx, p.id);
      await audit(tx, t, 'expense.create', 'expense', row!.id, null, { number, amount, allocation: input.allocation, projectId: p?.id ?? null });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: expense.id }).from(expense).where(eq(expense.journalEntryId, entryId));
      if (!r) throw notFound('Expense');
      return this.expense(tx, t, r.id);
    });
  }

  @Tenant('expenses', 'entry.reverse')
  @Post('expenses/:id/reverse')
  async reverse(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'expense', (tx) => this.expense(tx, t, id));
    res.status(replay ? 200 : 201);
    return this.get(t, id);
  }

  /** Expense voucher (internal document). */
  @Tenant('expenses', EXPENSE_READ)
  @Get('expenses/:id/document')
  async document(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const { e, brand } = await this.db.run(t, async (tx) => ({ e: await this.expense(tx, t, id), brand: await this.documents.brand(tx, t.companyId) }));
    await this.documents.send(res, format, e.number, this.documents.expense(brand, e));
  }
}

