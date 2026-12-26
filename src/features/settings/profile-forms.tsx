'use client';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/toast';
import { useEarlyInput } from '@/components/shell/use-early-input';
import { useHydrated } from '@/components/shell/use-hydrated';
import { authClient } from '@/lib/auth-client';
import type { AccountView } from '@/server/auth/account';
import { NAME_MAX, NAME_TOO_LONG } from '@/server/auth/rules';
import { api, useAction } from './client';
import { ErrorText } from './parts';

export function ProfileForm({ name }: { name: string }) {
  const router = useRouter();
  const toast = useToast();
  const hydrated = useHydrated();
  const action = useAction();
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get('name')).trim();
    if (value.length > NAME_MAX) return action.setError(NAME_TOO_LONG(value.length));
    void action.run(async () => {
      const { error } = await authClient.updateUser({ name: value });
      if (error) throw new Error(error.message ?? 'Your name could not be saved.');
      toast({ title: 'Name saved' });
      router.refresh();
    });
  };
  return (
    <form method="post" onSubmit={save} className="flex max-w-md flex-col gap-3">
      <Field label="Name" required><Input name="name" defaultValue={name} autoComplete="name" minLength={2} /></Field>
      <ErrorText>{action.error}</ErrorText>
      <div><Button type="submit" variant="secondary" pending={action.pending} disabled={!hydrated}>Save name</Button></div>
    </form>
  );
}

export function PreferencesForm({ preferences }: { preferences: AccountView['preferences'] }) {
  const toast = useToast();
  const hydrated = useHydrated();
  // What this device shows now, which the button in the header may have changed since the last save.
  const { theme: current = 'system', setTheme } = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const theme = chosen ?? (hydrated ? current : preferences.theme);
  const action = useAction();
  const early = useEarlyInput();
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void action.run(async () => {
      await api('/api/account/preferences', 'PATCH', {
        market: data.get('market'), explainLevel: data.get('explainLevel'), baseCurrency: data.get('baseCurrency'), theme, digest: data.has('digest'),
      });
      if (chosen !== null) { setTheme(chosen); setChosen(null); }
      toast({ title: 'Preferences saved' });
    });
  };
  return (
    <form ref={early} method="post" onSubmit={save} className="flex max-w-md flex-col gap-4">
      <Field label="Market shown first"><Select name="market" defaultValue={preferences.market} options={[{ value: 'IN', label: 'India' }, { value: 'US', label: 'United States' }]} /></Field>
      <Field label="Totals are shown in"><Select name="baseCurrency" defaultValue={preferences.baseCurrency} options={[{ value: 'INR', label: 'Indian rupees (₹)' }, { value: 'USD', label: 'US dollars ($)' }]} /></Field>
      <RadioGroup name="explainLevel" legend="How much should answers explain?" defaultValue={preferences.explainLevel}
        options={[{ value: 'PLAIN', label: 'Plain', description: 'Explains terms as they come up.' }, { value: 'DETAILED', label: 'Detailed', description: 'Assumes you know the terms.' }]} />
      <Field label="Appearance" hint="On this device."><Select name="theme" value={theme} onChange={(e) => setChosen(e.target.value)} options={[{ value: 'system', label: 'Same as this device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Field>
      <Switch name="digest" label="Weekly note about what’s new" description="A note in your inbox, at most once a week, when something changed for a company you own or watch or for a reason you wrote down. It is not an email." defaultChecked={preferences.digest} />
      <ErrorText>{action.error}</ErrorText>
      <div><Button type="submit" pending={action.pending} disabled={!hydrated}>Save preferences</Button></div>
    </form>
  );
}
