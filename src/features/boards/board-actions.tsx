'use client';
import { Ellipsis } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { iconButton } from '@/components/ui/styles';
import { cn } from '@/lib/utils';

const ShareDialog = dynamic(() => import('./share/share-dialog').then((m) => m.ShareDialog));

/** Share and PDF: two buttons where there is room, one menu on a phone. */
export function BoardActions({ boardId, version }: { boardId: string; version: number }) {
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  const print = `/boards/${encodeURIComponent(boardId)}/print`;
  return (
    <>
      <div className="mx-1 hidden items-center gap-1.5 sm:flex">
        <LinkButton href={print} prefetch={false} variant="secondary" size="sm">PDF</LinkButton>
        <Button size="sm" onClick={() => setSharing(true)}>Share</Button>
      </div>
      <DropdownMenu triggerClassName={cn(iconButton, 'sm:hidden')} triggerLabel="Share or save this board" trigger={<Ellipsis aria-hidden className="size-4.5" />} items={[{ label: 'Share', onSelect: () => setSharing(true) }, { label: 'PDF', onSelect: () => router.push(print) }]} />
      {sharing ? <ShareDialog boardId={boardId} version={version} open onOpenChange={setSharing} /> : null}
    </>
  );
}
