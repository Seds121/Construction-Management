import { auditEvent, type Tx } from '@seds/db';
import type { TenantContext } from './access';

/** Appends an audit event inside the caller's tenant transaction. */
export async function audit(
  tx: Tx,
  t: Pick<TenantContext, 'companyId' | 'userId' | 'ip'>,
  action: string,
  entity: string,
  entityId: string | null,
  before?: unknown,
  after?: unknown,
) {
  await tx.insert(auditEvent).values({
    companyId: t.companyId,
    userId: t.userId,
    action,
    entity,
    entityId,
    before: before ?? null,
    after: after ?? null,
    ip: t.ip,
  });
}
