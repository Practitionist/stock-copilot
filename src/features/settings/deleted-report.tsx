'use client';
import { useSyncExternalStore } from 'react';
import { LinkButton } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { plural } from '@/lib/plural';
import type { ErasureReport } from '@/server/privacy';

export const DELETED_KEY = 'account-deleted';
const never = () => () => {};
const read = () => { try { return sessionStorage.getItem(DELETED_KEY); } catch { return null; } };

export function DeletedReport() {
  // `undefined` while the page is still drawn by the server, which cannot see this tab's storage.
  const stored = useSyncExternalStore<string | null | undefined>(never, read, () => undefined);
  if (stored === undefined) return <p role="status">Loading…</p>;
  if (!stored) return <><h1 className="text-3xl">Nothing to show here</h1><p className="mt-2 text-ink-soft">This page lists what was deleted, once, right after an account is deleted.</p><div className="mt-6"><LinkButton href="/" variant="secondary">Go to the home page</LinkButton></div></>;
  const report = JSON.parse(stored) as ErasureReport;
  return (
    <div className="space-y-5">
      <h1 className="text-3xl">Your account is deleted</h1>
      <p>We deleted {plural(report.deleted.reduce((n, d) => n + d.count, 0), 'record')} on {formatDate(report.completedAt)}: your sign-in, and everything you wrote, saved or uploaded. You are signed out, and nobody can sign in to this account again.</p>
      {report.subscriptionsStopped > 0 ? <p>Your paid plan was stopped, so you will not be charged again.</p> : null}
      {report.kept.length > 0 ? (
        <section aria-labelledby="kept">
          <h2 id="kept" className="text-xl">What we had to keep</h2>
          <p className="text-ink-soft">None of it carries your name or email address.</p>
          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {report.kept.map((k) => (
              <li key={k.rule} className="py-3">
                <p className="font-semibold">{k.label}: {plural(k.count, 'record')}, until {formatDate(k.until)}</p>
                <p className="text-sm text-ink-soft">{k.keeps}</p>
                <p className="text-sm text-ink-soft">Why: {k.basis}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : <p>Nothing was kept.</p>}
      <p className="text-sm text-ink-soft">Save or print this page if you want a record. Its reference is <span className="break-all">{report.requestId}</span>.</p>
      <div><LinkButton href="/" variant="secondary" prefetch={false}>Go to the home page</LinkButton></div>
    </div>
  );
}
