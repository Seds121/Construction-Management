import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import {
  type Employee,
  EmployeeInput,
  GenerateSalariesInput,
  IDEMPOTENCY_HEADER,
  ListQuery,
  Month,
  ReverseEntryInput,
  SalaryChangeInput,
  type SalaryMonth,
  type SalaryPayment,
  SalaryPaymentInput,
  type SalaryRecord,
  UpdateEmployeeInput,
} from '@seds/contracts';
import { appUser, employee, employeeSalary, journalEntry, moneyAccount, salaryObligation, salaryPayment, type Tx } from '@seds/db';
import { Decimal, money, sumMoney } from '@seds/domain';
import type { PermissionKey } from '@seds/permissions';
import { and, asc, count, desc, eq, ilike, inArray, lte, or, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse, pgCode } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { resolveMoneyAccount } from '../finance/money-account';
import { lockParty } from '../finance/party-balances';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey } from '../finance/reverse-hooks';
import { reverseRecord } from '../finance/reverse-record';
import { monthEnd, monthLabel, thisMonth } from '../common/months';

/** Who may read employee and salary records. Salaries are never shown to site or entry staff. */
export const SALARY_READ: PermissionKey[] = ['salary.manage', 'ledger.read', 'dashboard.company'];

const PaymentQuery = ListQuery.extend({ employeeId: z.uuid().optional(), month: Month.optional() });
const EmployeeQuery = z.object({ status: z.enum(['active', 'inactive', 'all']).default('active'), q: z.string().trim().max(100).optional() });

ON_REVERSE.salary_obligation = async (tx, entryId, reversalId) => {
  const [o] = await tx.select({ id: salaryObligation.id }).from(salaryObligation).where(eq(salaryObligation.journalEntryId, entryId));
  if (!o) return;
  await lockParty(tx, 'salary_obligation', o.id);
  const [paid] = await tx.select({ n: count() }).from(salaryPayment).where(and(eq(salaryPayment.obligationId, o.id), eq(salaryPayment.status, 'posted')));
  if (paid?.n) throw conflict('Salary has been paid against this record. Reverse those payments first.');
  await tx.update(salaryObligation).set({ status: 'reversed', reversalEntryId: reversalId }).where(eq(salaryObligation.id, o.id));
};

ON_REVERSE.salary_payment = async (tx, entryId, reversalId) => {
  await tx.update(salaryPayment).set({ status: 'reversed', reversalEntryId: reversalId }).where(eq(salaryPayment.journalEntryId, entryId));
};

/**
 * Employee salary records (10B). Each month generates one obligation per
 * active employee (Dr salary expense / Cr salaries payable). Payments settle
 * the obligation (Dr salaries payable / Cr company account), partly or in full,
 * so a paid salary is never a second expense.
 */
@Controller()
export class SalariesController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly documents: DocumentsService,
  ) {}

  /** Salary in force for each employee in a month (latest effective month on or before it). */
  private async salariesFor(tx: Tx, companyId: string, month: string, employeeIds?: string[]) {
    const where: (SQL | undefined)[] = [eq(employeeSalary.companyId, companyId), lte(employeeSalary.effectiveMonth, month)];
    if (employeeIds) where.push(inArray(employeeSalary.employeeId, employeeIds.length ? employeeIds : ['00000000-0000-0000-0000-000000000000']));
    const rows = await tx.select().from(employeeSalary).where(and(...where)).orderBy(asc(employeeSalary.effectiveMonth));
    const map = new Map<string, string>();
    for (const r of rows) map.set(r.employeeId, r.amount);
    return map;
  }

  /** Unpaid salary per employee across all months. */
  private async dueByEmployee(tx: Tx, companyId: string) {
    const obligations = await tx
      .select({ id: salaryObligation.id, employeeId: salaryObligation.employeeId, amount: salaryObligation.amount })
      .from(salaryObligation)
      .where(and(eq(salaryObligation.companyId, companyId), eq(salaryObligation.status, 'posted')));
    const payments = await tx
      .select({ employeeId: salaryPayment.employeeId, amount: salaryPayment.amount })
      .from(salaryPayment)
      .where(and(eq(salaryPayment.companyId, companyId), eq(salaryPayment.status, 'posted')));
    const due = new Map<string, Decimal>();
    for (const o of obligations) due.set(o.employeeId, (due.get(o.employeeId) ?? new Decimal(0)).plus(o.amount));
    for (const p of payments) due.set(p.employeeId, (due.get(p.employeeId) ?? new Decimal(0)).minus(p.amount));
    return due;
  }

  private async employeeView(tx: Tx, t: TenantContext, id: string): Promise<Employee> {
    const [e] = await tx.select().from(employee).where(and(eq(employee.id, id), eq(employee.companyId, t.companyId)));
    if (!e) throw notFound('Employee');
    const history = await tx
      .select({ effectiveMonth: employeeSalary.effectiveMonth, amount: employeeSalary.amount })
      .from(employeeSalary)
      .where(eq(employeeSalary.employeeId, id))
      .orderBy(desc(employeeSalary.effectiveMonth));
    const current = history.find((h) => h.effectiveMonth <= thisMonth()) ?? null;
    const due = (await this.dueByEmployee(tx, t.companyId)).get(id) ?? new Decimal(0);
    return {
      id: e.id,
      code: e.code,
      name: e.name,
      designation: e.designation,
      phone: e.phone,
      joiningDate: e.joiningDate,
      status: e.status,
      monthlySalary: current?.amount ?? null,
      salaryHistory: history,
      due: due.toFixed(2),
    };
  }

  // ------------------------------------------------------------- employees

  @Tenant('expenses', SALARY_READ)
  @Get('employees')
  employees(@TenantCtx() t: TenantContext, @Query() query: unknown): Promise<Employee[]> {
    const q = parse(EmployeeQuery, query);
    return this.db.run(t, async (tx) => {
      const where: (SQL | undefined)[] = [eq(employee.companyId, t.companyId)];
      if (q.status !== 'all') where.push(eq(employee.status, q.status));
      if (q.q) where.push(or(ilike(employee.name, `%${q.q}%`), ilike(employee.code, `%${q.q}%`), ilike(employee.designation, `%${q.q}%`)));
      const rows = await tx.select().from(employee).where(and(...where)).orderBy(asc(employee.code));
      const salaries = await this.salariesFor(tx, t.companyId, thisMonth(), rows.map((r) => r.id));
      const due = await this.dueByEmployee(tx, t.companyId);
      return rows.map((e) => ({
        id: e.id,
        code: e.code,
        name: e.name,
        designation: e.designation,
        phone: e.phone,
        joiningDate: e.joiningDate,
        status: e.status,
        monthlySalary: salaries.get(e.id) ?? null,
        salaryHistory: [],
        due: (due.get(e.id) ?? new Decimal(0)).toFixed(2),
      }));
    });
  }

  @Tenant('expenses', SALARY_READ)
  @Get('employees/:id')
  getEmployee(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.employeeView(tx, t, id));
  }

  @Tenant('expenses', 'salary.manage')
  @Post('employees')
  createEmployee(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(EmployeeInput, body);
    return this.db.run(t, async (tx) => {
      const code = await nextDocumentNumber(tx, t.companyId, 'employee');
      const [row] = await tx
        .insert(employee)
        .values({
          companyId: t.companyId,
          code,
          name: input.name,
          designation: input.designation ?? null,
          phone: input.phone ?? null,
          joiningDate: input.joiningDate ?? null,
        })
        .returning({ id: employee.id });
      const effectiveMonth = input.effectiveMonth ?? (input.joiningDate ? `${input.joiningDate.slice(0, 7)}-01` : thisMonth());
      await tx.insert(employeeSalary).values({ companyId: t.companyId, employeeId: row!.id, effectiveMonth, amount: money(input.monthlySalary).toFixed(2), createdBy: t.userId });
      await audit(tx, t, 'employee.create', 'employee', row!.id, null, { code, designation: input.designation ?? null, effectiveMonth });
      return this.employeeView(tx, t, row!.id);
    });
  }

  @Tenant('expenses', 'salary.manage')
  @Patch('employees/:id')
  updateEmployee(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateEmployeeInput, body);
    return this.db.run(t, async (tx) => {
      const [row] = await tx
        .update(employee)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(employee.id, id), eq(employee.companyId, t.companyId)))
        .returning({ id: employee.id });
      if (!row) throw notFound('Employee');
      await audit(tx, t, 'employee.update', 'employee', id, null, input);
      return this.employeeView(tx, t, id);
    });
  }

  /** Salary change from an effective month. Months already generated keep their recorded amount. */
  @Tenant('expenses', 'salary.manage')
  @Post('employees/:id/salary')
  changeSalary(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(SalaryChangeInput, body);
    return this.db.run(t, async (tx) => {
      const [e] = await tx.select({ id: employee.id }).from(employee).where(and(eq(employee.id, id), eq(employee.companyId, t.companyId)));
      if (!e) throw notFound('Employee');
      try {
        await tx.insert(employeeSalary).values({ companyId: t.companyId, employeeId: id, effectiveMonth: input.effectiveMonth, amount: money(input.amount).toFixed(2), createdBy: t.userId });
      } catch (err) {
        if (pgCode(err).code === '23505') throw conflict('A salary is already set from this month');
        throw err;
      }
      await audit(tx, t, 'employee.salary_change', 'employee', id, null, input);
      return this.employeeView(tx, t, id);
    });
  }

  // ------------------------------------------------------- monthly records

  async salaryMonth(tx: Tx, t: TenantContext, month: string): Promise<SalaryMonth> {
    const obligations = await tx
      .select({ o: salaryObligation, e: { id: employee.id, code: employee.code, name: employee.name, designation: employee.designation } })
      .from(salaryObligation)
      .innerJoin(employee, eq(employee.id, salaryObligation.employeeId))
      .where(and(eq(salaryObligation.companyId, t.companyId), eq(salaryObligation.month, month)))
      .orderBy(asc(employee.code), asc(salaryObligation.createdAt));
    const payments = obligations.length
      ? await tx
          .select()
          .from(salaryPayment)
          .where(inArray(salaryPayment.obligationId, obligations.map((o) => o.o.id)))
          .orderBy(asc(salaryPayment.date), asc(salaryPayment.createdAt))
      : [];
    const records: SalaryRecord[] = obligations.map(({ o, e }) => {
      const mine = payments.filter((p) => p.obligationId === o.id);
      const paid = sumMoney(mine.filter((p) => p.status === 'posted').map((p) => p.amount));
      const due = o.status === 'posted' ? money(o.amount).minus(paid) : new Decimal(0);
      return {
        id: o.id,
        employee: e,
        month: o.month,
        amount: o.amount,
        paid: paid.toFixed(2),
        due: due.toFixed(2),
        salaryStatus: due.lte(0) ? 'paid' : paid.gt(0) ? 'partial' : 'unpaid',
        status: o.status,
        journalEntryId: o.journalEntryId,
        payments: mine.map((p) => ({ id: p.id, number: p.number, date: p.date, amount: p.amount, method: p.method, status: p.status })),
      };
    });
    const posted = records.filter((r) => r.status === 'posted');
    const covered = new Set(posted.map((r) => r.employee.id));
    const active = await tx
      .select({ id: employee.id, code: employee.code, name: employee.name, joiningDate: employee.joiningDate })
      .from(employee)
      .where(and(eq(employee.companyId, t.companyId), eq(employee.status, 'active')))
      .orderBy(asc(employee.code));
    const pending = active.filter((e) => !covered.has(e.id) && (!e.joiningDate || e.joiningDate <= monthEnd(month)));
    const salaries = await this.salariesFor(tx, t.companyId, month, pending.map((e) => e.id));
    return {
      month,
      records,
      totals: {
        amount: sumMoney(posted.map((r) => r.amount)).toFixed(2),
        paid: sumMoney(posted.map((r) => r.paid)).toFixed(2),
        due: sumMoney(posted.map((r) => r.due)).toFixed(2),
      },
      pendingEmployees: pending.map((e) => ({ id: e.id, code: e.code, name: e.name, monthlySalary: salaries.get(e.id) ?? null })),
    };
  }

  @Tenant('expenses', SALARY_READ)
  @Get('salaries')
  month(@TenantCtx() t: TenantContext, @Query('month') month: string | undefined) {
    const m = month ? parse(Month, month) : thisMonth();
    return this.db.run(t, (tx) => this.salaryMonth(tx, t, m));
  }

  /**
   * Generates the month's salary records for active employees who do not have
   * one yet. Safe to repeat: an employee never gets two records for a month.
   */
  @Tenant('expenses', 'salary.manage')
  @Post('salaries/generate')
  async generate(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined) {
    const input = parse(GenerateSalariesInput, body);
    const idem = requireKey(key);
    return this.db.run(t, async (tx) => {
      await lockParty(tx, 'salary_month', `${t.companyId}:${input.month}`);
      const before = await this.salaryMonth(tx, t, input.month);
      const date = input.date ?? monthEnd(input.month);
      let created = 0;
      for (const e of before.pendingEmployees) {
        if (!e.monthlySalary) continue;
        const entryKey = `${idem}:${e.id}`;
        const [done] = await tx.select({ id: journalEntry.id }).from(journalEntry).where(and(eq(journalEntry.companyId, t.companyId), eq(journalEntry.idempotencyKey, entryKey)));
        if (done) continue;
        const amount = money(e.monthlySalary).toFixed(2);
        const entryId = await this.posting.post(tx, t, {
          sourceType: 'salary_obligation',
          date,
          memo: `Salary ${monthLabel(input.month)} · ${e.name} (${e.code})`,
          idempotencyKey: entryKey,
          lines: [
            { account: 'salary_expense', debit: amount, employeeId: e.id },
            { account: 'salaries_payable', credit: amount, employeeId: e.id },
          ],
        });
        await tx.insert(salaryObligation).values({
          companyId: t.companyId,
          employeeId: e.id,
          month: input.month,
          amount,
          journalEntryId: entryId,
          idempotencyKey: entryKey,
          enteredBy: t.userId,
        });
        created++;
      }
      if (created) await audit(tx, t, 'salary.generate', 'salary_month', null, null, { month: input.month, created });
      return { created, ...(await this.salaryMonth(tx, t, input.month)) };
    });
  }

  @Tenant('expenses', 'entry.reverse')
  @Post('salaries/:id/reverse')
  async reverseObligation(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    let month = '';
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'salary_obligation', async (tx) => {
      const [o] = await tx.select().from(salaryObligation).where(and(eq(salaryObligation.id, id), eq(salaryObligation.companyId, t.companyId)));
      if (!o) throw notFound('Salary record');
      month = o.month;
      return o;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      if (!month) {
        const [o] = await tx.select({ month: salaryObligation.month }).from(salaryObligation).where(and(eq(salaryObligation.id, id), eq(salaryObligation.companyId, t.companyId)));
        if (!o) throw notFound('Salary record');
        month = o.month;
      }
      return this.salaryMonth(tx, t, month);
    });
  }

  // -------------------------------------------------------------- payments

  async payment(tx: Tx, t: TenantContext, id: string): Promise<SalaryPayment> {
    const [r] = await tx
      .select({
        p: salaryPayment,
        month: salaryObligation.month,
        e: { id: employee.id, code: employee.code, name: employee.name, designation: employee.designation },
        account: { id: moneyAccount.id, name: moneyAccount.name },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(salaryPayment)
      .innerJoin(salaryObligation, eq(salaryObligation.id, salaryPayment.obligationId))
      .innerJoin(employee, eq(employee.id, salaryPayment.employeeId))
      .innerJoin(moneyAccount, eq(moneyAccount.id, salaryPayment.moneyAccountId))
      .leftJoin(appUser, eq(appUser.id, salaryPayment.enteredBy))
      .where(and(eq(salaryPayment.id, id), eq(salaryPayment.companyId, t.companyId)));
    if (!r) throw notFound('Salary payment');
    const p = r.p;
    return {
      id: p.id,
      number: p.number,
      employee: r.e,
      obligationId: p.obligationId,
      month: r.month,
      date: p.date,
      amount: p.amount,
      method: p.method,
      reference: p.reference,
      moneyAccount: r.account,
      status: p.status,
      journalEntryId: p.journalEntryId,
      reversalEntryId: p.reversalEntryId,
      enteredBy: r.user?.id ? r.user : { id: p.enteredBy, name: 'Former user' },
      createdAt: p.createdAt.toISOString(),
    };
  }

  @Tenant('expenses', SALARY_READ)
  @Get('salary-payments')
  payments(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(PaymentQuery, query);
    return this.db.run(t, async (tx) => {
      const where: (SQL | undefined)[] = [eq(salaryPayment.companyId, t.companyId)];
      if (q.employeeId) where.push(eq(salaryPayment.employeeId, q.employeeId));
      if (q.month) where.push(eq(salaryObligation.month, q.month));
      if (q.q) where.push(or(ilike(salaryPayment.number, `%${q.q}%`), ilike(employee.name, `%${q.q}%`)));
      const [total] = await tx
        .select({ n: count() })
        .from(salaryPayment)
        .innerJoin(salaryObligation, eq(salaryObligation.id, salaryPayment.obligationId))
        .innerJoin(employee, eq(employee.id, salaryPayment.employeeId))
        .where(and(...where));
      const items = await tx
        .select({
          id: salaryPayment.id,
          number: salaryPayment.number,
          date: salaryPayment.date,
          amount: salaryPayment.amount,
          method: salaryPayment.method,
          status: salaryPayment.status,
          month: salaryObligation.month,
          employee: { id: employee.id, code: employee.code, name: employee.name },
        })
        .from(salaryPayment)
        .innerJoin(salaryObligation, eq(salaryObligation.id, salaryPayment.obligationId))
        .innerJoin(employee, eq(employee.id, salaryPayment.employeeId))
        .where(and(...where))
        .orderBy(desc(salaryPayment.date), desc(salaryPayment.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('expenses', SALARY_READ)
  @Get('salary-payments/:id')
  getPayment(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.payment(tx, t, id));
  }

  /** Pays salary against one month's record, in part or in full. It can never exceed what is due. */
  @Tenant('expenses', 'salary.manage')
  @Post('salary-payments')
  async pay(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(SalaryPaymentInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [o] = await tx
        .select({ o: salaryObligation, name: employee.name, code: employee.code })
        .from(salaryObligation)
        .innerJoin(employee, eq(employee.id, salaryObligation.employeeId))
        .where(and(eq(salaryObligation.id, input.obligationId), eq(salaryObligation.companyId, t.companyId)));
      if (!o) throw notFound('Salary record');
      if (o.o.status !== 'posted') throw conflict('This salary record has been reversed');
      await lockParty(tx, 'salary_obligation', o.o.id);
      const paid = await tx
        .select({ amount: salaryPayment.amount })
        .from(salaryPayment)
        .where(and(eq(salaryPayment.obligationId, o.o.id), eq(salaryPayment.status, 'posted')));
      const due = money(o.o.amount).minus(sumMoney(paid.map((p) => p.amount)));
      const amount = money(input.amount);
      if (amount.gt(due)) {
        throw new AppError(400, 'validation_failed', `Only ${due.toFixed(2)} is due on this salary`, { amount: [`At most ${due.toFixed(2)}`] });
      }
      const acc = await resolveMoneyAccount(tx, t, input.moneyAccountId);
      const number = await nextDocumentNumber(tx, t.companyId, 'salary_payment');
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'salary_payment',
        date: input.date,
        memo: `Salary payment ${number} · ${o.name} (${o.code}) · ${monthLabel(o.o.month)}`,
        idempotencyKey: idem,
        lines: [
          { account: 'salaries_payable', debit: amount.toFixed(2), employeeId: o.o.employeeId },
          { account: { id: acc.ledgerAccountId }, credit: amount.toFixed(2), employeeId: o.o.employeeId },
        ],
      });
      const [row] = await tx
        .insert(salaryPayment)
        .values({
          companyId: t.companyId,
          number,
          employeeId: o.o.employeeId,
          obligationId: o.o.id,
          date: input.date,
          amount: amount.toFixed(2),
          method: input.method,
          reference: input.reference ?? null,
          moneyAccountId: acc.id,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: salaryPayment.id });
      await audit(tx, t, 'salary_payment.create', 'salary_payment', row!.id, null, { number, amount: amount.toFixed(2), month: o.o.month });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: salaryPayment.id }).from(salaryPayment).where(eq(salaryPayment.journalEntryId, entryId));
      if (!r) throw notFound('Salary payment');
      return this.payment(tx, t, r.id);
    });
  }

  @Tenant('expenses', 'entry.reverse')
  @Post('salary-payments/:id/reverse')
  async reversePayment(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'salary_payment', (tx) => this.payment(tx, t, id));
    res.status(replay ? 200 : 201);
    return this.getPayment(t, id);
  }

  @Tenant('expenses', SALARY_READ)
  @Get('salary-payments/:id/document')
  async document(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const { p, brand } = await this.db.run(t, async (tx) => ({ p: await this.payment(tx, t, id), brand: await this.documents.brand(tx, t.companyId) }));
    await this.documents.send(res, format, p.number, this.documents.salaryPayment(brand, p));
  }
}
