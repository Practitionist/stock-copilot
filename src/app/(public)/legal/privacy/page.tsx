import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '@/components/public/legal-page';
import { Table, TBody, Td, Th, THead, Tr } from '@/components/ui/table';

export const metadata: Metadata = { title: 'Privacy notice' };

const DATA = [
  ['Account', 'Name, email, password (stored only as a hash), sign-in sessions', 'To sign you in and keep the account safe'],
  ['Research', 'Questions, answers, boards, theses, watchlists, saved screens, preferences', 'To provide the features you use'],
  ['Portfolio', 'Holdings you type or import', 'To show totals and link holdings to theses'],
  ['Documents', 'Files you upload, links you give us, the text read from them, and the figures you confirm from an annual report', 'To answer questions about them and draw charts for you'],
  ['Payments', 'Plan, amount, payment reference. Card and bank details stay with the payment provider', 'To give access and keep financial records'],
  ['Technical', 'Request logs, errors, usage counts, IP address for rate limits', 'To run, secure and fix the service'],
];
const PROCESSORS = [
  ['Vercel', 'Hosting'], ['Neon', 'Database and file storage, in Singapore'], ['Vercel AI Gateway and AI model providers (Anthropic, Google, OpenAI)', 'Writing answers and indexing text'],
  ['Sentry', 'Error monitoring'], ['Langfuse', 'AI quality monitoring: identifiers and measures, not your questions or holdings'],
  ['Razorpay', 'Payments'], ['Resend', 'Email, once email is switched on'], ['Google', 'Sign-in, if you choose it'],
];

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy notice">
      <p>This notice explains what personal data we process, why, and your rights under India&rsquo;s Digital Personal Data Protection Act, 2023.</p>
      <h2>What we process</h2>
      <Table stack caption="Personal data and why we use it" hideCaption>
        <THead><Tr><Th>Kind</Th><Th>What</Th><Th>Why</Th></Tr></THead>
        <TBody>{DATA.map(([kind, what, why]) => <Tr key={kind}><Th scope="row">{kind}</Th><Td label="What">{what}</Td><Td label="Why">{why}</Td></Tr>)}</TBody>
      </Table>
      <p>We rely on the consent you give at sign-up and on uses the law permits, such as keeping records it requires. We do not sell personal data or show advertising. We do not build a profile of your habits.</p>
      <h2>Boards you share</h2>
      <p>If you switch on a link for a board, anyone who has the link can see a copy of that board until you switch it off or it ends. The copy leaves out your name, your chat, your own notes, your documents and anything based on your holdings. People can copy or print what they see.</p>
      <h2>AI processing</h2>
      <p>To answer a question, the question and the relevant passages and figures are sent to AI model providers. Holdings are included only when you ask about your portfolio. When we read an annual report you added, the names of rows we do not recognise may be sent too, never the figures beside them.</p>
      <h2>Who processes data for us</h2>
      <Table stack caption="Processors" hideCaption>
        <THead><Tr><Th>Processor</Th><Th>For</Th></Tr></THead>
        <TBody>{PROCESSORS.map(([who, what]) => <Tr key={who}><Th scope="row">{who}</Th><Td label="For">{what}</Td></Tr>)}</TBody>
      </Table>
      <p>Your account, your research and the files you upload are stored in Singapore, outside India. Some of the other processors also handle data outside India.</p>
      <h2>How long we keep it</h2>
      <ul>
        <li>Your account content is kept until you delete it or your account.</li>
        <li>Processing logs are kept for at least one year, as the data protection rules require.</li>
        <li>Payment records are kept for as long as tax and accounting law requires, without a link to your deleted account.</li>
        <li>If we register as a research analyst, SEBI requires some records to be kept for five years. This notice will change before that applies.</li>
      </ul>
      <h2>Your rights</h2>
      <p>In the <Link href="/settings/privacy">privacy centre</Link> you can see a summary of your data, download it, correct it, delete it, withdraw consent, nominate someone to act for you and raise a grievance. Withdrawing AI processing consent stops AI answers but not the rest of your account. If our response does not resolve a grievance, you may complain to the Data Protection Board of India.</p>
      <h2>Children</h2>
      <p>The service is not for anyone under 18.</p>
      <h2>Cookies</h2>
      <p>We use only cookies the site needs: to sign you in, to protect the account, to remember how you divided the screen between chat and board, to know for up to a minute that a question you just sent is on its way, and to keep a question you typed before signing in. That last one is deleted when you ask, or after an hour. Your theme choice is stored in your browser.</p>
      <p>Price charts come from TradingView. Nothing is sent to it until you press &ldquo;Show price chart&rdquo;. Then your browser connects to TradingView directly, so it sees your IP address and may set its own cookies.</p>
    </LegalPage>
  );
}
