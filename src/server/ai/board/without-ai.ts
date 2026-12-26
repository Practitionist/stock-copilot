import type { MessageContent } from '../../../contracts/copilot.ts';
import type { PlanSection } from '../../../contracts/plan.ts';
import type { InstrumentRef } from '../../../contracts/company.ts';
import type { Citation } from '../../../contracts/common.ts';
import type { AuditEvidence } from '../evidence/ledger.ts';
import { companiesInQuestion } from '../evidence/names.ts';
import { GRAMMAR } from '../evidence/topics.ts';
import type { AiDeps } from '../types.ts';
import { BOARD_LIMITS, type BoardCompany } from '../../../contracts/board.ts';
import { WHAT_IF_NOTE } from '../policy/notes.ts';
import { ASSUMPTION_BY_KEY, SCENARIO_YEARS, scenarioModel, type Assumptions } from '../../../contracts/scenario.ts';
import { projectScenario } from '../../finance/scenario.ts';
import { mergersOf } from '../../market/providers/sec/india.ts';
import { readCommand } from './commands.ts';
import { assumedIn, keyFor, readWhatIf } from './what-if.ts';
import { composeBoard, plannedParts, type Level, type Moved } from './compose.ts';
import type { BoardDesk, DeskResult } from './desk.ts';

type AnswerMessage = Extract<MessageContent, { type: 'answer' }>;
const words = (s: string) => s.toLowerCase().replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The one company a short phrase names, when nothing else is in the phrase: "Wipro's margins" is not a company. */
async function companyCalled(text: string, market: AiDeps['market']): Promise<InstrumentRef | null> {
  const typed = words(text).filter((w) => !GRAMMAR.has(w));
  if (!typed.length || typed.length > 5) return null;
  const found = await companiesInQuestion(text, market);
  if (found.length !== 1) return null;
  // "Dr Reddys" without the apostrophe is the same name.
  const own = new Set([...words(`${found[0].name} ${found[0].symbol}`), ...words(found[0].name.replace(/['’]/g, ''))]);
  // A single word can be a nickname that is not part of the name.
  return typed.length === 1 || typed.every((w) => own.has(w)) ? found[0] : null;
}

const reply = (headline: string, more: readonly string[] = []): AnswerMessage => ({
  type: 'answer', outcome: 'BOARD_EDIT', charged: false, modelLabel: null, disclosure: '', citations: [], answer: { headline, headlineCitationIds: [], sections: [], gaps: [...more], followUps: [] },
});

/** "What if Infosys margins fall to 18%?" Our code reads the numbers and does the sums, so it works without a key and costs nothing. */
async function runWhatIf(text: string, desk: BoardDesk, deps: Pick<AiDeps, 'market'>, picked: readonly InstrumentRef[]): Promise<AnswerMessage | null> {
  const blocks = (desk.board?.blocks ?? []).filter((b) => b.type === 'scenario');
  const read = readWhatIf(text, { editing: blocks.length > 0 });
  if (!read) return null;
  if (read.kind === 'refused') return reply(read.message);
  const { company: named, changes, years } = read.value;
  const around = blocks.length ? [blocks.at(-1)!.companyId] : picked.length ? picked.map((c) => c.id) : desk.board?.companyIds ?? [];
  const id = named ? (await companyCalled(named, deps.market))?.id : around.length === 1 ? around[0] : null;
  // A name we do not know may be more than a name. The copilot can still make sense of it.
  if (named && !id) return null;
  if (!id) return reply('Which company do you mean? Name it in the question, for example "What if Infosys margins fall to 18%?"');
  await desk.learn([id]);
  const about = desk.companies.get(id);
  if (!about) return null;
  const model = scenarioModel(about.entityType);
  if (!model) return reply('What-if scenarios are not supported for insurers yet.');

  const assumptions: Assumptions = { ...whatIfOf(id, desk)?.assumptions };
  let now: Map<string, number | null> | null = null;
  for (const { topic, to, by } of changes) {
    const key = keyFor(topic, model);
    if ('problem' in key) return reply(key.problem);
    const definition = ASSUMPTION_BY_KEY.get(key.key)!;
    let value = to;
    if (by !== undefined) {
      now ??= await carryOn(id, about.entityType, deps.market);
      const base = now.get(key.key);
      if (base == null) return reply(`We cannot tell what its ${definition.label.toLowerCase()} is now, so give the level instead, for example "${definition.label.toLowerCase()} of 18%".`);
      value = Math.round((base + by) * 100) / 100;
    }
    if (value === undefined || value < definition.min || value > definition.max) return reply(`${definition.label} must be between ${definition.min}% and ${definition.max}%.`);
    assumptions[key.key] = value;
  }
  if (desk.board && !desk.board.companyIds.includes(id) && desk.board.companyIds.length >= BOARD_LIMITS.companies) return reply(`A board holds up to ${BOARD_LIMITS.companies} companies. Remove one first.`);
  const result = await putWhatIf(about, assumptions, years, desk);
  if (!result.ok) return reply('The board was not changed.', result.problems);
  return { ...reply(`${result.changes.at(-1)}.`, [WHAT_IF_NOTE, ...result.notes]), ...(desk.change ? { board: desk.change } : {}) };
}
const whatIfOf = (id: string, desk: BoardDesk) => desk.board?.blocks.filter((b) => b.type === 'scenario').findLast((b) => b.companyId === id);
/** Changes the what-if of this company that is there, or adds one. */
function putWhatIf(about: BoardCompany, assumptions: Assumptions, years: number | null, desk: BoardDesk): Promise<DeskResult> {
  const { id } = about, old = whatIfOf(id, desk), onBoard = desk.board?.companyIds ?? [], joins = !onBoard.includes(id);
  const block = { type: 'scenario' as const, ...(old?.title ? { title: old.title } : {}), companyId: id, years: years ?? old?.years ?? SCENARIO_YEARS.usual, assumptions };
  return desk.apply([
    ...(desk.board ? [] : [{ op: 'setTitle' as const, title: `What if: ${about.short}`.slice(0, BOARD_LIMITS.title) }]),
    ...(joins ? [{ op: 'setCompanies' as const, companyIds: [...onBoard, id] }] : []),
    old ? { op: 'updateBlock' as const, blockId: old.id, block } : { op: 'addBlock' as const, block },
  ]);
}
/** A what-if in words that only a model could follow, when it answered without drawing one. Nothing happens unless the question gives every input. */
export async function drawWhatIf(question: string, company: InstrumentRef, desk: BoardDesk): Promise<void> {
  const model = scenarioModel(company.entityType), assumed = model && assumedIn(question, model);
  if (!assumed) return;
  await desk.learn([company.id]);
  const about = desk.companies.get(company.id);
  if (about) await putWhatIf(about, { ...whatIfOf(about.id, desk)?.assumptions, ...assumed }, null, desk);
}
async function carryOn(id: string, entityType: InstrumentRef['entityType'], market: AiDeps['market']): Promise<Map<string, number | null>> {
  const r = projectScenario({ entityType, years: await market.getStatementLines(id, { periodType: 'ANNUAL', limit: 6 }), assumptions: {}, ahead: 1, mergers: await market.getMergers?.(id) ?? mergersOf(id) });
  return new Map('error' in r ? [] : r.assumptions.map((a) => [a.key, a.now.value]));
}

/** Carries out a plain order about the board. Null when the text is anything else. No model is asked and nothing is charged. */
export async function runCommand(text: string, desk: BoardDesk, deps: Pick<AiDeps, 'market'>, /** Companies picked on screen. */ picked: readonly InstrumentRef[] = []): Promise<AnswerMessage | null> {
  const whatIf = await runWhatIf(text, desk, deps, picked);
  if (whatIf) return whatIf;
  if (!desk.board) return null;
  const command = await readCommand(text, { board: desk.board, known: desk.companies, findCompany: (t) => companyCalled(t, deps.market), learn: (ids) => desk.learn(ids) });
  if (!command) return null;
  if (command.kind === 'refused') return reply(command.message);
  if (command.kind !== 'change') {
    const moved = await desk.step(command.kind);
    const said = command.kind === 'undo' ? ['The last change to the board was undone.', 'There is nothing to undo.'] : ['The change to the board was made again.', 'There is nothing to redo.'];
    return { ...reply(said[moved ? 0 : 1]), ...(desk.change ? { board: desk.change } : {}) };
  }
  const result = await desk.apply(command.operations);
  if (!result.ok) return reply('The board was not changed.', result.problems);
  return { ...reply(`${result.changes.join('. ')}.`, result.notes), ...(desk.change ? { board: desk.change } : {}) };
}

/** Puts a sensible board beside an answer that no model wrote. The same words that chose the figures choose the blocks. */
export async function layOut(input: { question: string; companies: readonly InstrumentRef[]; focus?: string | null; change?: Moved | null; level?: Level; /** Set for a report: these parts were promised, whatever the question is about. */ planned?: readonly PlanSection[]; citations: readonly Citation[]; evidence: AuditEvidence }, desk: BoardDesk): Promise<void> {
  const ids = [...new Set([...input.companies.map((c) => c.id), ...(desk.board?.companyIds ?? [])])];
  const chunkOf = new Map(input.evidence.passages.map((p) => [p.id, p.chunkId]));
  const refs = input.citations.flatMap((c) => { const chunkId = c.type === 'passage' ? chunkOf.get(c.id) : undefined; return c.type === 'passage' && chunkId ? [{ chunkId, quote: c.quote }] : []; });
  const [held, passages] = await Promise.all([desk.port.held(ids), refs.length ? desk.port.locate(refs) : [], desk.learn(ids)]);
  const companies = input.companies.flatMap((c) => desk.companies.get(c.id) ?? []), found = passages.flatMap((p) => p ?? []);
  if (!input.planned || !desk.board?.blocks.length) {
    const operations = composeBoard({ question: input.question, companies, focus: input.focus, change: input.change, level: input.level, board: desk.board, known: desk.companies, held, passages: found });
    if (operations.length) await desk.apply(operations);
  }
  if (!input.planned) return;
  const missing = plannedParts({ sections: input.planned, companies, board: desk.board, known: desk.companies, held, passages: found });
  if (missing.some((op) => op.op === 'addBlock')) await desk.apply(missing);
}
