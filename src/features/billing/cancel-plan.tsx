'use client';
import { focusNext } from '@/components/ui/focus-next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { api, useAction } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { formatDate } from '@/lib/format';

export function CancelPlan({ planName, accessUntil }: { planName: string; accessUntil: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const action = useAction();
  const until = accessUntil ? `until ${formatDate(accessUntil)}` : 'until the period you paid for ends';
  const cancel = () => action.run(async () => {
    await api('/api/billing/cancel', 'POST');
    setOpen(false);
    focusNext(() => document.querySelector('main h1'));
    router.refresh();
  });
  return (
    <Dialog
      open={open} onOpenChange={setOpen} title={`Cancel ${planName}?`}
      trigger={<Button variant="secondary">Cancel plan</Button>}
      footer={<>
        <DialogClose render={<Button variant="secondary" />}>Keep plan</DialogClose>
        <Button variant="danger" pending={action.pending} onClick={() => void cancel()}>Cancel renewal</Button>
      </>}
    >
      <ul className="list-disc space-y-1 pl-5">
        <li>You will not be charged again.</li>
        <li>You keep {planName} {until}. After that you are on the free plan.</li>
        <li>Your theses, watchlists and holdings stay. Theses above the free limit are kept, but you cannot add more.</li>
        <li>Top-ups you bought stay until their own expiry date.</li>
      </ul>
      <ErrorText>{action.error}</ErrorText>
    </Dialog>
  );
}
