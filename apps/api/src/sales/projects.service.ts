import { Injectable } from '@nestjs/common';
import type { ContractView, PaymentStageInput, ProjectFinancials } from '@seds/contracts';
import { clientReceipt, journalEntry, journalLine, ledgerAccount, moneyAccount, paymentStage, project, projectBudgetLine, receiptAllocation, type Tx } from '@seds/db';
import { Decimal, money, stageAmountsFromPercent, sumMoney } from '@seds/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { conflict } from '../common/errors';

/** Ledger totals of one project, by system account. */
export async function projectLedger(tx: Tx, companyId: string, projectId: string) {
  const rows = await tx
    .select({
      systemKey: ledgerAccount.systemKey,
      isMoney: sql<boolean>`${ledgerAccount.id} in (select ma.ledger_account_id from money_account ma where ma.company_id = ${companyId})`,
      debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
      credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
      sourceType: journalEntry.sourceType,
    })
    .from(journalLine)
    .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
    .innerJoin(journalEntry, eq(journalEntry.id, journalLine.entryId))
    .where(and(eq(journalLine.companyId, companyId), eq(journalLine.projectId, projectId)))
    .groupBy(ledgerAccount.id, ledgerAccount.systemKey, journalEntry.sourceType);
  const net = (key: string, side: 'debit' | 'credit') =>
    sumMoney(rows.filter((r) => r.systemKey === key).map((r) => (side === 'debit' ? new Decimal(r.debit).minus(r.credit) : new Decimal(r.credit).minus(r.debit))));
  const cash = sumMoney(rows.filter((r) => r.isMoney).map((r) => new Decimal(r.debit).minus(r.credit)));
  // Money paid out, by the form that paid it. A supplier advance applied to this project counts as paid here.
  const paidOut = (types: string[]) => sumMoney(rows.filter((r) => r.isMoney && types.includes(r.sourceType)).map((r) => new Decimal(r.credit).minus(r.debit)));
  const advanceApplied = sumMoney(
    rows.filter((r) => r.sourceType === 'supplier_advance_applied' && r.systemKey === 'supplier_payable').map((r) => new Decimal(r.debit).minus(r.credit)),
  );
  return {
    receipts: net('customer_deposits', 'credit'),
    material: net('project_material_cost', 'debit'),
    team: net('project_team_cost', 'debit'),
    other: net('project_other_cost', 'debit'),
    supplierPayable: net('supplier_payable', 'credit'),
    teamPayable: net('team_payable', 'credit'),
    cash,
    materialPaid: paidOut(['purchase', 'supplier_payment']).plus(advanceApplied),
    teamPaid: paidOut(['team_payment']),
    otherPaid: paidOut(['expense']),
  };
}

@Injectable()
export class ProjectsService {
  async financials(tx: Tx, companyId: string, projectId: string, contract: ContractView | null): Promise<ProjectFinancials> {
    const l = await projectLedger(tx, companyId, projectId);
    const budget = await tx.select().from(projectBudgetLine).where(and(eq(projectBudgetLine.companyId, companyId), eq(projectBudgetLine.projectId, projectId)));
    const actual = { material: l.material, team: l.team, other: l.other };
    const contractValue = contract ? money(contract.revisedValue) : money(0);
    return {
      contractValue: contractValue.toFixed(2),
      clientReceipts: l.receipts.toFixed(2),
      remainingBalance: contractValue.minus(l.receipts).toFixed(2),
      amountDue: contract?.summary.amountDue ?? '0.00',
      materialCost: l.material.toFixed(2),
      teamCost: l.team.toFixed(2),
      otherCost: l.other.toFixed(2),
      totalCost: l.material.plus(l.team).plus(l.other).toFixed(2),
      supplierPayable: l.supplierPayable.toFixed(2),
      teamPayable: l.teamPayable.toFixed(2),
      netCashFlow: l.cash.toFixed(2),
      materialPaid: l.materialPaid.toFixed(2),
      teamPaid: l.teamPaid.toFixed(2),
      otherPaid: l.otherPaid.toFixed(2),
      totalPaidOut: l.materialPaid.plus(l.teamPaid).plus(l.otherPaid).toFixed(2),
      budget: budget.map((b) => ({ category: b.category, amount: b.amount, actual: actual[b.category].toFixed(2) })),
    };
  }

  /**
   * Replaces a contract's payment schedule. Stages keep their ids (and so their
   * receipts); a stage that already has receipts applied cannot be removed.
   */
  async writeStages(tx: Tx, companyId: string, contractId: string, contractValue: Decimal.Value, stages: PaymentStageInput[]) {
    const pctOnly = stages.length > 0 && stages.every((s) => s.percent && !s.amount);
    const fromPct = pctOnly ? stageAmountsFromPercent(contractValue, stages.map((s) => s.percent!)) : null;
    const amounts = stages.map((s, i) => (fromPct ? fromPct[i]! : s.amount ? money(s.amount) : money(new Decimal(contractValue).times(s.percent!).dividedBy(100))));
    if (amounts.some((a) => a.lte(0))) throw conflict('Every stage needs an amount greater than zero');

    const existing = await tx.select({ id: paymentStage.id }).from(paymentStage).where(eq(paymentStage.contractId, contractId));
    const keep = new Set(stages.flatMap((s) => (s.id ? [s.id] : [])));
    for (const id of keep) if (!existing.some((e) => e.id === id)) throw conflict('A payment stage in the list does not belong to this contract');
    const removed = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
    if (removed.length) {
      const [used] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(receiptAllocation)
        .innerJoin(clientReceipt, eq(clientReceipt.id, receiptAllocation.receiptId))
        .where(and(inArray(receiptAllocation.paymentStageId, removed), eq(clientReceipt.status, 'posted')));
      if (used?.n) throw conflict('A stage that already has payments applied cannot be removed');
      await tx.delete(paymentStage).where(inArray(paymentStage.id, removed));
    }
    for (const [i, s] of stages.entries()) {
      const values = {
        name: s.name,
        sequence: (i + 1) * 10,
        percent: s.percent ?? null,
        amount: amounts[i]!.toFixed(2),
        dueDate: s.dueDate ?? null,
      };
      if (s.id) await tx.update(paymentStage).set(values).where(eq(paymentStage.id, s.id));
      else await tx.insert(paymentStage).values({ ...values, companyId, contractId });
    }
  }

  /** Recent projects are the most recently updated (any posting, stage change or edit). */
  async touch(tx: Tx, projectId: string) {
    await tx.update(project).set({ lastActivityAt: new Date() }).where(eq(project.id, projectId));
  }

  /** The default receiving account: the company account created at provisioning. */
  async defaultMoneyAccount(tx: Tx, companyId: string) {
    const [a] = await tx
      .select({ id: moneyAccount.id })
      .from(moneyAccount)
      .where(and(eq(moneyAccount.companyId, companyId), eq(moneyAccount.status, 'active')))
      .orderBy(moneyAccount.createdAt)
      .limit(1);
    return a?.id ?? null;
  }
}
