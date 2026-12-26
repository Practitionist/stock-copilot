'use client';
import { Ellipsis } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { focusNext } from '@/components/ui/focus-next';
import { iconButton } from '@/components/ui/styles';
import { cn } from '@/lib/utils';

const ShareDialog = dynamic(() => import('./share/share-dialog').then((m) => m.ShareDialog));

const MENU = 'Share or save this board';

/** Share and PDF: two buttons where there is room, one menu on a phone. */
export function BoardActions({ boardId, version }: { boardId: string; version: number }) {
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  // The dialog is taken away as it closes, so it cannot give the keyboard back itself. The phone's menu item is gone too.
  const close = (open: boolean) => {
    setSharing(open);
    if (!open) focusNext(() => [...document.querySelectorAll(`[data-share], [aria-label="${MENU}"]`)].find((button) => button.getClientRects().length > 0));
  };
  const print = `/boards/${encodeURIComponent(boardId)}/print`;
  return (
    <>
      <div className="mx-1 hidden items-center gap-1.5 sm:flex">
        <LinkButton href={print} prefetch={false} variant="secondary" size="sm">PDF</LinkButton>
        <Button size="sm" data-share onClick={() => setSharing(true)}>Share</Button>
      </div>
      <DropdownMenu triggerClassName={cn(iconButton, 'sm:hidden')} triggerLabel={MENU} trigger={<Ellipsis aria-hidden className="size-4.5" />} items={[{ label: 'Share', onSelect: () => setSharing(true) }, { label: 'PDF', onSelect: () => router.push(print) }]} />
      {sharing ? <ShareDialog boardId={boardId} version={version} open onOpenChange={close} /> : null}
    </>
  );
}
