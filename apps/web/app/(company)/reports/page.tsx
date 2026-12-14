'use client';
import { REPORT_LABELS, type ReportKey } from '@seds/contracts';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Card, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';

const DESCRIPTIONS: Record<ReportKey, string> = {
  'cash-ledger': 'Every movement of the company account with a running balance.',
  'income-expenditure': 'Money in and out by month, with costs incurred alongside.',
  'project-costs': 'Contract, receipts, costs and unpaid liabilities per project.',
  contribution: 'Completed projects: contract value less direct costs, before overhead.',
  'customer-balances': 'Received, remaining and due for every contract.',
  'supplier-payables': 'Purchases, payments, outstanding and advances per supplier.',
  'team-balances': 'Work value, payments, payable and advances per team.',
  overheads: 'Company overheads by category: incurred, paid and unpaid.',
  salaries: 'Salary, paid and due per employee for a month.',
};

export default function ReportsPage() {
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api.reports.available() });
  return (
    <>
      <PageHeader title="Reports" subtitle="Every report opens on screen and exports to PDF, Excel and CSV for staff allowed to export." />
      {list.isLoading ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {list.data?.map((r) => (
            <Link key={r.key} href={`/reports/${r.key}`} className="block">
              <Card title={REPORT_LABELS[r.key]} className="h-full hover:border-brand-600">
                <p className="text-sm text-slate-600">{DESCRIPTIONS[r.key]}</p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
