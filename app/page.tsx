'use client';

import { Suspense, useEffect, useState } from 'react';
import { Nav } from '@/components/Nav';
import { BusinessReview } from '@/components/BusinessReview';
import type { Review } from '@/lib/review';

export default function HomePage() {
  const [review, setReview] = useState<Review | null>();
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    fetch('/data/business_review.json', { signal: controller.signal, cache: 'no-cache' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) =>
        setReview(data?.version === 1 && data.days?.[data.through] && data.labels ? data : null),
      )
      .catch(() => setReview(null))
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);
  const loading = <p role="status">Loading business review…</p>;
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8">
        <Suspense fallback={loading}>
          {review ? (
            <BusinessReview review={review} />
          ) : review === null ? (
            <p role="alert">
              Review unavailable.{' '}
              <a className="underline" href="/">
                Retry
              </a>{' '}
              or open Reports &amp; tools.
            </p>
          ) : (
            loading
          )}
        </Suspense>
      </main>
    </>
  );
}
