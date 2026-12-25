# How the business person, the operator and customers work together

Three roles, one loop. The screens say "guide" where the code says `lens`.

| Role in the code | Who it is | Does | Cannot |
| --- | --- | --- | --- |
| `business_admin` | Knows the business, need not be technical | Writes guides and test questions, judges the answers, looks after customers, plans and corrections | Change the core AI rules, open technical records |
| `staff_engineer` | Runs the system | Reads the test results, AI runs, jobs, errors and system health, then fixes prompts, data and code | Change guides, test questions or verdicts, or read what customers ask |
| `investor` | The customer | Asks, chooses a guide, builds boards, uploads reports | Open any admin screen |

New to this as the business person? Start with [your first 30 minutes](first-30-minutes.md).

Both staff roles must turn on two-factor sign-in first. Until then the account works like a customer's.

## The loop

1. **Guide.** The business person writes a guide in `/admin/lenses`: what to look at first, in plain English. Saving makes a new version. Customers do not see it yet.
2. **Test.** In `/admin/test-questions` they write a question a customer might ask, choose a real company and the guide, and say what a good answer must cover. Then they run it.
3. **Judge.** They read the answer with its sources and mark it **Good** or **Needs work**. "Needs work" needs a note.
4. **Fix.** The operator reads the note in `/admin/test-results` and opens the AI run for its steps, time and cost. If the guide is at fault, the business person saves a new version. If the prompt, the data or the code is at fault, the operator fixes it.
5. **Run again.** "Run all" asks every question again. New answers wait for a verdict, and the verdict before stays in view, so an answer that got worse stands out.
6. **Live.** When nothing got worse, the business person checks the version and makes it live. Customers can now choose it beside the question box. Taking it offline, or going back to an earlier version, is one step. A guide that is not live can be deleted.

## Samples to start from

Both screens offer samples, so nobody starts from an empty page. A sample guide becomes an ordinary draft. A sample question only fills in the form, and is saved like any other. Our own figures are shown beside it, read again each time and never saved with it. Nothing goes live by itself, and customers never see the samples. Choosing a sample guide a second time opens the one already there. The texts are in `src/server/samples`.

## What a test run does

- It follows the path of a customer's quick answer: the same policy, tools, checks and company data. It uses the newest version of the guide, live or not.
- It makes no conversation, no board and no usage charge. The board is left out, so judge the words here and boards in the app.
- It counts towards the site's daily AI budget. At the limit it stops, and earlier answers and verdicts stay.
- "Run all" sends one request per question from the open page. Closing the page stops it after the question in progress.
- Without AI set up, the answer is the figures and passages a customer would get.

## Who sees which words

Test questions are written by staff and hold no customer data, so staff may read question and answer. What customers ask stays hidden from staff everywhere, also in AI runs.

A test question holds no person's id. Who wrote, ran, judged or deleted it is in the change log.
