import type { TenantContext } from '../common/access';
import { AppError } from '../common/errors';
import type { Tx } from '@seds/db';
import type { PostingService } from './posting.service';
import { runReverseHook } from './reverse-hooks';

/**
 * Reverses a posted business record: posts the mirror entry and runs the
 * record type's hook (which marks it reversed and may refuse). Idempotent per key.
 */
export function reverseRecord(
  posting: PostingService,
  t: TenantContext,
  idem: string,
  reason: string,
  sourceType: string,
  locate: (tx: Tx) => Promise<{ status: string; journalEntryId: string }>,
) {
  return posting.once(t, idem, async (tx) => {
    const r = await locate(tx);
    if (r.status === 'reversed') throw new AppError(409, 'already_reversed', 'This record has already been reversed');
    const reversal = await posting.reverse(tx, t, r.journalEntryId, reason, idem);
    await runReverseHook(tx, sourceType, r.journalEntryId, reversal, { t, posting, key: idem });
    return reversal;
  });
}
