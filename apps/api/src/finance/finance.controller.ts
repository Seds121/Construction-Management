import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { IDEMPOTENCY_HEADER, type MoneyAccount, ReverseEntryInput, SetOpeningBalanceInput } from '@seds/contracts';
import { moneyAccount, type Tx } from '@seds/db';
import { and, eq, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { PostingService } from './posting.service';

function requireKey(key: string | undefined): string {
  if (!key || key.length < 8 || key.length > 100) {
    throw new AppError(400, 'validation_failed', 'Missing Idempotency-Key header');
  }
  return key;
}

/** Reversal side effects on business records, keyed by the entry's source type. */
const ON_REVERSE: Record<string, (tx: Tx, entryId: string) => Promise<void>> = {
  opening_balance: async (tx, entryId) => {
    await tx
      .update(moneyAccount)
      .set({ openingBalance: '0', openingDate: null, openingEntryId: null })
      .where(eq(moneyAccount.openingEntryId, entryId));
  },
};

@Controller()
export class FinanceController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
  ) {}

  private async accounts(tx: Tx, companyId: string): Promise<MoneyAccount[]> {
    const rows = await tx
      .select({
        id: moneyAccount.id,
        name: moneyAccount.name,
        kind: moneyAccount.kind,
        ledgerAccountId: moneyAccount.ledgerAccountId,
        openingBalance: moneyAccount.openingBalance,
        openingDate: moneyAccount.openingDate,
        openingEntryId: moneyAccount.openingEntryId,
        // Explicit table names: inside the subquery an unqualified column would bind to journal_line.
        balance: sql<string>`coalesce((select sum(jl.debit - jl.credit) from journal_line jl
          where jl.company_id = "money_account"."company_id" and jl.ledger_account_id = "money_account"."ledger_account_id"), 0)::numeric(14,2)::text`,
      })
      .from(moneyAccount)
      .where(and(eq(moneyAccount.companyId, companyId), eq(moneyAccount.status, 'active')));
    return rows;
  }

  @Tenant('finance', 'ledger.read')
  @Get('accounts')
  list(@TenantCtx() t: TenantContext) {
    return this.db.run(t, (tx) => this.accounts(tx, t.companyId));
  }

  /** Opening balance of a company account: Dr account / Cr opening balance equity. */
  @Tenant('finance', 'account.manage')
  @Post('accounts/:id/opening-balance')
  async openingBalance(
    @TenantCtx() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(SetOpeningBalanceInput, body);
    const { entryId, replay } = await this.posting.once(t, requireKey(key), async (tx) => {
      const [acc] = await tx.select().from(moneyAccount).where(and(eq(moneyAccount.id, id), eq(moneyAccount.companyId, t.companyId)));
      if (!acc) throw notFound('Account');
      if (acc.openingEntryId) throw conflict('The opening balance is already set. Reverse it first to change it.');
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'opening_balance',
        sourceId: acc.id,
        date: input.date,
        memo: `Opening balance of ${acc.name}`,
        idempotencyKey: requireKey(key),
        lines: [
          { account: { id: acc.ledgerAccountId }, debit: input.amount },
          { account: 'opening_equity', credit: input.amount },
        ],
      });
      await tx
        .update(moneyAccount)
        .set({ openingBalance: input.amount, openingDate: input.date, openingEntryId: entryId })
        .where(eq(moneyAccount.id, acc.id));
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, (tx) => this.posting.load(tx, entryId));
  }

  @Tenant('finance', 'ledger.read')
  @Get('entries/:id')
  entry(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.posting.load(tx, id));
  }

  /** Corrects a posted entry by posting its mirror image. The original stays visible. */
  @Tenant('core', 'entry.reverse')
  @Post('entries/:id/reverse')
  async reverse(
    @TenantCtx() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { reason } = parse(ReverseEntryInput, body);
    const { entryId, replay } = await this.posting.once(t, requireKey(key), async (tx) => {
      const original = await this.posting.load(tx, id);
      const reversal = await this.posting.reverse(tx, t, id, reason, requireKey(key));
      await ON_REVERSE[original.sourceType]?.(tx, id);
      return reversal;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, (tx) => this.posting.load(tx, entryId));
  }
}
