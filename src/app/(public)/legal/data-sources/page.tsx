import type { Metadata } from 'next';
import { LegalPage } from '@/components/public/legal-page';

export const metadata: Metadata = { title: 'Data sources' };

export default function DataSourcesPage() {
  return (
    <LegalPage title="Data sources">
      <p>Each figure shows its source and date. We show only data we are allowed to show.</p>
      <h2>In use</h2>
      <ul>
        <li><strong>US company filings and statements:</strong> the Securities and Exchange Commission&rsquo;s EDGAR system, which is public. We are not affiliated with or endorsed by the SEC.</li>
        <li><strong>A few Indian companies:</strong> for Wipro and HDFC Bank we use the yearly accounts printed in the annual reports on their own websites: the whole group, under Indian accounting rules. We copy the figures, not the reports, and each one links to the page it stands on. Infosys and Dr. Reddy&rsquo;s also file annual reports in the United States (Form 20-F), and we use those. They follow international accounting rules, so they can differ from the accounts published in India.</li>
        <li><strong>Private sector banks:</strong> bad loans, net interest margin, capital and other ratios that HDFC Bank, Axis Bank, Kotak Mahindra Bank, IndusInd Bank, IDFC FIRST Bank and RBL Bank print in the annual reports on their own websites, and that ICICI Bank gives in its results announcements. They follow the rules of the Reserve Bank of India and are for the bank alone. We copy the figures, not the reports, and each one links to the page it stands on.</li>
        <li><strong>Price charts:</strong> supplied by TradingView, and loaded only when you ask for one. We do not use those prices in our own figures.</li>
        <li><strong>Your uploads:</strong> documents you add yourself. From an Indian company&rsquo;s annual report we can also take the printed figures, once you have confirmed them. They are used only for your account and are never shown on a shared board.</li>
      </ul>
      <h2>Not yet available</h2>
      <p>We do not yet hold a licence for Indian share prices, or for the accounts of other Indian companies. Until we do, those figures show as &ldquo;Not available&rdquo;. We do not copy data from the NSE, BSE or Yahoo websites.</p>
      <h2>Prices and calculations</h2>
      <p>Where prices are shown they are end-of-day or delayed. Calculated figures are our own, from the formulas listed in the methodology, and are not endorsed by the source of the inputs.</p>
      <p>Company names and trademarks belong to their owners.</p>
    </LegalPage>
  );
}
