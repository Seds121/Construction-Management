import { moneyAccount, type Tx } from '@seds/db';
import { and, asc, eq } from 'drizzle-orm';
import type { TenantContext } from '../common/access';
import { AppError } from '../common/errors';

/** The paying or receiving company account: the one chosen, or the company's first active account. */
export async function resolveMoneyAccount(tx: Tx, t: TenantContext, id: string | null | undefined, field = 'moneyAccountId') {
  const [acc] = await tx
    .select({ id: moneyAccount.id, name: moneyAccount.name, ledgerAccountId: moneyAccount.ledgerAccountId, status: moneyAccount.status })
    .from(moneyAccount)
    .where(and(eq(moneyAccount.companyId, t.companyId), id ? eq(moneyAccount.id, id) : eq(moneyAccount.status, 'active')))
    .orderBy(asc(moneyAccount.createdAt))
    .limit(1);
  if (!acc || acc.status !== 'active') throw new AppError(400, 'validation_failed', 'Choose the company account', { [field]: ['Unknown account'] });
  return acc;
}
