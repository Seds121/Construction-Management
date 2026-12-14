'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { QuotationForm } from '@/components/sales/quotation-form';
import { PageHeader } from '@/components/ui';

function NewQuotation() {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <>
      <PageHeader title="New quotation" subtitle="Saved as a draft. Export the PDF to send it, then record the customer’s decision." />
      <QuotationForm customerId={params.get('customerId') ?? undefined} onSaved={(q) => router.push(`/quotations/${q.id}`)} />
    </>
  );
}

export default function NewQuotationPage() {
  return (
    <Suspense>
      <NewQuotation />
    </Suspense>
  );
}
