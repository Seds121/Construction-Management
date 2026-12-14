import type { Tx } from '@seds/db';
import { AppError } from '../common/errors';

/**
 * Side effects of reversing an entry on the business record that produced it,
 * keyed by the entry's source type. Each module registers its own hook, so
 * POST /entries/:id/reverse and the module's own reverse route behave the same.
 */
export const ON_REVERSE: Record<string, (tx: Tx, entryId: string, reversalId: string) => Promise<void>> = {};

/** Every money-posting request must carry an Idempotency-Key header. */
export function requireKey(key: string | undefined): string {
  if (!key || key.length < 8 || key.length > 100) {
    throw new AppError(400, 'validation_failed', 'Missing Idempotency-Key header');
  }
  return key;
}
