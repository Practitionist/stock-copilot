/**
 * Sample guides a business admin can start from. Each becomes an ordinary draft when chosen; none is ever live by itself.
 * To add one, add it here: the tests hold every sample to the same rules as a guide written by hand.
 */
export interface SampleGuide {
  /** See `sampleSlug`. */
  key: string;
  title: string;
  /** When to use it. Customers see this line if the guide goes live. */
  description: string;
  body: string;
  /** Every measure the text relies on. The tests check that we can compute each of them. */
  measures: readonly string[];
}

export const SAMPLE_GUIDES: readonly SampleGuide[] = [
  {
    key: 'reading-a-bank',
    title: 'Reading a bank',
    description: 'For any bank. Are its loans being repaid, and is its money cheap and steady?',
    measures: ['gross_npa', 'credit_cost', 'casa', 'cost_of_funds', 'roa', 'roe', 'net_npa', 'nim', 'capital_adequacy'],
    body: `Start with bad loans. Compare gross bad loans over the last three years and say plainly whether they went up or down.

Then look at credit cost, which is what the bank sets aside for loans that go wrong. If it rises while bad loans look flat, point that out.

Next, look at where the bank gets its money. A high CASA ratio means more of its deposits are cheap ones. Say whether that share is growing or shrinking, and what happened to the cost of funds.

Only then look at profit. Use return on assets first and return on equity second.

Leave growth for last. Fast growth in a bank tells us little until we know the loans are being repaid.

Net bad loans, net interest margin and capital adequacy matter a lot for a bank. If any of these is missing, name it.

Leave out debt to equity, operating margin and cash flow. They do not mean much for a bank.`,
  },
  {
    key: 'it-services-exporter',
    title: 'IT services exporter',
    description: 'For a company that sells software services abroad. Is demand growing, and is the margin holding?',
    measures: ['revenue', 'revenue_growth_yoy', 'operating_margin', 'receivable_days', 'ocf_to_net_income', 'roce'],
    body: `Start with sales growth, year by year, for the last three to five years. Say whether growth is picking up, steady or slowing.

Say which currency the accounts are in. Some of these companies report in dollars and some in rupees, so never put the two side by side as if they were the same.

Then look at the operating margin. Salaries are the main cost in this business, so see whether the margin held in the years when sales slowed down.

Next, look at receivable days. If clients are taking longer to pay, say by how many days.

Then check whether profit is arriving as cash, and finish with ROCE.

If a report we hold talks about large clients, new deals or staff leaving, quote it with its source. If we hold nothing on these, say so in one line.`,
  },
  {
    key: 'drug-maker',
    title: 'Drug maker',
    description: 'For a company that makes medicines. Are prices holding, and is stock piling up?',
    measures: ['gross_margin', 'inventory_days', 'receivable_days', 'operating_margin', 'debt_to_equity'],
    body: `Start with the gross margin over the last three to five years. When medicine prices are under pressure, it often shows here first.

Then look at inventory days. Medicines have an expiry date, so stock that sits longer each year deserves a mention.

Next, look at receivable days, to see whether distributors are taking longer to pay.

Then look at the operating margin. If the gross margin held but the operating margin fell, say that the extra cost came after the factory, for example in selling or research. Name the exact cost only if a report we hold does.

Finish with debt to equity, and say whether borrowing went up.

If a report we hold mentions a factory inspection, a price cut or a patent ending, quote it with its source. If we hold nothing on these, say so. They matter in this business.`,
  },
  {
    key: 'debt-and-cash-safety',
    title: 'Debt and cash safety',
    description: 'For any company except a bank or lender. Could it pay its bills in a bad year?',
    measures: ['debt_to_equity', 'interest_cover', 'current_ratio', 'ocf', 'fcf', 'altman_z'],
    body: `Read this company the way a careful lender would.

Start with debt to equity for the last five years. Say whether the company is borrowing more or less than before.

Then look at interest cover, which shows how many times profit could pay the interest. A falling number matters even when it is still high.

Next, look at the current ratio, to see whether the bills due soon are covered.

Then look at cash from operations and free cash flow. Debt is repaid with cash, not with profit on paper. Point out any year when free cash flow was negative.

Finish with the Altman score, and explain in one simple sentence what it means.

If we have no figure for debt, say that it is missing. A missing figure does not mean there is no debt.

This guide does not suit banks and other lenders. If the company is one, say so at the start.`,
  },
  {
    key: 'growth-into-cash',
    title: 'Is growth turning into cash?',
    description: 'For a company that is growing. Is the money really coming in, or is it stuck with customers and in stock?',
    measures: ['revenue_growth_yoy', 'profit_growth_yoy', 'ocf', 'ocf_to_net_income', 'receivable_days', 'inventory_days', 'fcf'],
    body: `Put three things next to each other for at least three years: sales growth, profit growth and cash from operations. Say whether all three move together.

Then compare cash with profit. When cash stays below profit for several years, say so early in the answer.

Next, find out where the cash is stuck. Look at receivable days for money that customers owe, and at inventory days for goods that are not sold yet. Say which of the two changed more.

Then look at free cash flow, which is what is left after the company has paid for new factories and machines.

Be fair. One weak year can have an ordinary reason, so do not call it a pattern until it has happened for two or three years.

If a year is missing, say which one.`,
  },
  {
    key: 'price-against-its-past',
    title: 'Price against its own past',
    description: 'To see how the share price compares with profit now and in earlier years. It needs share prices to be loaded.',
    measures: ['pe', 'pb', 'profit_growth_yoy', 'roe', 'roce'],
    body: `Compare the company only with its own past, not with other companies.

Start with P/E. Show today's figure beside the earlier years we have, and say whether it is higher or lower than usual for this company. For a bank, use P/B first.

A P/E can change because the price moved or because the profit moved. Say which one it was, if our figures show it.

Then look at the business over the same years: profit growth, ROE and ROCE. Say whether the business itself got better or worse while the P/E changed.

If we have no share-price figures, say that in the first line. Then show only how the business changed, and do not say anything about the price.

Stop at the comparison. Do not say what the price ought to be or where it may go.`,
  },
  {
    key: 'first-look',
    title: 'First look for beginners',
    description: 'For someone new to investing. The company in everyday words, with a few figures that matter.',
    measures: ['revenue_growth_yoy', 'net_margin', 'ocf_to_net_income', 'debt_to_equity', 'roe', 'gross_npa', 'casa'],
    body: `Write for someone reading about a company for the first time. Use short sentences and everyday words.

Use five figures at most: how fast sales are growing, how much of each sale is kept as profit, whether profit arrives as cash, how much the company borrows, and return on equity.

For a bank, use bad loans and the CASA ratio in place of cash and borrowing.

Explain each figure the first time, in one short line. For example, a net margin of 10% means that 10 rupees are kept from every 100 rupees of sales.

Then give three things: one that went well, one that got worse, and one question the reader could look into next.

If something is missing, say so in simple words. It is fine to have fewer figures.`,
  },
];
/** Short names nobody can give by hand, so a guide with one was made from that sample, whatever it says now. */
export const SAMPLE_SLUG = 'sample-';
export const sampleSlug = (key: string) => `${SAMPLE_SLUG}${key}`;
export const SAMPLE_GUIDE_KEYS = SAMPLE_GUIDES.map((g) => g.key) as [string, ...string[]];
