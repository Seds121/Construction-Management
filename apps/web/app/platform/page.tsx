'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Badge, Button, Card, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';

export default function CompaniesPage() {
  const { data, isLoading } = useQuery({ queryKey: ['platform', 'companies'], queryFn: api.platform.listCompanies });
  if (isLoading) return <Spinner />;
  return (
    <>
      <PageHeader
        title="Companies"
        subtitle="Each company sees only its own records. SEDS manages licences, not company finances."
        actions={
          <Link href="/platform/companies/new">
            <Button>New company</Button>
          </Link>
        }
      />
      <Card>
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2">ID</th>
              <th>Name</th>
              <th>Modules</th>
              <th>Licence</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data?.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50">
                <td className="py-2 font-mono text-xs">{c.code}</td>
                <td>
                  <Link className="font-medium text-brand-700 hover:underline" href={`/platform/companies/${c.id}`}>
                    {c.name}
                  </Link>
                </td>
                <td className="text-slate-600">{c.modules.length} enabled</td>
                <td className="text-slate-600">{c.licenceEnd ? `until ${c.licenceEnd}` : 'Open'}</td>
                <td>{c.status === 'active' ? <Badge tone="green">Active</Badge> : <Badge tone="red">Suspended</Badge>}</td>
              </tr>
            ))}
            {!data?.length && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-slate-500">
                  No companies yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </>
  );
}
