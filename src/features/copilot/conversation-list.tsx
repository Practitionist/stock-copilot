'use client';
import { useRowFocus } from '@/components/ui/use-row-focus';
import { Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { iconButton } from '@/components/ui/styles';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/format';
import { errorText, request } from './http';

export interface ConversationRow { id: string; title: string; updatedAt: string }

export function ConversationList({ conversations, title = 'Recent questions' }: { conversations: ConversationRow[]; title?: string }) {
  if (conversations.length === 0) return null;
  return (
    <section aria-labelledby="recent" className="mt-10">
      <h2 id="recent" className="text-xl">{title}</h2>
      <ul className="mt-2 divide-y divide-rule border-y border-rule">
        {conversations.map((c) => (
          <li key={c.id} className="flex items-center gap-2">
            <Link href={`/ask/${c.id}`} className="flex min-h-11 min-w-0 flex-1 items-baseline justify-between gap-3 py-2.5 hover:underline">
              <span className="truncate">{c.title}</span><span className="shrink-0 text-[13px] text-ink-faint">{formatDate(c.updatedAt)}</span>
            </Link>
            <DeleteConversation {...c} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeleteConversation({ id, title }: ConversationRow) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const toast = useToast();
  const trigger = useRef<HTMLButtonElement>(null);
  const moveOn = useRowFocus();
  const remove = async () => {
    setPending(true);
    if (trigger.current) moveOn(trigger.current);
    try {
      await request(`/api/copilot/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setOpen(false);
      router.refresh();
    } catch (e) { toast({ title: 'Not deleted', description: errorText(e), tone: 'error' }); } finally { setPending(false); }
  };
  return (
    <Dialog
      open={open} onOpenChange={setOpen} title="Delete this conversation?" description="The questions and answers are removed. Any thesis you saved from them stays."
      trigger={<button ref={trigger} data-removes-row type="button" className={iconButton} aria-label={`Delete: ${title}`}><Trash2 aria-hidden className="size-4" /></button>}
      footer={<><DialogClose render={<Button variant="secondary" />}>Keep it</DialogClose><Button variant="danger" pending={pending} onClick={() => void remove()}>Delete</Button></>}
    >
      <p className="break-words">{title}</p>
    </Dialog>
  );
}
