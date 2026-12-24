/** A made-up balance sheet in crore, only to show how a report is read. No company reports these figures, and a test adds them up. */
export const EXAMPLE_PAGE = {
  assets: 1840, equity: 1120, liabilities: 720,
  lines: [
    { part: 'assets', label: 'Property, plant and equipment', value: 960 },
    { part: 'assets', label: 'Inventories', value: 310 },
    { part: 'assets', label: 'Trade receivables', value: 385 },
    { part: 'assets', label: 'Cash and bank balances', value: 185 },
    { part: 'equity', label: 'Equity share capital', value: 40 },
    { part: 'equity', label: 'Other equity', value: 1080 },
    { part: 'liabilities', label: 'Borrowings', value: 430 },
    { part: 'liabilities', label: 'Trade payables', value: 290 },
  ],
} as const;
