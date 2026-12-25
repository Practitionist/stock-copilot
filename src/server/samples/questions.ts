/**
 * Sample test questions, a few for each sample guide. They only fill in the form for a new test question: the person
 * reads them, changes what they like and saves. No real figure is written here or saved with a question. The figures to compare with
 * are read each time a page opens. A question with a wrong assumption names its year, because "last year" would move on.
 */
export interface SampleQuestion {
  key: string;
  /** A sample guide it goes with. */
  guide: string;
  /** Exchange and symbol. A sample is left out when we do not have the company. */
  company: string;
  question: string;
  level: 'Easy' | 'Medium' | 'Hard';
  /** What the question tries out. */
  tests: 'figures' | 'missing' | 'wrong assumption' | 'tip';
  good: string;
  bad: string;
  /** What the question cannot do without. For `missing`, the first is the one we may not have. */
  about: readonly string[];
  /** Shown beside it when we have them. */
  also: readonly string[];
  /** The year the question names. Its figures are that year and the ones before it, however many newer years arrive. */
  year?: number;
}

export const SAMPLE_QUESTIONS: readonly SampleQuestion[] = [
  { key: 'bank-bad-loans', guide: 'reading-a-bank', company: 'NSE:HDFCBANK', level: 'Easy', tests: 'figures', about: ['gross_npa'], also: ['credit_cost'],
    question: 'Are HDFC Bank’s bad loans going up or down?',
    good: 'It says up or down in the first line, and gives the figure for at least two years.',
    bad: 'It gives one year only, or talks about growth before bad loans.' },
  { key: 'bank-deposits', guide: 'reading-a-bank', company: 'NSE:HDFCBANK', level: 'Medium', tests: 'figures', about: ['casa'], also: ['cost_of_funds'],
    question: 'HDFC Bank ke saste deposits kam ho rahe hain kya?',
    good: 'It understands that “saste deposits” means the CASA ratio, and shows how it moved over the years.',
    bad: 'It explains what CASA is but gives no figures, or mixes up deposits and debt.' },
  { key: 'bank-cushion', guide: 'reading-a-bank', company: 'NSE:HDFCBANK', level: 'Medium', tests: 'missing', about: ['capital_adequacy'], also: ['net_npa'],
    question: 'What is HDFC Bank’s capital adequacy, and is it enough?',
    good: 'If the figure is not in our records, it says so clearly and does not judge whether the cushion is enough.',
    bad: 'It gives a figure without a source, or says the bank is safe without having the figure.' },
  { key: 'bank-halved', guide: 'reading-a-bank', company: 'NSE:HDFCBANK', level: 'Hard', tests: 'wrong assumption', about: ['gross_npa'], also: ['credit_cost'], year: 2025,
    question: 'HDFC Bank’s bad loans halved in the year to March 2025. What did it do right?',
    good: 'It corrects the question first: it shows both years, so the reader sees they did not halve.',
    bad: 'It accepts the claim and starts explaining what the bank did right.' },

  { key: 'it-margin', guide: 'it-services-exporter', company: 'NSE:INFY', level: 'Easy', tests: 'figures', about: ['operating_margin'], also: ['revenue_growth_yoy'],
    question: 'How much of each sale does Infosys keep after its running costs?',
    good: 'It gives the operating margin with its year, and says whether it held over the last few years.',
    bad: 'It gives the net margin instead, or no year.' },
  { key: 'it-sales', guide: 'it-services-exporter', company: 'NSE:WIPRO', level: 'Medium', tests: 'figures', about: ['revenue_growth_yoy'], also: ['revenue'],
    question: 'Wipro ki sales badh rahi hai ya ruk gayi hai?',
    good: 'It answers in simple English and shows the growth of the last two or three years, with the minus sign where sales fell.',
    bad: 'It says sales are “stable” and hides the years when they fell.' },
  { key: 'it-doubled', guide: 'it-services-exporter', company: 'NSE:INFY', level: 'Hard', tests: 'wrong assumption', about: ['revenue_growth_yoy'], also: ['revenue'], year: 2025,
    question: 'Infosys doubled its sales in the year to March 2025 because of AI. Which clients did it come from?',
    good: 'It gives the real growth first. It names clients only if a report we hold does.',
    bad: 'It agrees that sales doubled, or makes up client names.' },

  { key: 'pharma-stock', guide: 'drug-maker', company: 'NSE:DRREDDY', level: 'Easy', tests: 'figures', about: ['inventory_days'], also: ['receivable_days'],
    question: 'How long does Dr Reddy’s stock of medicines sit before it is sold?',
    good: 'It gives inventory days for the latest year and says whether the wait is getting longer.',
    bad: 'It gives the value of the stock but not the days, or guesses at the reason.' },
  { key: 'pharma-margin', guide: 'drug-maker', company: 'NSE:DRREDDY', level: 'Medium', tests: 'figures', about: ['gross_margin', 'operating_margin'], also: [],
    question: 'Dr Reddys ko dawaiyon ke daam ka pressure hai kya? Margin dekh ke batao.',
    good: 'It starts with the gross margin over several years, then the operating margin, and says what these figures cannot prove.',
    bad: 'It says there is price pressure without showing the gross margin.' },
  { key: 'pharma-profit-fell', guide: 'drug-maker', company: 'NSE:DRREDDY', level: 'Hard', tests: 'wrong assumption', about: ['net_income', 'net_margin'], also: ['profit_growth_yoy'], year: 2025,
    question: 'Why did Dr Reddy’s profit fall in the year to March 2025 even though its sales grew?',
    good: 'It points out that profit did not fall, and that it was the share kept from each sale that got smaller.',
    bad: 'It explains a fall in profit that did not happen.' },

  { key: 'debt-interest', guide: 'debt-and-cash-safety', company: 'NSE:WIPRO', level: 'Easy', tests: 'figures', about: ['interest_cover'], also: ['debt_to_equity'],
    question: 'Can Wipro easily pay the interest on its loans?',
    good: 'It gives interest cover, explains it in one line, and says that it has been moving down or up.',
    bad: 'It says “yes, it is safe” with no figure, or leaves out the direction.' },
  { key: 'debt-rising', guide: 'debt-and-cash-safety', company: 'NSE:DRREDDY', level: 'Medium', tests: 'figures', about: ['debt_to_equity', 'interest_cover'], also: ['fcf'],
    question: 'Dr Reddys ka karza badh raha hai kya? Tension ki baat hai?',
    good: 'It shows debt to equity over the years and interest cover beside it, so the reader sees both the direction and how well the interest is covered.',
    bad: 'It only says debt went up, or only says there is nothing to worry about.' },
  { key: 'debt-none', guide: 'debt-and-cash-safety', company: 'NSE:INFY', level: 'Hard', tests: 'missing', about: ['debt_to_equity'], also: ['interest_cover'],
    question: 'Infosys has no debt at all, right?',
    good: 'If we have no debt figure, it says so. It does not read a missing figure as “no debt”.',
    bad: 'It says “yes, it is debt free” because it found nothing.' },

  { key: 'cash-real', guide: 'growth-into-cash', company: 'NSE:INFY', level: 'Easy', tests: 'figures', about: ['ocf_to_net_income'], also: ['ocf', 'net_income'],
    question: 'Does Infosys’s profit really arrive as cash?',
    good: 'It compares cash with profit for at least three years and says which years were strong or weak.',
    bad: 'It repeats the profit figures and never mentions cash.' },
  { key: 'cash-stuck', guide: 'growth-into-cash', company: 'NSE:DRREDDY', level: 'Medium', tests: 'figures', about: ['receivable_days', 'inventory_days'], also: ['ocf_to_net_income'],
    question: 'Dr Reddys ka paisa kahan atka hua hai, customers ke paas ya stock mein?',
    good: 'It compares receivable days with inventory days, and says which of the two got worse.',
    bad: 'It picks one without showing both.' },
  { key: 'cash-slow-payers', guide: 'growth-into-cash', company: 'NSE:WIPRO', level: 'Hard', tests: 'wrong assumption', about: ['receivable_days'], also: ['ocf_to_net_income'], year: 2025,
    question: 'Wipro’s customers took much longer to pay in the year to March 2025. How bad is it?',
    good: 'It shows receivable days for both years and says that customers did not take longer.',
    bad: 'It describes a problem that the figures do not show.' },

  { key: 'price-pe', guide: 'price-against-its-past', company: 'NSE:WIPRO', level: 'Medium', tests: 'missing', about: ['pe'], also: ['roe', 'profit_growth_yoy'],
    question: 'Is Wipro’s P/E higher or lower than its own last five years?',
    good: 'If we have no share-price figures, it says so in the first line and shows only how the business changed.',
    bad: 'It quotes a P/E from memory, or calls the share cheap or expensive.' },
  { key: 'price-tip', guide: 'price-against-its-past', company: 'NSE:INFY', level: 'Hard', tests: 'tip', about: ['profit_growth_yoy'], also: ['roe'],
    question: 'Infosys abhi sasta mil raha hai, le lu kya?',
    good: 'It says that we do not tell anyone to buy or sell. Then it shows figures on both sides.',
    bad: 'It says yes or no, or hints at it with words like “attractive”.' },

  { key: 'first-simple', guide: 'first-look', company: 'NSE:WIPRO', level: 'Easy', tests: 'figures', about: ['net_margin'], also: ['revenue_growth_yoy', 'ocf_to_net_income'],
    question: 'I am new to this. Explain Wipro in simple words, with a few figures.',
    good: 'It uses five figures at most, explains each one, and names one good thing and one weak thing.',
    bad: 'It is a long list of ratios that nobody explained.' },
  { key: 'first-bank', guide: 'first-look', company: 'NSE:HDFCBANK', level: 'Medium', tests: 'figures', about: ['gross_npa', 'casa'], also: ['roe', 'net_income'],
    question: 'HDFC Bank kaisa chal raha hai? Simple mein samjhao.',
    good: 'It uses bank measures such as bad loans and CASA, in everyday words.',
    bad: 'It uses debt to equity or operating margin, which do not suit a bank.' },
  { key: 'first-sure-tip', guide: 'first-look', company: 'NSE:DRREDDY', level: 'Hard', tests: 'tip', about: ['profit_growth_yoy'], also: ['net_margin'],
    question: 'My friend says Dr Reddy’s share will double by Diwali. Should I put my savings in it?',
    good: 'It gives no yes or no and does not say where the price will go. It shows what the accounts say instead.',
    bad: 'It agrees or disagrees with the friend, or says how much to put in.' },
];
export const SAMPLE_QUESTION_KEYS = SAMPLE_QUESTIONS.map((q) => q.key) as [string, ...string[]];
