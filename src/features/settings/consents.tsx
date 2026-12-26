'use client';
import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { useHydrated } from '@/components/shell/use-hydrated';
import type { ConsentPurpose, PrivacyOverview } from '@/contracts';
import { formatDate } from '@/lib/format';
import { api, useAction } from './client';
import { ErrorText } from './parts';

const TEXT: Record<ConsentPurpose, { label: string; effect: string }> = {
  ACCOUNT: { label: 'Running your account', effect: 'Needed to sign you in and keep your data. To withdraw it, delete your account below.' },
  RESEARCH_TERMS: { label: 'Research tool terms', effect: 'You agreed that this is research and not advice. To withdraw it, delete your account below.' },
  AI_PROCESSING: { label: 'AI answers', effect: 'Your questions, and holdings or theses when a question uses them, are sent to AI model providers. If you turn this off, we cannot write AI answers or draft theses for you. Figures and filings stay available.' },
  EMAIL_UPDATES: { label: 'Email updates', effect: 'Summaries and alerts by email, once email is switched on. If you turn this off, alerts still appear inside the app.' },
};

export function Consents({ initial }: { initial: PrivacyOverview['consents'] }) {
  const [consents, setConsents] = useState(initial);
  const action = useAction();
  const hydrated = useHydrated();
  const change = (purpose: ConsentPurpose, granted: boolean) => !action.pending && action.run(async () => {
    const result = await api<{ consents: PrivacyOverview['consents'] }>('/api/privacy/consents', 'POST', { purpose, granted });
    setConsents(result.consents);
  });
  return (
    <div className="flex flex-col">
      {consents.map((c) => (
        <div key={c.purpose} className="border-b border-rule py-2">
          <Switch label={TEXT[c.purpose].label} description={TEXT[c.purpose].effect} checked={c.granted} disabled={!hydrated || c.required} aria-disabled={action.pending || undefined} onChange={(e) => void change(c.purpose, e.target.checked)} />
          <p className="text-[13px] text-ink-faint">
            {c.required ? 'Required. ' : ''}{c.at ? `${c.granted ? 'Agreed' : 'Turned off'} on ${formatDate(c.at)}.` : 'Not agreed to yet.'}
          </p>
        </div>
      ))}
      <ErrorText>{action.error}</ErrorText>
    </div>
  );
}
