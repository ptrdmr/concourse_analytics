'use client';

import { Suspense, type ComponentType } from 'react';
import { useSearchParams } from 'next/navigation';
import { managerRange } from '@/lib/manager-review';
import { kinds, type Span } from '@/lib/review';
import { ManagerAccess } from './ManagerAccess';

export type ReviewFilters = { range: Span | null; refunds: boolean };
type Props = { title: string; report: ComponentType<ReviewFilters> };

function ReviewAccess({ title, report: Report }: Props) {
  const query = useSearchParams();
  const range = managerRange(query);
  const refunds = query.get('refunds') === '1';
  const back = new URLSearchParams();
  if (range) {
    back.set('from', range[0]);
    back.set('to', range[1]);
    const kind = kinds.find(value => value === query.get('kind'));
    if (kind) back.set('kind', kind);
    if (query.get('prior') === '1') back.set('prior', '1');
  }
  const href = range ? `/?${back}` : '/';
  return (
    <>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 text-sm">
        <a href={href} className="text-accent underline">← Back to review</a>
        {range && <span className="text-secondary"> · {range[0]} – {range[1]}</span>}
        {!range && (query.has('from') || query.has('to')) && (
          <span role="alert"> Invalid review dates. Using the default period.</span>
        )}
      </div>
      <ManagerAccess title={title}>
        <Report key={`${href}:${refunds}`} range={range} refunds={refunds} />
      </ManagerAccess>
    </>
  );
}

export function ManagerReview(props: Props) {
  return <Suspense fallback={null}><ReviewAccess {...props} /></Suspense>;
}
