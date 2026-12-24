'use client';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { useToast } from '@/components/ui/toast';
import { useHydrated } from '@/components/shell/use-hydrated';
import { useAction } from '@/features/settings/client';

/** An admin form: run the change, say so, and reload what the server shows. */
export function useAdmin() {
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const action = useAction();
  const run = (work: () => Promise<unknown>, done: string) => action.run(async () => { await work(); toast({ title: done }); router.refresh(); });
  const submit = (work: (data: FormData, form: HTMLFormElement) => Promise<unknown>, done: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    void run(() => work(data, form), done);
  };
  return { ...action, run, submit, disabled: !hydrated };
}
export const text = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
