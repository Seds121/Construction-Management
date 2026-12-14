import type { Tx } from '@seds/db';
import type { TenantContext } from '../common/access';
import { AppError } from '../common/errors';
import type { PostingService } from './posting.service';

export interface ReverseContext {
  t: TenantContext;
  posting: PostingService;
  /** The reversal's idempotency key; follow-up entries derive their keys from it. */
  key: string;
}

/**
 * Side effects of reversing an entry on the business record that produced it,
 * keyed by the entry's source type. Each module registers its own hook, so
 * POST /entries/:id/reverse and the module's own reverse route behave the same.
 * A hook may refuse the reversal (throw) when later records depend on it.
 */
export const ON_REVERSE: Record<string, (tx: Tx, entryId: string, reversalId: string, ctx: ReverseContext) => Promise<void>> = {};

/** Runs the hook for a source type, if any. */
export async function runReverseHook(tx: Tx, sourceType: string, entryId: string, reversalId: string, ctx: ReverseContext) {
  await ON_REVERSE[sourceType]?.(tx, entryId, reversalId, ctx);
}

/** Every money-posting request must carry an Idempotency-Key header. */
export function requireKey(key: string | undefined): string {
  if (!key || key.length < 8 || key.length > 100) {
    throw new AppError(400, 'validation_failed', 'Missing Idempotency-Key header');
  }
  return key;
}

/** Reclassification entries follow from another correction; they are never reversed on their own. */
ON_REVERSE.balance_reclass = async () => {
  throw new AppError(409, 'conflict', 'This adjustment follows from another correction and cannot be reversed on its own');
};
