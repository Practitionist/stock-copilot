import type { Metadata } from 'next';
import { BRAND } from '@/lib/brand';
import Link from 'next/link';
import { LegalPage } from '@/components/public/legal-page';

export const metadata: Metadata = { title: 'Terms of use' };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use">
      <h2>What the service is</h2>
      <p>{BRAND.name} is a research and education tool. It gathers information about listed companies, calculates figures, writes explanations with AI and checks your own written reasons against new information. It does not give investment advice or recommendations. See the <Link href="/legal/disclaimer">disclaimer</Link>.</p>
      <h2>Your account</h2>
      <ul>
        <li>You must be at least 18.</li>
        <li>Give accurate details and keep your password to yourself. Tell us if you think someone else has used your account.</li>
        <li>One person per account.</li>
      </ul>
      <h2>Acceptable use</h2>
      <ul>
        <li>Do not copy data in bulk, resell it, or publish it as your own. Sources have their own licence terms.</li>
        <li>Do not use the service to give others investment advice or to promote a security.</li>
        <li>Do not upload documents you have no right to use, or try to get round limits or access other people&rsquo;s data.</li>
      </ul>
      <h2>Your content</h2>
      <p>Your theses, notes and uploads remain yours. You allow us to store and process them only to run the service for you. Uploaded documents are visible to you only.</p>
      <h2>Plans and payment</h2>
      <p>Plans, allowances, cancellation and refunds are described on the <Link href="/pricing">pricing page</Link>. No plan is sold for longer than a year.</p>
      <h2>Availability and liability</h2>
      <p>Figures and explanations can be wrong, late or missing. Check the source before relying on anything. The limits of our liability will be set out here after legal review; nothing in these terms removes rights the law gives you.</p>
      <h2>Changes and ending</h2>
      <p>We will tell you about material changes to these terms. You can delete your account at any time from the privacy centre. We may suspend an account that breaks these terms.</p>
    </LegalPage>
  );
}
