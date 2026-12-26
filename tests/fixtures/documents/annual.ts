/** A made-up annual report of a made-up company, in the shape of real ones. Every sentence is written for the tests. */
const filler = (n: number) => Array.from({ length: n }, (_, i) => [`More about the year at Example Pumps, part ${i + 1}.`, 'The company makes pumps for farms and homes and sells them through dealers in many towns of India.']);
const auditor = (basis: 'Standalone' | 'Consolidated', year: number, extra: string[]) => [
  'Independent Auditor’s Report', 'To the Members of Example Pumps Limited', `Report on the Audit of the ${basis} Financial Statements`, 'Opinion',
  `We have audited the accompanying ${basis} Financial Statements of Example Pumps Limited, which comprise the Balance Sheet as at March 31, ${year}.`,
  `In our opinion the ${basis} Financial Statements give a true and fair view in conformity with the accounting principles generally accepted in India.`, ...extra,
  'Key audit matters are those matters that, in our professional judgment, were of most significance in our audit.',
  'The risk of not detecting a material misstatement resulting from fraud is higher than for one resulting from error.',
  'If we conclude that a material uncertainty exists, we are required to draw attention in our auditor’s report to the related disclosures.',
  `In our opinion the Company has adequate internal financial controls with reference to ${basis} Financial Statements and they were operating effectively.`,
];
const caro = (fraud: string) => ['Annexure B to the Independent Auditor’s Report under the Order', '(iii) The Company has not granted any loans, secured or unsecured, to companies, firms or other parties during the year.', '(vii) (a) There were no undisputed amounts payable in respect of income tax or other statutory dues in arrears for more than six months.', '(b) Details of statutory dues which have not been deposited on account of disputes are given below:', '(ix) The Company has not defaulted in the repayment of loans to any lender.', fraud, '(xviii) There has been no resignation of the statutory auditors during the year, and the auditor has considered the explanations given to us.'];
const report = (year: number, o: { group: string[]; board: string[]; fraud: string; notes: string[] }): string[][] => [
  ['Example Pumps Limited', `Annual Report ${year - 1}-${String(year).slice(2)}`], ...filler(20), ['Board’s Report', ...o.board], ...filler(12),
  auditor('Standalone', year, ['We draw attention to Note 41 of the financial statements, which describes a fire at the Hosur plant.', 'Our opinion is not modified in respect of this matter.']), caro(o.fraud), ...filler(10), ['Notes to the accounts', ...o.notes], ...filler(8),
  auditor('Consolidated', year, o.group), ...filler(10),
];
/** The newer year: a group company with a qualified opinion, a fraud, and a finance chief who left. */
export const ANNUAL: string[][] = report(2026, {
  board: ['Mr. Ravi Menon resigned as Chief Financial Officer of the Company with effect from January 12, 2026.', 'The Auditor’s Report does not contain any qualifications, reservations or adverse remarks.', 'All related party transactions were in the ordinary course of business and at arm’s length.', 'There were 2 instances of fraud by employees during the year, and the amount involved was ₹3 crore.'],
  group: ['We draw attention to Note 12, which refers to the qualified opinion issued by the auditor of Sample Valves, a subsidiary.', 'Our opinion is not modified in respect of this matter.'],
  fraud: '(xi) The matters of fraud are described in the report of the Board, and clause 3 of the Order was considered by the auditor in the audit.',
  notes: ['(₹ in millions, except share data, unless otherwise stated)', 'Claims against the Company not acknowledged as debts amounted to ₹ 4,200 as at March 31, 2026.', 'Income tax demands of ₹18 crore are under appeal before the tribunal.', 'The figures of the previous year have been restated because Sample Valves was merged into the group.'],
});
/** The year before: none of that. */
export const ANNUAL_BEFORE: string[][] = report(2025, {
  board: ['None of the Directors and Key Managerial Personnel of the Company resigned during the year.', 'The Auditor’s Report does not contain any qualifications, reservations or adverse remarks.', 'All related party transactions were in the ordinary course of business and at arm’s length.'],
  group: ['There are no qualifications or adverse remarks in the CARO reports of the companies of the group.'], fraud: '(xi) No fraud by the Company and no material fraud on the Company has been noticed or reported during the year, as the auditor was told.', notes: ['Claims against the Company not acknowledged as debts amounted to ₹39 crore as at March 31, 2025.'],
});
