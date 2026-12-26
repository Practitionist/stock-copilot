import type { Metadata } from 'next';
import Link from 'next/link';
import { contact } from '@/components/public/contact';
import { LegalPage } from '@/components/public/legal-page';

export const metadata: Metadata = { title: 'Grievance' };

export default function GrievancePage() {
  const writeTo = contact();
  return (
    <LegalPage title="Grievance">
      <p>Tell us if something is wrong: a figure, an answer, a charge, or how your data has been handled.</p>
      <h2>If you can sign in</h2>
      <p>Raise it in the <Link href="/settings/privacy">privacy centre</Link>. You will get a record of your request with its status and the date a reply is due.</p>
      <h2>If you cannot sign in</h2>
      {writeTo ? <p>{writeTo}. If you have lost your password, we will first confirm the account is yours, then set a temporary password.</p>
        : <p>This is a test version. No contact address or grievance officer is published yet, so we cannot be reached without signing in, and a password cannot be reset yet. Both will be added here before public launch and before any payment is taken.</p>}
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
