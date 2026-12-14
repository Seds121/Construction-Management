import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { IDEMPOTENCY_HEADER, ListQuery, type OwnerTransaction, OwnerTransactionInput, ReverseEntryInput } from '@seds/contracts';
import { appUser, moneyAccount, ownerTransaction, type Tx } from '@seds/db';
import { money } from '@seds/domain';
import { and, count, desc, eq, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { notFound, parse } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { resolveMoneyAccount } from './money-account';
import { nextDocumentNumber, PostingService } from './posting.service';
import { ON_REVERSE, requireKey } from './reverse-hooks';
import { reverseRecord } from './reverse-record';

ON_REVERSE.owner_transaction = async (tx, entryId, reversalId) => {
  await tx.update(ownerTransaction).set({ status: 'reversed', reversalEntryId: reversalId }).where(eq(ownerTransaction.journalEntryId, entryId));
};

/**
 * Owner funding and withdrawals (11A). They move the company account against
 * owner equity: owner funding is never sales income.
 */
@Controller()
export class OwnerController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
  ) {}

  private async view(tx: Tx, t: TenantContext, id: string): Promise<OwnerTransaction> {
    const [r] = await tx
      .select({ o: ownerTransaction, account: { id: moneyAccount.id, name: moneyAccount.name }, user: { id: appUser.id, name: appUser.name } })
      .from(ownerTransaction)
      .innerJoin(moneyAccount, eq(moneyAccount.id, ownerTransaction.moneyAccountId))
      .leftJoin(appUser, eq(appUser.id, ownerTransaction.enteredBy))
      .where(and(eq(ownerTransaction.id, id), eq(ownerTransaction.companyId, t.companyId)));
    if (!r) throw notFound('Owner transaction');
    const o = r.o;
    return {
      id: o.id,
      number: o.number,
      kind: o.kind,
      date: o.date,
      amount: o.amount,
      method: o.method,
      reference: o.reference,
      description: o.description,
      moneyAccount: r.account,
      status: o.status,
      journalEntryId: o.journalEntryId,
      enteredBy: r.user?.id ? r.user : { id: o.enteredBy, name: 'Former user' },
      createdAt: o.createdAt.toISOString(),
    };
  }

  @Tenant('finance', 'ledger.read')
  @Get('owner-transactions')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(ListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: SQL[] = [eq(ownerTransaction.companyId, t.companyId)];
      const [total] = await tx.select({ n: count() }).from(ownerTransaction).where(and(...where));
      const items = await tx
        .select({
          id: ownerTransaction.id,
          number: ownerTransaction.number,
          kind: ownerTransaction.kind,
          date: ownerTransaction.date,
          amount: ownerTransaction.amount,
          method: ownerTransaction.method,
          description: ownerTransaction.description,
          status: ownerTransaction.status,
        })
        .from(ownerTransaction)
        .where(and(...where))
        .orderBy(desc(ownerTransaction.date), desc(ownerTransaction.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('finance', 'ledger.read')
  @Get('owner-transactions/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.view(tx, t, id));
  }

  /** Deposit: Dr company account / Cr owner equity. Withdrawal: the opposite. */
  @Tenant('finance', 'account.manage')
  @Post('owner-transactions')
  async create(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(OwnerTransactionInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const acc = await resolveMoneyAccount(tx, t, input.moneyAccountId);
      const amount = money(input.amount).toFixed(2);
      const number = await nextDocumentNumber(tx, t.companyId, 'owner_transaction');
      const deposit = input.kind === 'deposit';
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'owner_transaction',
        date: input.date,
        memo: `${deposit ? 'Owner funding' : 'Owner withdrawal'} ${number}${input.description ? ` · ${input.description}` : ''}`,
        idempotencyKey: idem,
        lines: deposit
          ? [
              { account: { id: acc.ledgerAccountId }, debit: amount },
              { account: 'owner_equity', credit: amount },
            ]
          : [
              { account: 'owner_equity', debit: amount },
              { account: { id: acc.ledgerAccountId }, credit: amount },
            ],
      });
      const [row] = await tx
        .insert(ownerTransaction)
        .values({
          companyId: t.companyId,
          number,
          kind: input.kind,
          date: input.date,
          amount,
          method: input.method,
          reference: input.reference ?? null,
          description: input.description ?? null,
          moneyAccountId: acc.id,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: ownerTransaction.id });
      await audit(tx, t, 'owner_transaction.create', 'owner_transaction', row!.id, null, { number, kind: input.kind, amount });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: ownerTransaction.id }).from(ownerTransaction).where(eq(ownerTransaction.journalEntryId, entryId));
      if (!r) throw notFound('Owner transaction');
      return this.view(tx, t, r.id);
    });
  }

  @Tenant('finance', 'entry.reverse')
  @Post('owner-transactions/:id/reverse')
  async reverse(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'owner_transaction', (tx) => this.view(tx, t, id));
    res.status(replay ? 200 : 201);
    return this.get(t, id);
  }
}
