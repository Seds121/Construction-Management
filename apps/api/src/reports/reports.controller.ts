import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { type ReportKey, ReportKey as ReportKeySchema, ReportQuery, REPORT_KEYS, DashboardQuery } from '@seds/contracts';
import type { Tx } from '@seds/db';
import type { ModuleKey, PermissionKey } from '@seds/permissions';
import type { Response } from 'express';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { forbidden, notFound, parse } from '../common/errors';
import { holds } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { thisMonth } from '../common/months';
import { StorageService } from '../storage/storage.service';
import { reportCsv, reportXlsx } from './export';
import { ReportsService } from './reports.service';

const BALANCES: PermissionKey[] = ['ledger.read', 'dashboard.company', 'party.read_balance'];

/** Who may open each report, and the module it belongs to. */
const RULES: Record<ReportKey, { perms: PermissionKey[]; module?: ModuleKey }> = {
  'cash-ledger': { perms: ['ledger.read'] },
  'income-expenditure': { perms: ['ledger.read', 'dashboard.company'] },
  'project-costs': { perms: ['ledger.read', 'dashboard.company', 'dashboard.project'], module: 'projects' },
  contribution: { perms: ['ledger.read', 'dashboard.company'] },
  'customer-balances': { perms: BALANCES, module: 'sales' },
  'supplier-payables': { perms: BALANCES, module: 'purchasing' },
  'team-balances': { perms: BALANCES, module: 'teams' },
  overheads: { perms: ['ledger.read', 'dashboard.company'], module: 'expenses' },
  salaries: { perms: ['salary.manage', 'ledger.read', 'dashboard.company'], module: 'expenses' },
};
const ANY_REPORT = [...new Set(Object.values(RULES).flatMap((r) => r.perms))];

/**
 * Reports (11B) and the company dashboard (12A). Every report is one table
 * shape, shown on screen and exported to PDF, Excel or CSV by users who hold
 * report.export. Project-scoped users only ever see their assigned projects.
 */
@Controller()
export class ReportsController {
  constructor(
    private readonly db: TenantDb,
    private readonly reports: ReportsService,
    private readonly storage: StorageService,
    private readonly documents: DocumentsService,
  ) {}

  /** The reports this user may open. */
  @Tenant('finance', ANY_REPORT)
  @Get('reports')
  available(@TenantCtx() t: TenantContext) {
    return REPORT_KEYS.filter((k) => this.allowed(t, k)).map((key) => ({ key, export: holds(t, 'report.export') }));
  }

  private allowed(t: TenantContext, key: ReportKey) {
    const rule = RULES[key];
    return (!rule.module || t.modules.includes(rule.module)) && rule.perms.some((p) => holds(t, p));
  }

  @Tenant('finance', ANY_REPORT)
  @Get('reports/:key')
  async report(@TenantCtx() t: TenantContext, @Param('key') rawKey: string, @Query() query: unknown, @Res() res: Response) {
    const key = ReportKeySchema.safeParse(rawKey);
    if (!key.success) throw notFound('Report');
    const rule = RULES[key.data];
    if (rule.module && !t.modules.includes(rule.module)) throw notFound('Report');
    if (!rule.perms.some((p) => holds(t, p))) throw forbidden();
    const q = parse(ReportQuery, query);
    const format = q.format ?? 'json';
    if (format !== 'json' && !holds(t, 'report.export')) throw forbidden('You do not have permission to export reports');
    const { report, brand } = await this.db.run(t, async (tx) => {
      const r = await this.build(tx, t, key.data, q);
      if (format !== 'json') await audit(tx, t, 'report.export', 'report', null, null, { key: key.data, format, from: q.from ?? null, to: q.to ?? null, projectId: q.projectId ?? null });
      return { report: r, brand: format === 'json' ? null : await this.documents.brand(tx, t.companyId) };
    });
    res.setHeader('cache-control', 'private, no-store');
    if (format === 'json') {
      res.json(report);
      return;
    }
    const filename = `${report.title}`.replace(/[^\w.-]+/g, '-').replace(/-+/g, '-');
    if (format === 'csv') {
      res.setHeader('content-type', 'text/csv; charset=utf-8');
      res.setHeader('content-disposition', `attachment; filename="${filename}.csv"`);
      res.send(reportCsv(report));
      return;
    }
    if (format === 'xlsx') {
      res.setHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('content-disposition', `attachment; filename="${filename}.xlsx"`);
      res.send(await reportXlsx(report, brand!.name));
      return;
    }
    await this.documents.send(res, format, filename, this.documents.report(brand!, report));
  }

  private build(tx: Tx, t: TenantContext, key: ReportKey, q: ReportQuery) {
    switch (key) {
      case 'cash-ledger':
        return this.reports.cashLedger(tx, t, q);
      case 'income-expenditure':
        return this.reports.incomeExpenditure(tx, t, q);
      case 'project-costs':
        return this.reports.projectCosts(tx, t, this.storage, q);
      case 'contribution':
        return this.reports.contribution(tx, t, this.storage);
      case 'customer-balances':
        return this.reports.customerBalances(tx, t, this.storage);
      case 'supplier-payables':
        return this.reports.supplierPayables(tx, t);
      case 'team-balances':
        return this.reports.teamBalances(tx, t);
      case 'overheads':
        return this.reports.overheads(tx, t, q);
      case 'salaries':
        return this.reports.salaries(tx, t, q);
    }
  }

  /** Company dashboard. The period defaults to the current month. */
  @Tenant('finance', 'dashboard.company')
  @Get('dashboard/company')
  company(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(DashboardQuery, query);
    const from = q.from ?? thisMonth();
    const to = q.to ?? new Date().toISOString().slice(0, 10);
    return this.db.run(t, (tx) => this.reports.companyDashboard(tx, t, this.storage, from, to));
  }
}
