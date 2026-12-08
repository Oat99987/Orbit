import Link from 'next/link';
import { Logo } from '@/components/Brand.jsx';
import { IconArrowLeft, IconSearch } from '@/components/Icons.jsx';

export default function NotFound() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12">
      <div className="pointer-events-none absolute inset-0 grid-fade opacity-70" />
      <div className="pointer-events-none absolute -left-24 top-10 h-72 w-72 rounded-full bg-brand-200/40 blur-[100px]" />
      <div className="card relative w-full max-w-lg overflow-hidden p-8 text-center">
        <div className="flex justify-center">
          <Logo size={48} />
        </div>
        <span className="badge-brand mt-6">
          <IconSearch className="h-3 w-3" />
          404 · off course
        </span>
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-900">We could not find that page</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          The link may be out of date, or the feature was renamed. Head back to your server list and try again.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href="/servers" className="btn-primary">
            <IconArrowLeft className="h-4 w-4" />
            Back to servers
          </Link>
          <Link href="/" className="btn-secondary">Go home</Link>
        </div>
      </div>
    </main>
  );
}
