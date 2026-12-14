import { Injectable } from '@nestjs/common';
import type { PlatformActivity, PlatformActivityPage, PlatformActivityQuery, PlatformOverview, PlatformSignIn } from '@seds/contracts';
import type { Tx } from '@seds/db';
import { MODULE_KEYS } from '@seds/permissions';
import { sql } from 'drizzle-orm';
import { PlatformDb } from '../db/db.module';

/** Licences ending within this many days count as "expiring soon". */
export const EXPIRING_DAYS = 30;

const n = (v: unknown) => Number(v ?? 0);
const iso = (v: unknown) => (v == null ? null : new Date(v as string).toISOString());

interface ActivityRow extends Record<string, unknown> {
  id: string;
  at: string;
  action: string;
  actor_name: string | null;
  company_id: string | null;
  company_name: string | null;
  company_code: string | null;
  detail: unknown;
  ip: string | null;
  cursor: string;
}

/**
 * Read-only figures for the SEDS console home and activity log. Runs on the
 * seds_platform role, so it sees companies, licences, users, sign-ins and the
 * console's own audit trail, never company business records.
 */
@Injectable()
export class PlatformInsightsService {
  constructor(private readonly db: PlatformDb) {}

  overview(): Promise<PlatformOverview> {
    return this.db.run(async (tx) => {
      const c = (
        await tx.execute(sql`
          select count(*) as total,
                 count(*) filter (where status = 'active') as active,
                 count(*) filter (where status = 'suspended') as suspended,
                 count(*) filter (where status = 'active' and licence_end >= current_date and licence_end <= current_date + ${EXPIRING_DAYS}::int) as expiring,
                 count(*) filter (where licence_end < current_date) as expired
          from company`)
      ).rows[0]!;

      const u = (
        await tx.execute(sql`
          select count(*) as total,
                 count(*) filter (where u.last_login_at > now() - interval '7 days') as recent
          from app_user u
          where not u.is_platform_admin and u.status = 'active'
            and exists (select 1 from membership m where m.user_id = u.id and m.status = 'active')`)
      ).rows[0]!;
      const sessions = (
        await tx.execute(sql`
          select count(distinct r.user_id) as n
          from refresh_token r join app_user u on u.id = r.user_id
          where r.revoked_at is null and r.expires_at > now() and not u.is_platform_admin`)
      ).rows[0]!;

      const mods = await tx.execute<{ module_key: string; n: string }>(sql`
        select e.module_key, count(*) as n
        from module_entitlement e join company co on co.id = e.company_id
        where e.enabled and co.status = 'active'
        group by e.module_key`);
      const modCount = new Map(mods.rows.map((r) => [r.module_key, n(r.n)]));

      const growth = await tx.execute<{ month: string; companies: string; users: string }>(sql`
        with months as (
          select to_char(d, 'YYYY-MM') as month
          from generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') d
        )
        select m.month,
               (select count(*) from company co where to_char(co.created_at, 'YYYY-MM') = m.month) as companies,
               (select count(*) from app_user u where not u.is_platform_admin and to_char(u.created_at, 'YYYY-MM') = m.month) as users
        from months m order by m.month`);

      const per = await tx.execute<{ company_id: string; users: string; last_sign_in: string | null }>(sql`
        select co.id as company_id,
               count(u.id) filter (where u.status = 'active') as users,
               max(u.last_login_at) as last_sign_in
        from company co
        left join membership m on m.company_id = co.id and m.status = 'active'
        left join app_user u on u.id = m.user_id
        group by co.id`);

      return {
        companies: { total: n(c.total), active: n(c.active), suspended: n(c.suspended), expiringSoon: n(c.expiring), expired: n(c.expired) },
        users: { total: n(u.total), signedInLast7Days: n(u.recent), openSessions: n(sessions.n) },
        modules: MODULE_KEYS.map((key) => ({ key, companies: modCount.get(key) ?? 0 })),
        growth: growth.rows.map((r) => ({ month: r.month, companies: n(r.companies), users: n(r.users) })),
        perCompany: per.rows.map((r) => ({ companyId: r.company_id, users: n(r.users), lastSignInAt: iso(r.last_sign_in) })),
        recentActivity: (await this.activityRows(tx, { limit: 8 })).map((r) => r.item),
        recentSignIns: await this.signIns(tx, 8),
      };
    });
  }

  activity(q: PlatformActivityQuery): Promise<PlatformActivityPage> {
    return this.db.run(async (tx) => {
      const items = await this.activityRows(tx, { ...q, limit: q.limit + 1 });
      const more = items.length > q.limit;
      const page = more ? items.slice(0, q.limit) : items;
      return { items: page.map((r) => r.item), nextBefore: more ? page[page.length - 1]!.cursor : null };
    });
  }

  signInsList(limit = 50) {
    return this.db.run((tx) => this.signIns(tx, limit));
  }

  // -------------------------------------------------------------------------

  /** Rows newest first; cursor keeps microseconds so paging never skips events written in the same instant. */
  private async activityRows(tx: Tx, q: Partial<PlatformActivityQuery> & { limit: number }): Promise<{ item: PlatformActivity; cursor: string }[]> {
    const where = [sql`true`];
    if (q.companyId) where.push(sql`e.company_id = ${q.companyId}::uuid`);
    if (q.action) where.push(sql`e.action like ${`${q.action.replace(/[\\%_]/g, (m) => `\\${m}`)}%`}`);
    if (q.before) {
      const [at, id] = q.before.split('~');
      where.push(sql`(e.at, e.id) < (${at}::timestamptz, ${id}::uuid)`);
    }
    const rows = await tx.execute<ActivityRow>(sql`
      select e.id, e.at, to_char(e.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '~' || e.id as cursor, e.action, u.name as actor_name, e.company_id, co.name as company_name, co.code as company_code, e.detail, e.ip
      from platform_audit_event e
      left join app_user u on u.id = e.user_id
      left join company co on co.id = e.company_id
      where ${sql.join(where, sql` and `)}
      order by e.at desc, e.id desc
      limit ${q.limit}`);
    return rows.rows.map((r) => ({
      cursor: r.cursor,
      item: {
      id: r.id,
      at: iso(r.at)!,
      action: r.action,
      actorName: r.actor_name,
      companyId: r.company_id,
      companyName: r.company_name,
      companyCode: r.company_code,
      detail: r.detail,
      ip: r.ip,
      },
    }));
  }

  private async signIns(tx: Tx, limit: number): Promise<PlatformSignIn[]> {
    const rows = await tx.execute<{ id: string; name: string; is_platform_admin: boolean; company_name: string | null; at: string }>(sql`
      select u.id, u.name, u.is_platform_admin, u.last_login_at as at,
             (select co.name from membership m join company co on co.id = m.company_id
               where m.user_id = u.id and m.status = 'active' order by m.created_at limit 1) as company_name
      from app_user u
      where u.last_login_at is not null
      order by u.last_login_at desc
      limit ${limit}`);
    return rows.rows.map((r) => ({ userId: r.id, name: r.name, isPlatformAdmin: r.is_platform_admin, companyName: r.company_name, at: iso(r.at)! }));
  }
}
