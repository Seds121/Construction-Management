import { Injectable } from '@nestjs/common';
import type { CompanyDashboard, Report, ReportQuery } from '@seds/contracts';
import {
  customer,
  employee,
  expense,
  expenseCategory,
  journalEntry,
  journalLine,
  ledgerAccount,
  moneyAccount,
  project,
  salaryObligation,
  salaryPayment,
  supplier,
  team,
  type Tx,
} from '@seds/db';
import { Decimal, money, sumMoney } from '@seds/domain';
import { and, asc, eq, gte, inArray, lt, lte, or, type SQL, sql } from 'drizzle-orm';
import type { TenantContext } from '../common/access';
import { notFound } from '../common/errors';
import { inScope, projectScope } from '../common/scope';
import { dimensionTotals, groupBalances, supplierBalance, teamBalance } from '../finance/party-balances';
import { monthEnd, monthLabel, thisMonth } from '../common/months';
import { loadContractView } from '../sales/views';
import { projectLedger } from '../sales/projects.service';
import type { StorageService } from '../storage/storage.service';

const NONE = '00000000-0000-0000-0000-000000000000';

export const SOURCE_LABELS: Record<string, string> = {
  opening_balance: 'Opening balance',
  client_receipt: 'Client receipt',
  work_measurement: 'Team work recorded',
  team_payment: 'Team payment',
  purchase: 'Material purchase',
  supplier_payment: 'Supplier payment',
  supplier_advance_applied: 'Supplier advance applied',
  purchase_return: 'Purchase return',
  material_transfer: 'Material transfer',
  expense: 'Company expense',
  salary_obligation: 'Salary record',
  salary_payment: 'Salary payment',
  owner_transaction: 'Owner funding / withdrawal',
  balance_reclass: 'Balance adjustment',
};

const fmt = (d: Decimal) => d.toFixed(2);
const dateText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function periodText(from?: string | null, to?: string | null) {
  if (!from && !to) return 'All dates';
  return `${from ? dateText(from) : 'Start'} to ${to ? dateText(to) : 'today'}`;
}

/** Ledger ids of the company's money accounts (the "company account"). */
async function moneyLedgerIds(tx: Tx, companyId: string, accountId?: string) {
  const where: SQL[] = [eq(moneyAccount.companyId, companyId)];
  if (accountId) where.push(eq(moneyAccount.id, accountId));
  const rows = await tx.select({ id: moneyAccount.ledgerAccountId, name: moneyAccount.name }).from(moneyAccount).where(and(...where));
  if (accountId && !rows.length) throw notFound('Account');
  return rows;
}

/** Net debit (debit − credit) on a set of ledger accounts, grouped by month and source form. */
async function movements(tx: Tx, companyId: string, where: SQL[]) {
  return tx
    .select({
      month: sql<string>`to_char(date_trunc('month', ${journalEntry.date}), 'YYYY-MM-01')`,
      sourceType: journalEntry.sourceType,
      systemKey: ledgerAccount.systemKey,
      debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
      credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
    })
    .from(journalLine)
    .innerJoin(journalEntry, eq(journalEntry.id, journalLine.entryId))
    .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
    .where(and(eq(journalLine.companyId, companyId), ...where))
    .groupBy(sql`1`, journalEntry.sourceType, ledgerAccount.systemKey);
}

const net = (rows: { debit: string; credit: string }[]) => sumMoney(rows.map((r) => new Decimal(r.debit).minus(r.credit)));

/** Money in and out of the company account by purpose (11A). Opening balance entries are not income. */
const OUT_GROUPS = {
  supplier: ['purchase', 'supplier_payment'],
  team: ['team_payment'],
  expense: ['expense'],
  salary: ['salary_payment'],
} as const;

@Injectable()
export class ReportsService {
  /** The company account ledger: every money movement with a running balance. */
  async cashLedger(tx: Tx, t: TenantContext, q: ReportQuery): Promise<Report> {
    const accounts = await moneyLedgerIds(tx, t.companyId, q.accountId);
    const ids = accounts.length ? accounts.map((a) => a.id) : [NONE];
    const before: SQL[] = [inArray(journalLine.ledgerAccountId, ids)];
    const openingWhere = q.from ? or(lt(journalEntry.date, q.from), eq(journalEntry.sourceType, 'opening_balance'))! : eq(journalEntry.sourceType, 'opening_balance');
    const [open] = await tx
      .select({ v: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text` })
      .from(journalLine)
      .innerJoin(journalEntry, eq(journalEntry.id, journalLine.entryId))
      .where(and(eq(journalLine.companyId, t.companyId), ...before, openingWhere, q.to ? lte(journalEntry.date, q.to) : undefined));
    const where: (SQL | undefined)[] = [eq(journalLine.companyId, t.companyId), inArray(journalLine.ledgerAccountId, ids), sql`${journalEntry.sourceType} <> 'opening_balance'`];
    if (q.from) where.push(gte(journalEntry.date, q.from));
    if (q.to) where.push(lte(journalEntry.date, q.to));
    const lines = await tx
      .select({
        date: journalEntry.date,
        number: journalEntry.number,
        sourceType: journalEntry.sourceType,
        memo: journalEntry.memo,
        debit: journalLine.debit,
        credit: journalLine.credit,
        project: project.name,
      })
      .from(journalLine)
      .innerJoin(journalEntry, eq(journalEntry.id, journalLine.entryId))
      .leftJoin(project, eq(project.id, journalLine.projectId))
      .where(and(...where))
      .orderBy(asc(journalEntry.date), asc(journalEntry.postedAt), asc(journalLine.id));
    let balance = money(open?.v ?? 0);
    const opening = balance;
    let moneyIn = new Decimal(0);
    let moneyOut = new Decimal(0);
    const byType = new Map<string, Decimal>();
    const rows = lines.map((l) => {
      const d = new Decimal(l.debit).minus(l.credit);
      balance = balance.plus(d);
      if (d.gt(0)) moneyIn = moneyIn.plus(d);
      else moneyOut = moneyOut.minus(d);
      byType.set(l.sourceType, (byType.get(l.sourceType) ?? new Decimal(0)).plus(d));
      return {
        date: l.date,
        number: l.number,
        type: SOURCE_LABELS[l.sourceType] ?? l.sourceType,
        description: l.memo,
        project: l.project,
        in: d.gt(0) ? fmt(d) : null,
        out: d.lt(0) ? fmt(d.negated()) : null,
        balance: fmt(balance),
      };
    });
    return {
      key: 'cash-ledger',
      title: q.accountId ? `Account ledger · ${accounts[0]!.name}` : 'Company account ledger',
      subtitle: periodText(q.from, q.to),
      columns: [
        { key: 'date', label: 'Date', kind: 'date' },
        { key: 'number', label: 'Entry', kind: 'text' },
        { key: 'type', label: 'Type', kind: 'text' },
        { key: 'description', label: 'Description', kind: 'text' },
        { key: 'project', label: 'Project', kind: 'text' },
        { key: 'in', label: 'Money in', kind: 'money' },
        { key: 'out', label: 'Money out', kind: 'money' },
        { key: 'balance', label: 'Balance', kind: 'money' },
      ],
      rows,
      totals: { date: null, number: null, type: 'Total', description: null, project: null, in: fmt(moneyIn), out: fmt(moneyOut), balance: fmt(balance) },
      summary: [
        { label: 'Opening balance', value: fmt(opening), kind: 'money' },
        ...[...byType].map(([k, v]) => ({ label: SOURCE_LABELS[k] ?? k, value: fmt(v), kind: 'money' as const })),
        { label: 'Closing balance', value: fmt(balance), kind: 'money' },
      ],
      notes: ['Balance = opening balance + all money received − all money paid. Owner funding is not sales income; a customer advance is cash received, not earned revenue.'],
    };
  }

  /** Monthly income and expenditure: money in and out by purpose, with costs incurred alongside. */
  async incomeExpenditure(tx: Tx, t: TenantContext, q: ReportQuery): Promise<Report> {
    const from = q.from ?? `${new Date().getUTCFullYear()}-01-01`;
    const to = q.to ?? new Date().toISOString().slice(0, 10);
    const accounts = await moneyLedgerIds(tx, t.companyId);
    const ids = accounts.length ? accounts.map((a) => a.id) : [NONE];
    const period = [gte(journalEntry.date, from), lte(journalEntry.date, to)];
    const cash = await movements(tx, t.companyId, [inArray(journalLine.ledgerAccountId, ids), ...period]);
    const costs = await movements(tx, t.companyId, [
      inArray(ledgerAccount.systemKey, ['project_material_cost', 'project_team_cost', 'project_other_cost', 'overhead_expense', 'salary_expense']),
      ...period,
    ]);
    const months: string[] = [];
    for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 10));
    const cols = ['receipts', 'owner', 'supplier', 'team', 'expense', 'salary', 'totalOut', 'net', 'direct', 'overhead'] as const;
    const totals = Object.fromEntries(cols.map((c) => [c, new Decimal(0)])) as Record<(typeof cols)[number], Decimal>;
    const rows = months.map((m) => {
      const c = cash.filter((r) => r.month === m);
      const k = costs.filter((r) => r.month === m);
      const of = (types: readonly string[]) => net(c.filter((r) => types.includes(r.sourceType)));
      const v = {
        receipts: of(['client_receipt']),
        owner: of(['owner_transaction']),
        supplier: of(OUT_GROUPS.supplier).negated(),
        team: of(OUT_GROUPS.team).negated(),
        expense: of(OUT_GROUPS.expense).negated(),
        salary: of(OUT_GROUPS.salary).negated(),
        totalOut: new Decimal(0),
        net: net(c.filter((r) => r.sourceType !== 'opening_balance')),
        direct: net(k.filter((r) => ['project_material_cost', 'project_team_cost', 'project_other_cost'].includes(r.systemKey ?? ''))),
        overhead: net(k.filter((r) => ['overhead_expense', 'salary_expense'].includes(r.systemKey ?? ''))),
      };
      v.totalOut = v.supplier.plus(v.team).plus(v.expense).plus(v.salary);
      for (const col of cols) totals[col] = totals[col].plus(v[col]);
      return { month: monthLabel(m), ...Object.fromEntries(cols.map((col) => [col, fmt(v[col])])) };
    });
    return {
      key: 'income-expenditure',
      title: 'Monthly income and expenditure',
      subtitle: periodText(from, to),
      columns: [
        { key: 'month', label: 'Month', kind: 'text' },
        { key: 'receipts', label: 'Client receipts', kind: 'money' },
        { key: 'owner', label: 'Owner funding (net)', kind: 'money' },
        { key: 'supplier', label: 'Supplier payments', kind: 'money' },
        { key: 'team', label: 'Team payments', kind: 'money' },
        { key: 'expense', label: 'Expenses paid', kind: 'money' },
        { key: 'salary', label: 'Salaries paid', kind: 'money' },
        { key: 'totalOut', label: 'Total paid out', kind: 'money' },
        { key: 'net', label: 'Net cash flow', kind: 'money' },
        { key: 'direct', label: 'Project costs incurred', kind: 'money' },
        { key: 'overhead', label: 'Overhead incurred', kind: 'money' },
      ],
      rows,
      totals: { month: 'Total', ...Object.fromEntries(cols.map((c) => [c, fmt(totals[c])])) },
      summary: [
        { label: 'Money in', value: fmt(totals.receipts.plus(Decimal.max(totals.owner, 0))), kind: 'money' },
        { label: 'Money out', value: fmt(totals.totalOut.plus(Decimal.max(totals.owner.negated(), 0))), kind: 'money' },
        { label: 'Net cash flow', value: fmt(totals.net), kind: 'money' },
        { label: 'Overhead incurred', value: fmt(totals.overhead), kind: 'money' },
      ],
      notes: [
        'Cash columns show money that moved through the company account. Incurred columns show costs recorded, paid or not.',
        'Client receipts are customer deposits, not earned revenue. A company profit figure needs an agreed revenue recognition rule.',
      ],
    };
  }

  /** Company overheads by category (10A/10B): incurred, paid and unpaid. Project expenses are excluded. */
  async overheads(tx: Tx, t: TenantContext, q: ReportQuery): Promise<Report> {
    const from = q.from ?? (q.month ?? thisMonth());
    const to = q.to ?? (q.month ? monthEnd(q.month) : new Date().toISOString().slice(0, 10));
    const exp = await tx
      .select({ category: expenseCategory.name, amount: sql<string>`sum(${expense.amount})::text` })
      .from(expense)
      .innerJoin(expenseCategory, eq(expenseCategory.id, expense.categoryId))
      .where(and(eq(expense.companyId, t.companyId), eq(expense.status, 'posted'), eq(expense.allocation, 'company'), gte(expense.date, from), lte(expense.date, to)))
      .groupBy(expenseCategory.name)
      .orderBy(asc(expenseCategory.name));
    const obligations = await tx
      .select({ id: salaryObligation.id, amount: salaryObligation.amount })
      .from(salaryObligation)
      .where(and(eq(salaryObligation.companyId, t.companyId), eq(salaryObligation.status, 'posted'), gte(salaryObligation.month, `${from.slice(0, 7)}-01`), lte(salaryObligation.month, to)));
    const paid = obligations.length
      ? await tx
          .select({ amount: salaryPayment.amount })
          .from(salaryPayment)
          .where(and(inArray(salaryPayment.obligationId, obligations.map((o) => o.id)), eq(salaryPayment.status, 'posted')))
      : [];
    const salaryIncurred = sumMoney(obligations.map((o) => o.amount));
    const salaryPaid = sumMoney(paid.map((p) => p.amount));
    const rows = [
      ...(obligations.length ? [{ category: 'Salary obligations', incurred: fmt(salaryIncurred), paid: fmt(salaryPaid), unpaid: fmt(salaryIncurred.minus(salaryPaid)) }] : []),
      ...exp.map((e) => ({ category: e.category, incurred: fmt(money(e.amount)), paid: fmt(money(e.amount)), unpaid: '0.00' })),
    ];
    const incurred = salaryIncurred.plus(sumMoney(exp.map((e) => e.amount)));
    const cashOut = salaryPaid.plus(sumMoney(exp.map((e) => e.amount)));
    return {
      key: 'overheads',
      title: 'Company overheads',
      subtitle: periodText(from, to),
      columns: [
        { key: 'category', label: 'Category', kind: 'text' },
        { key: 'incurred', label: 'Incurred', kind: 'money' },
        { key: 'paid', label: 'Paid', kind: 'money' },
        { key: 'unpaid', label: 'Unpaid', kind: 'money' },
      ],
      rows,
      totals: { category: 'Total', incurred: fmt(incurred), paid: fmt(cashOut), unpaid: fmt(incurred.minus(cashOut)) },
      summary: [
        { label: 'Total incurred', value: fmt(incurred), kind: 'money' },
        { label: 'Cash outflow', value: fmt(cashOut), kind: 'money' },
        { label: 'Salary unpaid', value: fmt(salaryIncurred.minus(salaryPaid)), kind: 'money' },
      ],
      notes: ['Salary paid against a monthly obligation is not a second expense. Expenses recorded against a project appear in that project’s costs instead.'],
    };
  }

  /** Salary records for a month (10B). */
  async salaries(tx: Tx, t: TenantContext, q: ReportQuery): Promise<Report> {
    const month = q.month ?? thisMonth();
    const obligations = await tx
      .select({ id: salaryObligation.id, amount: salaryObligation.amount, code: employee.code, name: employee.name, designation: employee.designation })
      .from(salaryObligation)
      .innerJoin(employee, eq(employee.id, salaryObligation.employeeId))
      .where(and(eq(salaryObligation.companyId, t.companyId), eq(salaryObligation.month, month), eq(salaryObligation.status, 'posted')))
      .orderBy(asc(employee.code));
    const payments = obligations.length
      ? await tx
          .select({ obligationId: salaryPayment.obligationId, amount: salaryPayment.amount })
          .from(salaryPayment)
          .where(and(inArray(salaryPayment.obligationId, obligations.map((o) => o.id)), eq(salaryPayment.status, 'posted')))
      : [];
    let total = new Decimal(0);
    let totalPaid = new Decimal(0);
    const rows = obligations.map((o) => {
      const paid = sumMoney(payments.filter((p) => p.obligationId === o.id).map((p) => p.amount));
      const due = money(o.amount).minus(paid);
      total = total.plus(o.amount);
      totalPaid = totalPaid.plus(paid);
      return { code: o.code, name: o.name, designation: o.designation, salary: o.amount, paid: fmt(paid), due: fmt(due), status: due.lte(0) ? 'Paid' : paid.gt(0) ? 'Partial' : 'Unpaid' };
    });
    return {
      key: 'salaries',
      title: `Salary records · ${monthLabel(month)}`,
      subtitle: monthLabel(month),
      columns: [
        { key: 'code', label: 'ID', kind: 'text' },
        { key: 'name', label: 'Employee', kind: 'text' },
        { key: 'designation', label: 'Designation', kind: 'text' },
        { key: 'salary', label: 'Salary', kind: 'money' },
        { key: 'paid', label: 'Paid', kind: 'money' },
        { key: 'due', label: 'Due', kind: 'money' },
        { key: 'status', label: 'Status', kind: 'text' },
      ],
      rows,
      totals: { code: null, name: 'Total', designation: null, salary: fmt(total), paid: fmt(totalPaid), due: fmt(total.minus(totalPaid)), status: null },
      summary: [
        { label: 'Salary obligations', value: fmt(total), kind: 'money' },
        { label: 'Paid', value: fmt(totalPaid), kind: 'money' },
        { label: 'Due', value: fmt(total.minus(totalPaid)), kind: 'money' },
      ],
      notes: [],
    };
  }

  /** Projects the caller may report on, optionally by status. */
  private async projectsInScope(tx: Tx, t: TenantContext, perms: Parameters<typeof projectScope>[1], status?: string) {
    const scope = projectScope(t, perms);
    const where: (SQL | undefined)[] = [eq(project.companyId, t.companyId)];
    if (scope !== null) where.push(inArray(project.id, scope.length ? scope : [NONE]));
    if (status) where.push(eq(project.status, status as 'active'));
    return tx
      .select({ id: project.id, code: project.code, name: project.name, status: project.status, customer: customer.name })
      .from(project)
      .innerJoin(customer, eq(customer.id, project.customerId))
      .where(and(...where))
      .orderBy(asc(project.code));
  }

  /** Project costs (11B): one row per project, or the cost lines of one project (project cost report). */
  async projectCosts(tx: Tx, t: TenantContext, storage: StorageService, q: ReportQuery): Promise<Report> {
    const perms = ['dashboard.project', 'ledger.read', 'dashboard.company'] as const;
    if (q.projectId) return this.projectCostDetail(tx, t, storage, q.projectId, [...perms]);
    const projects = await this.projectsInScope(tx, t, [...perms], q.status);
    const cols = ['contract', 'received', 'material', 'teamCost', 'other', 'total', 'supplierPayable', 'teamPayable', 'cash'] as const;
    const totals = Object.fromEntries(cols.map((c) => [c, new Decimal(0)])) as Record<(typeof cols)[number], Decimal>;
    const rows = [];
    for (const p of projects) {
      const l = await projectLedger(tx, t.companyId, p.id);
      const cv = await loadContractView(tx, storage, t.companyId, p.id);
      const v = {
        contract: money(cv?.revisedValue ?? 0),
        received: l.receipts,
        material: l.material,
        teamCost: l.team,
        other: l.other,
        total: l.material.plus(l.team).plus(l.other),
        supplierPayable: l.supplierPayable,
        teamPayable: l.teamPayable,
        cash: l.cash,
      };
      for (const c of cols) totals[c] = totals[c].plus(v[c]);
      rows.push({ code: p.code, name: p.name, status: p.status.replace('_', ' '), ...Object.fromEntries(cols.map((c) => [c, fmt(v[c])])) });
    }
    return {
      key: 'project-costs',
      title: 'Project costs',
      subtitle: q.status ? `${q.status.replace('_', ' ')} projects` : 'All projects',
      columns: [
        { key: 'code', label: 'ID', kind: 'text' },
        { key: 'name', label: 'Project', kind: 'text' },
        { key: 'status', label: 'Status', kind: 'text' },
        { key: 'contract', label: 'Contract value', kind: 'money' },
        { key: 'received', label: 'Received', kind: 'money' },
        { key: 'material', label: 'Material cost', kind: 'money' },
        { key: 'teamCost', label: 'Team cost', kind: 'money' },
        { key: 'other', label: 'Other cost', kind: 'money' },
        { key: 'total', label: 'Total cost', kind: 'money' },
        { key: 'supplierPayable', label: 'Supplier unpaid', kind: 'money' },
        { key: 'teamPayable', label: 'Team unpaid', kind: 'money' },
        { key: 'cash', label: 'Net cash flow', kind: 'money' },
      ],
      rows,
      totals: { code: null, name: 'Total', status: null, ...Object.fromEntries(cols.map((c) => [c, fmt(totals[c])])) },
      summary: [
        { label: 'Contract value', value: fmt(totals.contract), kind: 'money' },
        { label: 'Received', value: fmt(totals.received), kind: 'money' },
        { label: 'Costs incurred', value: fmt(totals.total), kind: 'money' },
        { label: 'Unpaid liabilities', value: fmt(totals.supplierPayable.plus(totals.teamPayable)), kind: 'money' },
      ],
      notes: [
        'Costs are purchases and work allocated to each site, not verified material consumed.',
        'For active projects, contract value less incurred cost is not profit: remaining costs are not forecast.',
      ],
    };
  }

  private async projectCostDetail(tx: Tx, t: TenantContext, storage: StorageService, projectId: string, perms: Parameters<typeof projectScope>[1]): Promise<Report> {
    const [p] = await tx
      .select({ id: project.id, code: project.code, name: project.name, status: project.status, customer: customer.name })
      .from(project)
      .innerJoin(customer, eq(customer.id, project.customerId))
      .where(and(eq(project.id, projectId), eq(project.companyId, t.companyId)));
    if (!p || !inScope(t, perms, projectId)) throw notFound('Project');
    const lines = await tx
      .select({
        date: journalEntry.date,
        number: journalEntry.number,
        sourceType: journalEntry.sourceType,
        memo: journalEntry.memo,
        systemKey: ledgerAccount.systemKey,
        debit: journalLine.debit,
        credit: journalLine.credit,
        team: team.name,
        supplier: supplier.name,
      })
      .from(journalLine)
      .innerJoin(journalEntry, eq(journalEntry.id, journalLine.entryId))
      .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
      .leftJoin(team, eq(team.id, journalLine.teamId))
      .leftJoin(supplier, eq(supplier.id, journalLine.supplierId))
      .where(
        and(
          eq(journalLine.companyId, t.companyId),
          eq(journalLine.projectId, projectId),
          inArray(ledgerAccount.systemKey, ['project_material_cost', 'project_team_cost', 'project_other_cost']),
        ),
      )
      .orderBy(asc(journalEntry.date), asc(journalEntry.postedAt));
    const kind: Record<string, string> = { project_material_cost: 'Material', project_team_cost: 'Team work', project_other_cost: 'Other' };
    let running = new Decimal(0);
    const rows = lines.map((l) => {
      const d = new Decimal(l.debit).minus(l.credit);
      running = running.plus(d);
      return {
        date: l.date,
        number: l.number,
        category: kind[l.systemKey ?? ''] ?? '',
        type: SOURCE_LABELS[l.sourceType] ?? l.sourceType,
        party: l.team ?? l.supplier ?? null,
        description: l.memo,
        amount: fmt(d),
        total: fmt(running),
      };
    });
    const l = await projectLedger(tx, t.companyId, projectId);
    const cv = await loadContractView(tx, storage, t.companyId, projectId);
    const contract = money(cv?.revisedValue ?? 0);
    const total = l.material.plus(l.team).plus(l.other);
    return {
      key: 'project-costs',
      title: `Project cost report · ${p.name}`,
      subtitle: `${p.code} · ${p.customer} · ${p.status.replace('_', ' ')}`,
      columns: [
        { key: 'date', label: 'Date', kind: 'date' },
        { key: 'number', label: 'Entry', kind: 'text' },
        { key: 'category', label: 'Cost', kind: 'text' },
        { key: 'type', label: 'Type', kind: 'text' },
        { key: 'party', label: 'Team / supplier', kind: 'text' },
        { key: 'description', label: 'Description', kind: 'text' },
        { key: 'amount', label: 'Amount', kind: 'money' },
        { key: 'total', label: 'Running total', kind: 'money' },
      ],
      rows,
      totals: { date: null, number: null, category: null, type: null, party: null, description: 'Total cost', amount: fmt(total), total: null },
      summary: [
        { label: 'Contract value', value: fmt(contract), kind: 'money' },
        { label: 'Received', value: fmt(l.receipts), kind: 'money' },
        { label: 'Material cost', value: fmt(l.material), kind: 'money' },
        { label: 'Team cost', value: fmt(l.team), kind: 'money' },
        { label: 'Other cost', value: fmt(l.other), kind: 'money' },
        { label: 'Total cost', value: fmt(total), kind: 'money' },
        { label: 'Supplier unpaid', value: fmt(l.supplierPayable), kind: 'money' },
        { label: 'Team unpaid', value: fmt(l.teamPayable), kind: 'money' },
        ...(p.status === 'completed'
          ? [
              { label: 'Contribution before overhead', value: fmt(contract.minus(total)), kind: 'money' as const },
              { label: 'Contribution margin', value: contract.gt(0) ? contract.minus(total).div(contract).times(100).toFixed(2) : '0.00', kind: 'percent' as const },
            ]
          : [{ label: 'Contract balance', value: fmt(contract.minus(total)), kind: 'money' as const }]),
      ],
      notes:
        p.status === 'completed'
          ? ['Contribution is before company overhead. Costs are purchases allocated to the site, not verified consumption.']
          : ['This project is not completed: contract balance less incurred cost is not profit, because remaining costs are not forecast.'],
    };
  }

  /** Completed-project contribution (11B): contract value less direct costs, before overhead. */
  async contribution(tx: Tx, t: TenantContext, storage: StorageService): Promise<Report> {
    const projects = await this.projectsInScope(tx, t, ['ledger.read', 'dashboard.company'], 'completed');
    let contract = new Decimal(0);
    let costs = new Decimal(0);
    const rows = [];
    for (const p of projects) {
      const l = await projectLedger(tx, t.companyId, p.id);
      const cv = await loadContractView(tx, storage, t.companyId, p.id);
      const value = money(cv?.revisedValue ?? 0);
      const cost = l.material.plus(l.team).plus(l.other);
      contract = contract.plus(value);
      costs = costs.plus(cost);
      rows.push({
        code: p.code,
        name: p.name,
        customer: p.customer,
        contract: fmt(value),
        material: fmt(l.material),
        team: fmt(l.team),
        other: fmt(l.other),
        costs: fmt(cost),
        contribution: fmt(value.minus(cost)),
        margin: value.gt(0) ? value.minus(cost).div(value).times(100).toFixed(2) : null,
      });
    }
    const margin = contract.gt(0) ? contract.minus(costs).div(contract).times(100).toFixed(2) : '0.00';
    return {
      key: 'contribution',
      title: 'Completed-project contribution',
      subtitle: `${projects.length} completed project${projects.length === 1 ? '' : 's'}`,
      columns: [
        { key: 'code', label: 'ID', kind: 'text' },
        { key: 'name', label: 'Project', kind: 'text' },
        { key: 'customer', label: 'Customer', kind: 'text' },
        { key: 'contract', label: 'Final contract value', kind: 'money' },
        { key: 'material', label: 'Material', kind: 'money' },
        { key: 'team', label: 'Team work', kind: 'money' },
        { key: 'other', label: 'Other direct', kind: 'money' },
        { key: 'costs', label: 'Total direct costs', kind: 'money' },
        { key: 'contribution', label: 'Contribution', kind: 'money' },
        { key: 'margin', label: 'Margin', kind: 'percent' },
      ],
      rows,
      totals: { code: null, name: 'Total', customer: null, contract: fmt(contract), material: null, team: null, other: null, costs: fmt(costs), contribution: fmt(contract.minus(costs)), margin },
      summary: [
        { label: 'Contract value', value: fmt(contract), kind: 'money' },
        { label: 'Direct costs', value: fmt(costs), kind: 'money' },
        { label: 'Contribution before overhead', value: fmt(contract.minus(costs)), kind: 'money' },
        { label: 'Contribution margin', value: margin, kind: 'percent' },
      ],
      notes: [
        'Only completed projects are shown. Contribution is before company overhead; overhead allocation and active-project profit are still to be agreed.',
      ],
    };
  }

  /** Customer balances per project contract. */
  async customerBalances(tx: Tx, t: TenantContext, storage: StorageService): Promise<Report> {
    const projects = await this.projectsInScope(tx, t, ['ledger.read', 'dashboard.company', 'party.read_balance']);
    const cols = ['contract', 'received', 'remaining', 'due'] as const;
    const totals = Object.fromEntries(cols.map((c) => [c, new Decimal(0)])) as Record<(typeof cols)[number], Decimal>;
    const rows = [];
    for (const p of projects) {
      const cv = await loadContractView(tx, storage, t.companyId, p.id);
      if (!cv) continue;
      const v = { contract: money(cv.revisedValue), received: money(cv.summary.received), remaining: money(cv.summary.remainingBalance), due: money(cv.summary.amountDue) };
      for (const c of cols) totals[c] = totals[c].plus(v[c]);
      rows.push({ customer: p.customer, code: p.code, name: p.name, status: p.status.replace('_', ' '), ...Object.fromEntries(cols.map((c) => [c, fmt(v[c])])) });
    }
    rows.sort((a, b) => a.customer.localeCompare(b.customer));
    return {
      key: 'customer-balances',
      title: 'Customer balances',
      subtitle: 'As of today',
      columns: [
        { key: 'customer', label: 'Customer', kind: 'text' },
        { key: 'code', label: 'ID', kind: 'text' },
        { key: 'name', label: 'Project', kind: 'text' },
        { key: 'status', label: 'Status', kind: 'text' },
        { key: 'contract', label: 'Contract value', kind: 'money' },
        { key: 'received', label: 'Received', kind: 'money' },
        { key: 'remaining', label: 'Remaining', kind: 'money' },
        { key: 'due', label: 'Amount due now', kind: 'money' },
      ],
      rows,
      totals: { customer: 'Total', code: null, name: null, status: null, ...Object.fromEntries(cols.map((c) => [c, fmt(totals[c])])) },
      summary: [
        { label: 'Received', value: fmt(totals.received), kind: 'money' },
        { label: 'Remaining', value: fmt(totals.remaining), kind: 'money' },
        { label: 'Outstanding invoices (due now)', value: fmt(totals.due), kind: 'money' },
      ],
      notes: [],
    };
  }

  async supplierPayables(tx: Tx, t: TenantContext): Promise<Report> {
    const scope = projectScope(t, ['ledger.read', 'dashboard.company', 'party.read_balance']);
    const dim = await dimensionTotals(tx, t.companyId, 'supplier', { projectIds: scope });
    const balances = groupBalances(dim, (r) => r.partyId, supplierBalance);
    const parties = balances.size ? await tx.select({ id: supplier.id, code: supplier.code, name: supplier.name }).from(supplier).where(inArray(supplier.id, [...balances.keys()])).orderBy(asc(supplier.name)) : [];
    const cols = ['purchases', 'returns', 'paid', 'outstanding', 'advance'] as const;
    const totals = Object.fromEntries(cols.map((c) => [c, new Decimal(0)])) as Record<(typeof cols)[number], Decimal>;
    const rows = parties.map((s) => {
      const b = balances.get(s.id)!;
      for (const c of cols) totals[c] = totals[c].plus(b[c]);
      return { code: s.code, name: s.name, ...Object.fromEntries(cols.map((c) => [c, b[c]])) };
    });
    return {
      key: 'supplier-payables',
      title: 'Supplier payables',
      subtitle: scope === null ? 'All suppliers, as of today' : 'Your assigned projects, as of today',
      columns: [
        { key: 'code', label: 'ID', kind: 'text' },
        { key: 'name', label: 'Supplier', kind: 'text' },
        { key: 'purchases', label: 'Purchases', kind: 'money' },
        { key: 'returns', label: 'Returns', kind: 'money' },
        { key: 'paid', label: 'Paid', kind: 'money' },
        { key: 'outstanding', label: 'Outstanding', kind: 'money' },
        { key: 'advance', label: 'Advance held', kind: 'money' },
      ],
      rows,
      totals: { code: null, name: 'Total', ...Object.fromEntries(cols.map((c) => [c, fmt(totals[c])])) },
      summary: [
        { label: 'Outstanding', value: fmt(totals.outstanding), kind: 'money' },
        { label: 'Advances held', value: fmt(totals.advance), kind: 'money' },
      ],
      notes: [],
    };
  }

  async teamBalances(tx: Tx, t: TenantContext): Promise<Report> {
    const scope = projectScope(t, ['ledger.read', 'dashboard.company', 'party.read_balance']);
    const dim = await dimensionTotals(tx, t.companyId, 'team', { projectIds: scope });
    const balances = groupBalances(dim, (r) => r.partyId, teamBalance);
    const parties = balances.size ? await tx.select({ id: team.id, code: team.code, name: team.name }).from(team).where(inArray(team.id, [...balances.keys()])).orderBy(asc(team.name)) : [];
    const cols = ['workValue', 'paid', 'payable', 'advance'] as const;
    const totals = Object.fromEntries(cols.map((c) => [c, new Decimal(0)])) as Record<(typeof cols)[number], Decimal>;
    const rows = parties.map((s) => {
      const b = balances.get(s.id)!;
      for (const c of cols) totals[c] = totals[c].plus(b[c]);
      return { code: s.code, name: s.name, ...Object.fromEntries(cols.map((c) => [c, b[c]])) };
    });
    return {
      key: 'team-balances',
      title: 'Team payables and advances',
      subtitle: scope === null ? 'All teams, as of today' : 'Your assigned projects, as of today',
      columns: [
        { key: 'code', label: 'ID', kind: 'text' },
        { key: 'name', label: 'Team', kind: 'text' },
        { key: 'workValue', label: 'Work value', kind: 'money' },
        { key: 'paid', label: 'Paid', kind: 'money' },
        { key: 'payable', label: 'Payable', kind: 'money' },
        { key: 'advance', label: 'Advance held', kind: 'money' },
      ],
      rows,
      totals: { code: null, name: 'Total', ...Object.fromEntries(cols.map((c) => [c, fmt(totals[c])])) },
      summary: [
        { label: 'Payable', value: fmt(totals.payable), kind: 'money' },
        { label: 'Advances held', value: fmt(totals.advance), kind: 'money' },
      ],
      notes: [],
    };
  }

  /** Company dashboard (12A). Period figures cover from–to (default: this month); balances are as of today. */
  async companyDashboard(tx: Tx, t: TenantContext, storage: StorageService, from: string, to: string): Promise<CompanyDashboard> {
    const active = await tx.select({ id: project.id }).from(project).where(and(eq(project.companyId, t.companyId), eq(project.status, 'active')));
    let contractValue = new Decimal(0);
    let outstanding = new Decimal(0);
    const all = await tx.select({ id: project.id, status: project.status }).from(project).where(eq(project.companyId, t.companyId));
    for (const p of all) {
      const cv = await loadContractView(tx, storage, t.companyId, p.id);
      if (!cv) continue;
      if (p.status === 'active') contractValue = contractValue.plus(cv.revisedValue);
      outstanding = outstanding.plus(cv.summary.amountDue);
    }
    const balances = await tx
      .select({ systemKey: ledgerAccount.systemKey, v: sql<string>`coalesce(sum(${journalLine.credit} - ${journalLine.debit}), 0)::text` })
      .from(journalLine)
      .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
      .where(and(eq(journalLine.companyId, t.companyId), inArray(ledgerAccount.systemKey, ['team_payable', 'supplier_payable', 'salaries_payable'])))
      .groupBy(ledgerAccount.systemKey);
    const bal = (k: string) => money(balances.find((b) => b.systemKey === k)?.v ?? 0);
    const ids = (await moneyLedgerIds(tx, t.companyId)).map((a) => a.id);
    const [cash] = await tx
      .select({ v: sql<string>`coalesce(sum(${journalLine.debit} - ${journalLine.credit}), 0)::text` })
      .from(journalLine)
      .where(and(eq(journalLine.companyId, t.companyId), inArray(journalLine.ledgerAccountId, ids.length ? ids : [NONE])));
    const period = [gte(journalEntry.date, from), lte(journalEntry.date, to)];
    const cashMoves = await movements(tx, t.companyId, [inArray(journalLine.ledgerAccountId, ids.length ? ids : [NONE]), sql`${journalEntry.sourceType} <> 'opening_balance'`, ...period]);
    const overheadMoves = await movements(tx, t.companyId, [inArray(ledgerAccount.systemKey, ['overhead_expense', 'salary_expense']), ...period]);
    const receipts = await movements(tx, t.companyId, [eq(ledgerAccount.systemKey, 'customer_deposits'), eq(journalEntry.sourceType, 'client_receipt'), ...period]);
    const months = [...new Set([...cashMoves, ...overheadMoves].map((m) => m.month))].sort();
    const inOf = (rows: typeof cashMoves) => sumMoney(rows.map((r) => Decimal.max(new Decimal(r.debit).minus(r.credit), 0)));
    const outOf = (rows: typeof cashMoves) => sumMoney(rows.map((r) => Decimal.max(new Decimal(r.credit).minus(r.debit), 0)));
    return {
      from,
      to,
      activeProjects: active.length,
      totalContractValue: fmt(contractValue),
      clientReceipts: fmt(net(receipts).negated()),
      outstandingClientInvoices: fmt(outstanding),
      teamLiabilities: fmt(bal('team_payable')),
      supplierLiabilities: fmt(bal('supplier_payable')),
      salariesDue: fmt(bal('salaries_payable')),
      overhead: fmt(net(overheadMoves)),
      cashBalance: fmt(money(cash?.v ?? 0)),
      moneyIn: fmt(inOf(cashMoves)),
      moneyOut: fmt(outOf(cashMoves)),
      monthly: months.map((m) => ({
        month: m,
        moneyIn: fmt(inOf(cashMoves.filter((r) => r.month === m))),
        moneyOut: fmt(outOf(cashMoves.filter((r) => r.month === m))),
        overhead: fmt(net(overheadMoves.filter((r) => r.month === m))),
      })),
    };
  }
}
