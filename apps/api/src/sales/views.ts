import type { ContractView, CustomerStatement, Receipt } from '@seds/contracts';
import {
  appUser,
  clientReceipt,
  contract,
  contractLine,
  contractVariation,
  customer,
  moneyAccount,
  paymentStage,
  project,
  receiptAllocation,
  type Tx,
} from '@seds/db';
import { contractSummary, money, sumMoney } from '@seds/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { attachmentView } from '../attachments/attachments';
import { notFound } from '../common/errors';
import type { StorageService } from '../storage/storage.service';
import type { AccessLoader } from '../auth/access-loader.service';

/** Posted (not reversed) receipts of a project with their stage allocations. */
export async function projectReceipts(tx: Tx, companyId: string, projectId: string) {
  const receipts = await tx
    .select()
    .from(clientReceipt)
    .where(and(eq(clientReceipt.companyId, companyId), eq(clientReceipt.projectId, projectId), eq(clientReceipt.status, 'posted')))
    .orderBy(asc(clientReceipt.date), asc(clientReceipt.createdAt));
  const allocs = receipts.length
    ? await tx
        .select()
        .from(receiptAllocation)
        .where(inArray(receiptAllocation.receiptId, receipts.map((r) => r.id)))
    : [];
  return receipts.map((r) => ({ ...r, allocations: allocs.filter((a) => a.receiptId === r.id) }));
}

export async function contractForProject(tx: Tx, companyId: string, projectId: string) {
  const [c] = await tx.select().from(contract).where(and(eq(contract.companyId, companyId), eq(contract.projectId, projectId)));
  return c ?? null;
}

/** Contract with its lines, variations, stages and the computed balance figures. */
export async function loadContractView(tx: Tx, storage: StorageService, companyId: string, projectId: string): Promise<ContractView | null> {
  const c = await contractForProject(tx, companyId, projectId);
  if (!c) return null;
  const [lines, variations, stages, receipts] = await Promise.all([
    tx.select().from(contractLine).where(eq(contractLine.contractId, c.id)).orderBy(asc(contractLine.sort)),
    tx.select().from(contractVariation).where(eq(contractVariation.contractId, c.id)).orderBy(asc(contractVariation.date), asc(contractVariation.createdAt)),
    tx.select().from(paymentStage).where(eq(paymentStage.contractId, c.id)).orderBy(asc(paymentStage.sequence)),
    projectReceipts(tx, companyId, projectId),
  ]);
  const summary = contractSummary({
    originalValue: c.originalValue,
    variations,
    stages: stages.map((s) => ({ id: s.id, amount: s.amount, isDue: !!s.becameDueAt })),
    receipts: receipts.map((r) => ({ amount: r.amount, allocations: r.allocations })),
  });
  const line = (l: (typeof lines)[number]) => ({
    id: l.id,
    description: l.description,
    calcType: l.calcType,
    qty: l.qty,
    rate: l.rate,
    amount: l.amount,
  });
  return {
    id: c.id,
    quotationId: c.quotationId,
    contractType: c.contractType,
    scope: c.scope,
    coveredArea: c.coveredArea,
    rate: c.rate,
    baseValue: c.baseValue,
    extrasValue: c.extrasValue,
    discount: c.discount,
    originalValue: c.originalValue,
    revisedValue: summary.revisedValue.toFixed(2),
    signedRef: c.signedRef,
    attachment: await attachmentView(tx, storage, companyId, c.attachmentId),
    floors: lines.filter((l) => l.kind === 'floor').map((l) => ({ ...line(l), area: l.area })),
    services: lines.filter((l) => l.kind === 'service').map(line),
    variations: variations.map((v) => ({ id: v.id, date: v.date, description: v.description, kind: v.kind, amount: v.amount })),
    stages: stages.map((s) => {
      const st = summary.stages.find((x) => x.id === s.id)!;
      return {
        id: s.id,
        name: s.name,
        sequence: s.sequence,
        percent: s.percent,
        amount: s.amount,
        dueDate: s.dueDate,
        becameDueAt: s.becameDueAt?.toISOString() ?? null,
        received: st.received.toFixed(2),
        outstanding: st.outstanding.toFixed(2),
      };
    }),
    summary: {
      received: summary.received.toFixed(2),
      remainingBalance: summary.remainingBalance.toFixed(2),
      amountDue: summary.amountDue.toFixed(2),
      unallocated: summary.unallocated.toFixed(2),
      scheduled: summary.scheduled.toFixed(2),
      unscheduled: summary.unscheduled.toFixed(2),
      additions: summary.additions.toFixed(2),
      reductions: summary.reductions.toFixed(2),
    },
  };
}

/**
 * The customer payment statement. This query selects customer-safe fields only:
 * no supplier rates, team payments, internal costs, salaries, account balances or profit.
 */
export async function buildStatement(
  tx: Tx,
  access: AccessLoader,
  companyId: string,
  customerId: string,
  projectId: string,
): Promise<CustomerStatement> {
  const [p] = await tx
    .select({ code: project.code, name: project.name, siteAddress: project.siteAddress, customerId: project.customerId })
    .from(project)
    .where(and(eq(project.id, projectId), eq(project.companyId, companyId)));
  if (!p || p.customerId !== customerId) throw notFound('Project');
  const [cu] = await tx
    .select({ code: customer.code, name: customer.name, phone: customer.phone, address: customer.address })
    .from(customer)
    .where(eq(customer.id, customerId));
  const c = await contractForProject(tx, companyId, projectId);
  if (!c || !cu) throw notFound('Contract');
  const variations = await tx
    .select({ date: contractVariation.date, description: contractVariation.description, kind: contractVariation.kind, amount: contractVariation.amount })
    .from(contractVariation)
    .where(eq(contractVariation.contractId, c.id))
    .orderBy(asc(contractVariation.date));
  const receipts = await projectReceipts(tx, companyId, projectId);
  const stageNames = new Map(
    (await tx.select({ id: paymentStage.id, name: paymentStage.name }).from(paymentStage).where(eq(paymentStage.contractId, c.id))).map((s) => [s.id, s.name]),
  );
  const summary = contractSummary({ originalValue: c.originalValue, variations, stages: [], receipts: receipts.map((r) => ({ amount: r.amount, allocations: [] })) });
  const profile = await access.profileInTx(tx, companyId);
  return {
    statementDate: new Date().toISOString().slice(0, 10),
    company: {
      name: profile.name,
      logoUrl: profile.logoUrl,
      address: profile.address,
      phones: profile.phones,
      email: profile.email,
      documentFooter: profile.documentFooter,
    },
    customer: cu,
    project: { code: p.code, name: p.name, siteAddress: p.siteAddress },
    contract: {
      contractType: c.contractType,
      coveredArea: c.coveredArea,
      originalValue: c.originalValue,
      contractValue: summary.revisedValue.toFixed(2),
      variations,
    },
    payments: receipts.map((r) => ({
      date: r.date,
      receiptNumber: r.number,
      description:
        r.description ??
        (r.allocations.length ? [...new Set(r.allocations.map((a) => stageNames.get(a.paymentStageId) ?? 'Stage payment'))].join(', ') : 'Advance'),
      method: r.method,
      amount: r.amount,
    })),
    totalReceived: summary.received.toFixed(2),
    remainingBalance: summary.remainingBalance.toFixed(2),
  };
}

export async function loadReceipt(tx: Tx, storage: StorageService, companyId: string, id: string): Promise<Receipt> {
  const [r] = await tx
    .select({
      receipt: clientReceipt,
      customer: { id: customer.id, code: customer.code, name: customer.name },
      project: { id: project.id, code: project.code, name: project.name },
      account: { id: moneyAccount.id, name: moneyAccount.name },
      enteredBy: { id: appUser.id, name: appUser.name },
    })
    .from(clientReceipt)
    .innerJoin(customer, eq(customer.id, clientReceipt.customerId))
    .innerJoin(project, eq(project.id, clientReceipt.projectId))
    .innerJoin(moneyAccount, eq(moneyAccount.id, clientReceipt.moneyAccountId))
    .leftJoin(appUser, eq(appUser.id, clientReceipt.enteredBy))
    .where(and(eq(clientReceipt.id, id), eq(clientReceipt.companyId, companyId)));
  if (!r) throw notFound('Receipt');
  const allocs = await tx
    .select({ paymentStageId: receiptAllocation.paymentStageId, stageName: paymentStage.name, amount: receiptAllocation.amount })
    .from(receiptAllocation)
    .innerJoin(paymentStage, eq(paymentStage.id, receiptAllocation.paymentStageId))
    .where(eq(receiptAllocation.receiptId, id))
    .orderBy(asc(paymentStage.sequence));
  const allocated = sumMoney(allocs.map((a) => a.amount));
  const rc = r.receipt;
  return {
    id: rc.id,
    number: rc.number,
    customer: r.customer,
    project: r.project,
    date: rc.date,
    amount: rc.amount,
    method: rc.method,
    reference: rc.reference,
    description: rc.description,
    moneyAccount: r.account,
    attachment: await attachmentView(tx, storage, companyId, rc.attachmentId),
    status: rc.status,
    journalEntryId: rc.journalEntryId,
    reversalEntryId: rc.reversalEntryId,
    enteredBy: r.enteredBy ?? { id: rc.enteredBy, name: 'Former user' },
    createdAt: rc.createdAt.toISOString(),
    allocations: allocs,
    unallocated: money(rc.amount).minus(allocated).toFixed(2),
  };
}
