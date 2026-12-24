import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/public/legal-page';

export const metadata: Metadata = { title: 'Grievance' };

export default function GrievancePage() {
  return (
    <LegalPage title="Grievance">
      <p>Tell us if something is wrong: a figure, an answer, a charge, or how your data has been handled.</p>
      <h2>If you can sign in</h2>
      <p>Raise it in the <Link href="/settings/privacy">privacy centre</Link>. You will get a record of your request with its status and the date a reply is due.</p>
      <h2>If you cannot sign in</h2>
      <p>A contact address and the name of the grievance officer are not published yet. They will be added here before public launch and before any payment is taken. To recover an account we will first confirm it is yours, then set a temporary password.</p>
      <h2>What to include</h2>
      <ul>
        <li>What happened and when.</li>
        <li>The company or page concerned.</li>
        <li>Never send a password, card number or one-time code.</li>
      </ul>
      <h2>If you are not satisfied</h2>
      <p>For personal data, you may complain to the Data Protection Board of India after using this process.</p>
    </LegalPage>
  );
}
