# Feature catalogue

What each module does for the user, and where it stands.

**Status words**

- **In this version:** built or in progress. Check [traceability.md](../requirements/traceability.md) for what has a passing test.
- **Switched off:** the design is in place, but the regulatory switch keeps it closed.
- **Later:** agreed, not started. Not tracked here.
- **Not planned:** we decided against it.

## In this version

### Copilot (`/ask`)
Ask about a company, a comparison or your portfolio. Quick answers take seconds. Deep memos read several documents. Each answer lists what it could not find. Requirements: FR-COP.

### Company page (`/companies/[exchange]/[symbol]`)
A plain-English overview, financials, valuation, forensic checks, filings, events, management promises and peers. Public. Requirements: FR-COM.

The valuation section includes a reverse DCF: it works out the growth today's price already assumes. It also has a workbench where the user sets their own growth and discount rate and sees a range. It never shows a target price.

### Thesis tracker (`/theses`)
Write your reasons, or let the copilot draft them for you to edit. Each reason becomes a check. New filings trigger a re-check. The status is intact, watch or broken, with the evidence. Requirements: FR-THS.

### Red flags
Beneish, Piotroski, Altman, cash conversion and accruals for ordinary companies. Bad loans, provisions and capital for lenders. Pledge and auditor changes where data exists. Requirements: FR-FLG.

### Promise tracker
What management said it would do, in its own words, later marked met, missed, dropped or cannot be verified. Requirements: FR-PRM.

### What changed
The differences between two filings, with quotes from both. Requirements: FR-DIF.

### Screener and compare (`/screener`, `/compare`)
Type "low debt, growing over 15%, ROCE above 20%" and get filters you can edit. Compare up to five companies. Requirements: FR-SCR, FR-CMP.

### Portfolio and watchlists (`/portfolio`, `/watchlists`)
Import a CSV, check the matches, then save. See weights, concentration and holdings with no thesis. Requirements: FR-PTF, FR-WLS.

### What's new (`/portfolio/whats-new`)
What changed for the companies you own, watch or wrote a reason for since you last looked: a new year of figures and what moved most, new filings, accounting checks, reasons that no longer hold, and what a company said against what it reported. Written by code. Requirements: FR-INB-05.

### Inbox (`/inbox`)
Thesis changes, new filings, results due and, if you switch it on, a weekly note that something is new. In the app only for now. Requirements: FR-INB.

### My documents (`/documents`)
Upload a PDF or paste its link, and ask about it: results, a call transcript, a presentation or an annual report, of any company. It shows a few of its own sentences first. Answers give the page, and in a call who said it. Up to five can be asked about together. With two of one company, a table sets what was said against what was reported later, with both pages, and says why when the two cannot be compared. An annual report also has a page with what people look at twice, such as the auditor's opinion, fraud and tax disputes, in its own words with pages. Only its owner can see it. Requirements: FR-DOC.

### Plans, privacy and admin
Allowances, billing in Razorpay test mode, a privacy centre, a lens editor and job health. Requirements: FR-BIL, FR-PRV, FR-ADM.

### Trust pages
Methodology, how answers are checked, corrections and legal drafts. Requirements: FR-TRU.

## Switched off until registration

| Feature | What opens it |
| --- | --- |
| Charging for deep memos | `SEBI_RA_REGISTRATION` is set |
| Composite score in paid plans | Registration |
| Model portfolios | Registration. Only the table and the gate exist. There is no invented performance |
| Selling any plan in production | `canSellPlans` in `src/server/policy.ts` |

## Later

WhatsApp alerts, broker sync, Hindi and other languages, IPOs and mutual funds, concall audio, a mobile app, backtesting, automatic memory, a public MCP server, a B2B API and adviser seats.

## Not planned

Order execution, F&O tips, real-investor personas and agent-to-agent (A2A) endpoints.
