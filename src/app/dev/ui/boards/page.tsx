import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { devPagesAllowed } from '../../allowed';
import { BoardParts } from './parts';

export const metadata: Metadata = { title: 'The plan of a report', robots: { index: false } };

export default async function BoardPartsPage() {
  await connection();
  if (!devPagesAllowed()) notFound();
  return <main id="main" className="isolate mx-auto max-w-4xl space-y-10 px-4 py-8"><BoardParts /></main>;
}
