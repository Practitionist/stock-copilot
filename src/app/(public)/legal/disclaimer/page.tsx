import type { Metadata } from 'next';
import { BRAND } from '@/lib/brand';
import { LegalPage } from '@/components/public/legal-page';
import { policy } from '@/server/policy';

export const metadata: Metadata = { title: 'Disclaimer' };

export default function DisclaimerPage() {
  const { registrationNumber } = policy();
  return (
    <LegalPage title="Disclaimer">
      <p>Everything here is for research and education. It is not investment advice, a research recommendation, or an offer to buy or sell any security.</p>
      <p>{registrationNumber ? `SEBI Research Analyst registration number: ${registrationNumber}.` : `${BRAND.name} is not registered with SEBI as a research analyst or investment adviser.`}</p>
      <ul>
        <li>We do not tell you to buy, sell or hold, and give no price targets, position sizes or stop-losses.</li>
        <li>Nothing here takes your finances, goals or tolerance for risk into account.</li>
        <li>Figures may be wrong, out of date or incomplete. AI explanations can be wrong even when the numbers in them are right.</li>
        <li>A what-if shows arithmetic on numbers you choose. It is not a forecast of what a company will earn.</li>
        <li>Past results say nothing certain about future results.</li>
        <li>Investments in securities are subject to market risk. You can lose money.</li>
      </ul>
      <p>Make your own decisions, check the sources, and speak to a SEBI-registered adviser if you need advice.</p>
    </LegalPage>
  );
}
