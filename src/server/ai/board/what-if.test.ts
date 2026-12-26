import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Fact } from '../validation/factsheet.ts';
import { BANK, EXAMPLE, fakeDeps, INSTRUMENTS } from '../testing/fixtures.ts';
import { memoryBoard } from '../testing/memory-board.ts';
import { BoardDesk } from './desk.ts';
import { asksWhatIf, assumedIn, readWhatIf, whatIfProblem } from './what-if.ts';
import { drawWhatIf, runCommand } from './without-ai.ts';

const read = (text: string, editing = false) => { const r = readWhatIf(text, { editing }); return r?.kind === 'whatIf' ? r.value : r; };

describe('reading a what-if', () => {
  it('takes the company, the assumptions and the years from the words', () => {
    const cases: [string, object][] = [
      ['What if Infosys margins fall to 18%?', { company: 'Infosys', changes: [{ topic: 'margin', to: 18 }], years: null }],
      ['if Wipro grows 12% a year for 3 years', { company: 'Wipro', changes: [{ topic: 'growth', to: 12 }], years: 3 }],
      ['What happens if Infosys’s operating margin drops to 18.5 per cent over the next five years?', { company: 'Infosys', changes: [{ topic: 'operatingMargin', to: 18.5 }], years: 5 }],
      ['what if margins fall by 3 points', { company: null, changes: [{ topic: 'margin', by: -3 }], years: null }],
      ['what if its margin is 2 percentage points higher?', { company: null, changes: [{ topic: 'margin', by: 2 }], years: null }],
      ['Suppose Wipro sales shrink 5% a year and capex rises to 4% of revenue for two years', { company: 'Wipro', changes: [{ topic: 'revenueGrowth', to: -5 }, { topic: 'capex', to: 4 }], years: 2 }],
      ['what if HDFC Bank loan growth slows to 8%, credit costs rise to 1.5% and cost to income is 45%?', { company: 'HDFC Bank', changes: [{ topic: 'loanGrowth', to: 8 }, { topic: 'creditCost', to: 1.5 }, { topic: 'costToIncome', to: 45 }], years: null }],
      ['what if the tax rate goes up to 30%, what happens to profit?', { company: null, changes: [{ topic: 'taxRate', to: 30 }], years: null }],
    ];
    for (const [text, want] of cases) assert.deepEqual(read(text), want, text);
  });
  it('takes plain edits only when a what-if is there', () => {
    assert.equal(read('set growth to 12%'), null);
    assert.deepEqual(read('set growth to 12%', true), { company: null, changes: [{ topic: 'growth', to: 12 }], years: null });
    assert.deepEqual(read('make margins 20%', true), { company: null, changes: [{ topic: 'margin', to: 20 }], years: null });
  });
  it('leaves everything with more in it to the copilot', () => {
    for (const text of ['How did Infosys margins fall to 18%?', 'What if Infosys loses its largest client?', 'what if margins fall to 18% and what does management say about it?', 'what if profits fall 20%', 'what if interest rates rise 2%', 'what if capex rises to 500 crore', 'what if Infosys margins fall to 18% and Wipro margins rise to 20%', 'what if the rupee falls 10%', 'show 10 years', 'what if margins fall a lot?']) assert.equal(read(text), null, text);
  });
  it('asks when the words mean two things, and never does share prices', () => {
    assert.match(JSON.stringify(read('what if margins fall 3%')), /points/);
    assert.match(JSON.stringify(read('what if the share price falls to 1000')), /do not work out share prices/);
    assert.match(JSON.stringify(read('what if growth is 10% for 10 years')), /1 to 5 years/);
  });
});

describe('without a model', () => {
  const open = async () => { const memory = memoryBoard(); const desk = await BoardDesk.open(memory.port, 'q', () => undefined); return { memory, say: (text: string, picked = [] as typeof INSTRUMENTS) => runCommand(text, desk, fakeDeps(), picked) }; };
  const scenario = (m: ReturnType<typeof memoryBoard>) => m.open()?.board.blocks.find((b) => b.type === 'scenario');
  it('opens a board with the what-if, and later words change the same one', async () => {
    const { memory, say } = await open();
    const first = await say('What if Example Industries margins fall to 12%?');
    assert.equal(first?.answer.headline, 'Added a what-if for Example with operating margin 12%, 3 years ahead.');
    assert.match(first!.answer.gaps[0], /^Your assumptions, not a forecast\./);
    assert.equal(memory.open()?.board.title, 'What if: Example');
    await say('what if it grows 20% a year for 2 years?');
    assert.deepEqual(scenario(memory), { id: 'b1', type: 'scenario', companyId: EXAMPLE.id, years: 2, assumptions: { operatingMargin: 12, revenueGrowth: 20 } });
    await say('set the tax rate to 30%');
    assert.deepEqual([memory.open()?.board.blocks.length, scenario(memory)?.assumptions], [1, { operatingMargin: 12, revenueGrowth: 20, taxRate: 30 }]);
  });
  it('works out points from the last accounts', async () => {
    const { memory, say } = await open();
    await say('what if margins fall by 3 points?', [EXAMPLE]);
    assert.deepEqual(scenario(memory)?.assumptions, { operatingMargin: 11.2 });
  });
  it('says what it needs instead of guessing', async () => {
    const { memory, say } = await open();
    assert.match((await say('what if margins fall to 12%?'))!.answer.headline, /Which company/);
    assert.match((await say('what if margins fall to 12%?', [BANK]))!.answer.headline, /margin on its loans/);
    assert.match((await say('what if the tax rate rises to 90%?', [EXAMPLE]))!.answer.headline, /between 0% and 60%/);
    assert.match(JSON.stringify(await say('what if Nodata Mills grows 5%?')), /do not have the accounts of Nodata Mills/);
    assert.equal(memory.open(), null);
  });
});

describe('numbers a model writes', () => {
  const fact = (over: Partial<Fact>): Fact => ({ id: 'f1', label: 'x', value: 14.2, unit: 'percent', source: 's', asOf: '2026-03-31', metricKeys: ['operating_margin'], ...over });
  const check = (question: string, assumptions: object, facts: Fact[] = [], years?: number, kept: Parameters<typeof whatIfProblem>[1]['kept'] = null) => whatIfProblem({ assumptions, years }, { question, facts, kept });
  it('must be the reader’s, for the thing the reader named', () => {
    const q = 'If Example grows 12% a year and margins slip to 18%, what does management say?';
    assert.equal(check(q, { revenueGrowth: 12, operatingMargin: 18 }), null);
    assert.match(check(q, { revenueGrowth: 18 })!, /not in the reader's question/);
    assert.match(check(q, { operatingMargin: 15 })!, /Operating margin of 15%/);
    assert.match(check(q, { revenueGrowth: 12, taxRate: 25 })!, /Tax rate of 25%/);
    assert.match(check('What if things go badly?', { operatingMargin: 10 })!, /not in the reader/);
    assert.match(check('What if things go badly?', {})!, /at least one/);
  });
  it('keep their direction', () => {
    assert.equal(check('what if sales fall 5% a year', { revenueGrowth: -5 }), null);
    assert.match(check('what if sales fall 5% a year', { revenueGrowth: 5 })!, /not in the reader/);
  });
  it('are read from Hinglish too, two at a time, each for its own thing', () => {
    const q = 'Agar Wipro ki sales 10% badhe aur margin 15% ho jaye toh kya hoga?';
    assert.equal(check(q, { revenueGrowth: 10, operatingMargin: 15 }), null);
    for (const wrong of [{ revenueGrowth: 15 }, { operatingMargin: 10 }, { revenueGrowth: 10, operatingMargin: 15, taxRate: 25 }, { revenueGrowth: 10, operatingMargin: 17 }, { revenueGrowth: -10 }]) assert.match(check(q, wrong)!, /not in the reader/, JSON.stringify(wrong));
    for (const t of ['agar sales 10% gir jaye lekin margin 15% rahe', 'sales 10% ghat jaye aur margin 15% ho', 'sales mein 10% ki giravat aur margin 15%', 'a 10% drop in sales and a margin of 15%']) {
      assert.equal(check(t, { revenueGrowth: -10, operatingMargin: 15 }), null, t);
      assert.match(check(t, { revenueGrowth: 10 })!, /not in the reader/, t);
    }
    assert.equal(check('agar margin 15% tak gir jaye', { operatingMargin: 15 }), null);
    // A change is not a level: "3% less" does not mean a margin of 3%.
    for (const t of ['agar margin 3% kam ho jaye', 'margin 3% gir jaye toh', 'agar margin 3% badh jaye', 'margin 3% se ghat jaye', 'if margins are 3% lower']) assert.match(check(t, { operatingMargin: 3 })!, /not in the reader/, t);
  });
  it('are levels, not limits or ranges', () => {
    for (const [t, a] of [['What if revenue growth 10% se kam ho?', { revenueGrowth: -10 }], ['What if revenue growth 10% se kam ho?', { revenueGrowth: 10 }], ['sales growth 10% se zyada ho', { revenueGrowth: 10 }], ['what if growth is less than 10%', { revenueGrowth: 10 }], ['what if growth is less than 10%', { revenueGrowth: -10 }], ['what if margins are above 18%', { operatingMargin: 18 }], ['kam se kam 10% growth ho', { revenueGrowth: 10 }],
      ['What if revenue growth 10% aur 18% ke beech rahe?', { operatingMargin: 18 }], ['What if revenue growth 10% aur 18% ke beech rahe?', { revenueGrowth: 18 }], ['what if margins stay between 10% and 18%', { operatingMargin: 10 }], ['what if revenue growth is 10% and 18%', { operatingMargin: 18 }]] as const) assert.match(check(t, a) ?? 'accepted', /not in the reader/, `${t} ${JSON.stringify(a)}`);
    for (const [t, a] of [['revenue growth 10% aur operating margin 18%', { revenueGrowth: 10, operatingMargin: 18 }], ['agar margin 15% ho aur sales 10% badhe', { operatingMargin: 15, revenueGrowth: 10 }], ['margins slip to 18% and it grows 12%', { operatingMargin: 18, revenueGrowth: 12 }], ['sales 10% gir jaye', { revenueGrowth: -10 }]] as const) assert.equal(check(t, a), null, t);
  });
  it('are not taken from years, money or multiples', () => {
    for (const q of ['what if this goes on for 3 years', 'what if it earns ₹3 crore', 'what if it trades at 3x']) assert.match(check(q, { revenueGrowth: 3 })!, /not in the reader/, q);
  });
  it('may come from a cited fact about the same thing', () => {
    assert.equal(check('What if Example had the margin of its peer?', { operatingMargin: 14.2 }, [fact({})]), null);
    assert.match(check('What if Example had the margin of its peer?', { operatingMargin: 14.2 }, [fact({ metricKeys: ['roce'] })])!, /not in the reader/);
    assert.match(check('What if Example had the margin of its peer?', { operatingMargin: 14.5 }, [fact({})])!, /not in the reader/);
  });
  it('may stay when the person had typed them on the board', () => {
    const kept = { assumptions: { taxRate: 30 }, years: 4 };
    assert.equal(check('and margins of 18%?', { taxRate: 30, operatingMargin: 18 }, [], 4, kept), null);
    assert.match(check('and margins of 18%?', { taxRate: 31, operatingMargin: 18 }, [], 4, kept)!, /Tax rate of 31%/);
  });
  it('include the years', () => {
    assert.equal(check('margins of 18% for five years', { operatingMargin: 18 }, [], 5), null);
    assert.match(check('margins of 18%', { operatingMargin: 18 }, [], 5)!, /did not ask for 5 years/);
  });
});

describe('a what-if that the model answered and did not draw', () => {
  it('is known by its words', () => {
    for (const q of ['Agar Wipro ki sales 10% badhe toh kya hoga?', 'maan lo margin 15% ho jaye', 'What happens to profit if sales grow 10%?', 'Suppose margins fall to 12%']) assert.ok(asksWhatIf(q), q);
    for (const q of ['What was the ROCE?', 'Tell me if the margin is higher than last year', 'How is it doing?']) assert.ok(!asksWhatIf(q), q);
  });
  it('takes every input from the question', () => {
    const cases: [string, 'company' | 'lender', object][] = [
      ['Agar Wipro ki sales 10% badhe aur margin 15% ho jaye toh kya hoga?', 'company', { revenueGrowth: 10, operatingMargin: 15 }],
      ['Agar sales 5% gir jaye toh profit kitna hoga?', 'company', { revenueGrowth: -5 }],
      ['What happens to its profit if revenue grows 12% and the tax rate is 30%?', 'company', { revenueGrowth: 12, taxRate: 30 }],
      ['maan lo loan growth 8% rahe aur credit cost 1.5% ho', 'lender', { loanGrowth: 8, creditCost: 1.5 }],
    ];
    for (const [q, model, want] of cases) { const a = assumedIn(q, model); assert.deepEqual(a, want, q); assert.equal(whatIfProblem({ assumptions: a! }, { question: q, facts: [], kept: null }), null, q); }
  });
  it('assumes nothing when an input is missing, unclear or not one we work with', () => {
    for (const q of ['Agar Wipro ki sales badhe aur margin 15% ho jaye toh kya hoga?', 'Agar margin kam ho jaye toh kya hoga?', 'Agar sales 10% badhe aur rupee 5% gire toh?', 'Agar sales 10% badhe aur rupee gir jaye toh?', 'Agar margin 3% kam ho jaye toh?', 'Agar margin 15% se kam ho toh?', 'Agar sales 10% ya 20% badhe toh?', 'Agar net margin 12% ho jaye toh?', 'Agar sales 900% badhe toh?', 'Agar sales 10% badhe agle 3 saal aur 8% uske baad toh?', 'What if it does well?', 'Agar sales 10% badhe aur sales 12% badhe toh?', 'Agar tax rate 30% ho aur capex zyada ho toh?']) assert.equal(assumedIn(q, 'company'), null, q);
    assert.equal(assumedIn('Agar margin 4% ho jaye toh?', 'lender'), null);
  });
  it('is put on the board with those inputs, or not at all', async () => {
    const open = () => BoardDesk.open(memoryBoard().port, 'x', () => undefined);
    const desk = await open();
    await drawWhatIf('Agar iski sales 10% badhe aur margin 15% ho jaye toh kya hoga?', EXAMPLE, desk);
    assert.deepEqual(desk.board?.blocks.map((b) => b.type === 'scenario' && b.assumptions), [{ revenueGrowth: 10, operatingMargin: 15 }]);
    assert.ok(desk.whatIf && desk.change?.changes.length);
    const none = await open();
    await drawWhatIf('Agar iski sales badhe aur margin 15% ho jaye toh kya hoga?', EXAMPLE, none);
    assert.equal(none.change, null);
  });
});
