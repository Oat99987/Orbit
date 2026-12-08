'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { IconArrowLeft, IconRefresh, IconSpark } from '@/components/Icons.jsx';

export default function GlobalError({ error, reset }) {
  useEffect(() => {
    console.error('[orbit] dashboard error', error);
  }, [error]);

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12">
      <div className="pointer-events-none absolute inset-0 grid-fade opacity-70" />
      <div className="card relative w-full max-w-lg overflow-hidden border-rose-200/80 p-8 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-3xl bg-rose-50 text-rose-500 ring-1 ring-rose-100">
          <IconSpark className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink-900">Something drifted out of orbit</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          The dashboard hit an unexpected error. Nothing was changed in Discord. Try again, or return to your servers.
        </p>
        <pre className="mt-4 max-h-28 overflow-auto rounded-xl border border-ink-200/70 bg-ink-50 p-3 text-left text-xs text-ink-500">
          {error?.message || 'Unknown error'}
        </pre>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" className="btn-primary" onClick={() => reset()}>
            <IconRefresh className="h-4 w-4" />
            Try again
          </button>
          <Link href="/servers" className="btn-secondary">
            <IconArrowLeft className="h-4 w-4" />
            Back to servers
          </Link>
        </div>
      </div>
    </main>
  );
}
