'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { StatusMark } from '@/components/data/status-mark';
import { Button, LinkButton } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import type { ThesisStatusValue, ThesisView } from '@/contracts';
import { errorText, request, RequestError } from '@/features/copilot/http';
import { plural } from '@/lib/plural';
import { STATUS_TEXT } from './status-text';

/** The limit set in /api/theses/[id]/recheck. It is shared by all of a person's theses. */
const CHECKS_PER_HOUR = 5;
const WORD: Record<ThesisStatusValue, string> = { INTACT: 'intact', WATCH: 'on watch', BROKEN: 'broken', DRAFT: 'waiting for something to check', ARCHIVED: 'archived' };

/** The status and what can be done about it. Archive and restore show at once; the server follows, and a refusal puts things back. */
export function ThesisActions({ id, status, checkedAt }: { id: string; status: ThesisStatusValue; /** "Last checked ..." or empty. */ checkedAt: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  /** What the person just asked for, shown until the page has the server's own word on it. */
  const [asked, setAsked] = useState<{ from: ThesisStatusValue; to: 'ARCHIVED' | 'RESTORED' } | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const toast = useToast();
  const url = `/api/theses/${encodeURIComponent(id)}`;
  const pending = asked && asked.from === status ? asked.to : null;
  // A button that is switched off or replaced drops the keyboard. It goes back to the first one that can be used.
  const acted = useRef(false);
  useEffect(() => {
    if (busy) acted.current = true;
    else if (acted.current) { acted.current = false; if (document.activeElement === document.body) group.current?.querySelector<HTMLElement>('button:not(:disabled), a')?.focus(); }
  }, [busy]);

  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name);
    try { await work(); } catch (e) { toast({ title: 'That did not work', description: errorText(e), tone: 'error' }); } finally { setBusy(null); }
  };
  const recheck = () => run('check', async () => {
    const after = await request<ThesisView>(`${url}/recheck`, { method: 'POST' }).catch((e: unknown) => { if (e instanceof RequestError && e.code === 'RATE_LIMITED') return null; throw e; });
    if (!after) return setSaid(`You can run ${CHECKS_PER_HOUR} checks an hour across your theses, and you have used them. Try again later. We also check by ourselves when a new filing or result arrives.`);
    const unread = after.claims.filter((c) => c.history[0]?.result === 'NO_DATA').length;
    setSaid(`Checked. This thesis is ${WORD[after.status]}${after.status === status ? ', the same as before' : ''}.${unread ? ` ${unread} of ${plural(after.claims.length, 'reason')} could not be checked.` : ''}`);
    router.refresh();
  });
  const archive = async (archived: boolean) => {
    setAsked({ from: status, to: archived ? 'ARCHIVED' : 'RESTORED' });
    setSaid(archived ? 'Archived. It is no longer checked.' : 'Restored. We are checking your reasons now.');
    setBusy('archive');
    try { await request(url, { method: 'PATCH', body: { archived } }); if (!archived) setSaid('Restored and checked.'); router.refresh(); } catch (e) {
      setAsked(null);
      setSaid('');
      toast({ title: archived ? 'Not archived' : 'Not restored', description: errorText(e), tone: 'error' });
    } finally { setBusy(null); }
  };
  const remove = () => run('delete', async () => { await request(url, { method: 'DELETE' }); router.push('/theses'); });

  const archived = pending ? pending === 'ARCHIVED' : status === 'ARCHIVED';
  return (
    <div className="space-y-4">
      <div>
        {pending === 'RESTORED' ? <p className="text-lg font-semibold">Checking your reasons</p> : <StatusMark status={archived ? 'ARCHIVED' : status} className="text-lg" />}
        <p className="mt-1 text-ink-soft">{pending === 'RESTORED' ? 'This takes a moment. You can keep reading.' : `${STATUS_TEXT[archived ? 'ARCHIVED' : status]} ${checkedAt}`}</p>
      </div>
      <div className="space-y-2">
        <div ref={group} className="flex flex-wrap items-center gap-2">
          {archived ? <Button disabled={busy !== null} onClick={() => void archive(false)}>Restore</Button> : (
            <>
              <Button pending={busy === 'check'} disabled={busy !== null} onClick={() => void recheck()}>Check again now</Button>
              <LinkButton href={`/theses/${id}/edit`} variant="secondary">Edit</LinkButton>
              <Button variant="quiet" disabled={busy !== null} onClick={() => void archive(true)}>Archive</Button>
            </>
          )}
          <Dialog
            title="Delete this thesis?" description="Its reasons and every past check are removed for good. To stop tracking it but keep the record, archive it instead."
            trigger={<Button variant="quiet" disabled={busy !== null}>Delete</Button>}
            footer={<><DialogClose render={<Button variant="secondary" />}>Keep it</DialogClose><Button variant="danger" pending={busy === 'delete'} onClick={() => void remove()}>Delete</Button></>}
          />
        </div>
        <p role="status" className="text-ink-soft empty:hidden">{said}</p>
      </div>
    </div>
  );
}
