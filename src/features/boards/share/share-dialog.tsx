'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SHARE_DAYS, type ShareView } from '@/contracts';
import { errorText, request, RequestError } from '@/features/copilot/http';
import { formatDate } from '@/lib/format';

export interface ShareDialogProps {
  boardId: string;
  /** The version on screen, which is what people will see. */
  version: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}
const parts = (n: number) => `${n} ${n === 1 ? 'part' : 'parts'}`;
const ENDS = [{ value: '', label: 'Until I switch it off' }, ...SHARE_DAYS.map((d) => ({ value: String(d), label: `For ${d} days` }))];

/** Switches a read-only link on and off. It says what is left out before anything is shared. */
export function ShareDialog({ boardId, version, open, onOpenChange }: ShareDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Share this board" description="Anyone with the link can read it. Nobody can change it.">
      {open ? <Share key={version} boardId={boardId} version={version} /> : null}
    </Dialog>
  );
}

function Share({ boardId, version }: { boardId: string; version: number }) {
  const url = `/api/boards/${encodeURIComponent(boardId)}/share`;
  const [view, setView] = useState<ShareView | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [days, setDays] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    request<ShareView>(url, { signal: abort.signal }).then(setView).catch((e: unknown) => { if (!abort.signal.aborted) setProblem(errorText(e)); });
    return () => abort.abort();
  }, [url]);
  // As it appears, and not a frame later: by then the person may be on the next button, and their Enter would land in this box.
  useLayoutEffect(() => { if (address) box.current?.select(); }, [address]);
  const run = async (name: string, work: () => Promise<void>) => { setPending(name); setProblem(null); setSaid(''); try { await work(); } catch (e) {
    // What is left out changed since it was shown: show the new list and ask again.
    if (e instanceof RequestError && e.code === 'CONFLICT') request<ShareView>(url).then(setView).catch(() => undefined);
    setProblem(errorText(e));
  } finally { setPending(null); } };

  if (!view) return problem ? <p role="alert" className="font-semibold text-down">{problem}</p> : <p role="status" className="text-ink-soft">Looking at what can be shared</p>;
  const { link, leftOut, shown } = view;
  const share = (name: string, keepAddress: boolean) => run(name, async () => {
    const made = await request<ShareView & { path: string | null }>(url, { body: { expectedVersion: version, days: days ? Number(days) : null, leftOut: leftOut.map((b) => b.blockId), keepAddress, title: (title ?? view.title).trim() || view.title } });
    setView(made);
    if (made.path) { setAddress(`${window.location.origin}${made.path}`); setSaid('The link is on. Copy it now, because it is shown only once.'); } else setSaid('The link now shows this version.');
  });
  const stop = () => run('stop', async () => { await request(url, { method: 'DELETE' }); focusNext(() => on.current); setView({ ...view, link: null }); setAddress(null); setSaid('The link is off. It no longer opens the board.'); });
  const copy = async () => { try { await navigator.clipboard.writeText(address!); setSaid('Copied.'); } catch { box.current?.select(); setSaid('Your browser blocked copying. The link is selected, so you can copy it yourself.'); } };
  const live = link && !link.expired;
  return (
    <div className="space-y-5">
      {live ? (
        <div className="space-y-2">
          <p><span className="font-semibold">The link is on.</span> <span className="text-ink-soft">Made on {formatDate(link.createdAt)}. {link.expiresAt ? `It ends on ${formatDate(link.expiresAt)}.` : 'It works until you switch it off.'}</span></p>
          {address ? <div className="flex items-end gap-2"><Field label="Link" className="grow"><Input ref={box} readOnly value={address} onFocus={(e) => e.currentTarget.select()} /></Field><Button variant="secondary" onClick={() => void copy()}>Copy</Button></div>
            : <p className="text-sm text-ink-soft">We do not keep the address, so we cannot show it again. If you lost it, make a new link. The old one then stops.</p>}
          {link.version !== version ? <p className="text-sm">It shows an older version of this board. <button type="button" className="min-h-6 text-pen underline underline-offset-4" disabled={pending !== null} onClick={() => void share('update', true)}>Show the version on screen at the same link</button></p> : null}
        </div>
      ) : link ? <p className="text-ink-soft">The last link ended on {formatDate(link.expiresAt)}.</p> : null}

      <div>
        <h3 className="text-lg">People will see</h3>
        {shown.length ? <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-soft">{shown.map((b) => <li key={b.blockId}>{b.heading}</li>)}</ul> : <p className="mt-1 text-ink-soft">Nothing yet. {leftOut.length ? 'Nothing on this board can be shared.' : 'The board is empty.'}</p>}
      </div>
      {leftOut.length ? (
        <div className="rounded-md border border-warn bg-warn-wash p-3">
          <h3 className="text-lg">Left out</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">{leftOut.map((b) => <li key={b.blockId}>{b.heading}. <span className="text-ink-soft">{b.why}</span></li>)}</ul>
        </div>
      ) : null}
      <p className="text-sm text-ink-soft">Your name, your chat, your documents and your holdings are never part of it. If you change the board later, the link keeps showing this version.</p>

      {shown.length ? (
        <div className="space-y-3 border-t border-rule pt-4">
          <Field label="Title people see"><Input value={title ?? view.title} maxLength={80} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="How long it works" className="max-w-60"><Select options={ENDS} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {shown.length ? <Button ref={on} variant={live ? 'secondary' : 'primary'} pending={pending === 'share'} disabled={pending !== null} onClick={() => void share('share', false)}>{live ? 'Make a new link' : leftOut.length ? `Share without ${leftOut.length === 1 ? 'this part' : `these ${parts(leftOut.length)}`}` : 'Switch the link on'}</Button> : null}
        {live ? <Button variant="danger" pending={pending === 'stop'} disabled={pending !== null} onClick={() => void stop()}>Switch off</Button> : null}
      </div>
      <p role="status" className="text-sm text-ink-soft">{said}</p>
      {problem ? <p role="alert" className="text-sm font-semibold text-down">{problem}</p> : null}
    </div>
  );
}
