import 'server-only';
import { BOARD_LIMITS, messageContentSchema, PLAN_SECTIONS, type AiService, type Board, type AskRequest, type CopilotEvent, type InstrumentRef, type MessageContent } from '@/contracts';
import type { AiRun, Prisma } from '@/generated/prisma/client';
import { db } from '@/server/db';
import { AppError } from '@/server/lib/errors';
import { log, requestContext } from '@/server/lib/log';
import { boardCompanies } from '@/server/boards/companies';
import { documentsToAsk } from '@/server/filings';
import { viewerMarket } from '@/server/reports/viewer-market';
import { changesOfRun } from '@/server/boards/store';
import { shortName } from '@/features/company/name';
import { list } from '@/lib/board/rules';
import { describeChanges } from '@/lib/board/describe';
import { billingService } from '@/server/billing';
import { asksWhatWasSaid } from './agents/documents';
import { asksWhatFollowed, whatFollowed } from './agents/said';
import { asksForWarnings, warningsOf } from './agents/warnings';
import { groupIn } from './evidence/groups';
import { topicMetrics } from './evidence/topics';
import { MANY } from './board/compose';
import { cannotDo, whatWeHold } from './agents/report';
import { factsOnly, runCopilot, runPlanner, type CopilotOutcome } from './agents/copilot';
import type { CopilotInput } from './agents/session';
import { aiStatus, RESERVE_MICRO_USD, STALE_AFTER_MS } from './config';
import { aiPermission, NO_CONSENT } from './permission';
import { evaluateGate } from './policy/gate';
import { besideAnswer } from './beside';
import { answerWithoutAsking, namesNobodyHas, notInOurList } from './ask-first';
import { BoardDesk } from './board/desk';
import { boardPort } from './board/port';
import { askedChange } from './evidence/change';
import { loadMany } from './agents/many';
import { companiesToDraw } from './board/when';
import { asksWhatIf } from './board/what-if';
import { drawWhatIf, layOut, runCommand } from './board/without-ai';
import { WHAT_IF_NOTE } from './policy/notes';
import { companiesInQuestion, namesInQuestion } from './evidence/names';
import { mayNameAnother, strangers } from './evidence/unlisted';
import { activeLens } from './lens-context';
import { asJson, declineMessage, toMessage } from './messages';
import { markApproved, newPlanMessage, openPlan, planRunKey, type ApprovedPlan } from './plan';
import { isOpenStatus, watchRun, writeRun, type RunRef } from './ownership';
import { closeRun, INTERRUPTED, refund, settleStopped, STOPPED, toRunView, withBoardNote } from './runs';
import { StepRecorder } from './steps';
import { reportsBehind } from '@/server/reports/source';
import { stillThere } from '@/server/privacy/deleted-source';
import type { AiDeps } from './types';

type AskInput = Parameters<AiService['ask']>[0];
const HISTORY_MESSAGES = 6;
const isUniqueViolation = (e: unknown) => typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** The key is scoped to the user, so nobody can read or block another person's run by guessing one. */
const runKey = (userId: string, key: string) => `ask:${userId}:${key}`;

async function openConversation(userId: string, request: AskRequest): Promise<string> {
  if (request.conversationId) {
    const own = await db.conversation.findFirst({ where: { id: request.conversationId, userId }, select: { id: true } });
    if (!own) throw new AppError('NOT_FOUND', 'We could not find that conversation.');
    await db.conversation.update({ where: { id: own.id }, data: { updatedAt: new Date() } });
    return own.id;
  }
  try {
    const { id } = await db.conversation.create({ data: { ...(request.newConversationId ? { id: request.newConversationId } : {}), userId, title: request.question.replace(/\s+/g, ' ').slice(0, 80), instrumentId: request.instrumentIds[0] ?? null }, select: { id: true } });
    return id;
  } catch (e) {
    // The same request arrived twice, or someone tries an id that is taken. Only its owner may go on with it.
    if (!isUniqueViolation(e) || !request.newConversationId) throw e;
    return openConversation(userId, { ...request, conversationId: request.newConversationId });
  }
}

async function history(conversationId: string, exceptRunId: string): Promise<CopilotInput['history']> {
  const rows = await db.message.findMany({ where: { conversationId, OR: [{ runId: null }, { runId: { not: exceptRunId } }] }, orderBy: { createdAt: 'desc' }, take: HISTORY_MESSAGES });
  return rows.reverse().flatMap((m): CopilotInput['history'] => {
    const c = messageContentSchema.safeParse(m.content);
    if (!c.success || c.data.type === 'error' || c.data.type === 'plan') return [];
    // Old answers are reduced to their headline: their citation ids mean nothing in a new run.
    return c.data.type === 'question' ? [{ role: 'user', content: c.data.text }] : c.data.answer.headline ? [{ role: 'assistant', content: `(earlier answer) ${c.data.answer.headline}` }] : [];
  });
}

const OWN_DOCUMENT = /\b(?:my|our|mer[aei]|apn[aei]|hamar[aei]|uploaded)\b[^.?!]{0,30}\b(?:notes?|documents?|reports?|files?|pdfs?|uploads?)\b/i;
/** "Uska CASA?" means a company of the conversation, and "my note" a document the model does not know of. Both are looked up here, so it need not guess. */
async function context(named: InstrumentRef[], earlier: CopilotInput['history'], question: string, userId: string, deps: AiDeps): Promise<Pick<CopilotInput, 'recent' | 'ownDocuments'>> {
  const spoken = await Promise.all(earlier.map((m) => companiesInQuestion(m.content, deps.market)));
  // The one spoken of last comes last.
  const recent = spoken.flat().reduceRight<InstrumentRef[]>((all, c) => (all.some((x) => x.id === c.id) ? all : [c, ...all]), []).slice(-BOARD_LIMITS.companies);
  const own = OWN_DOCUMENT.test(question) ? (await Promise.all((named.length ? named : recent).map((c) => deps.filings.listFilings(c.id, userId)))).flat().filter((f) => f.isUpload && f.status === 'INDEXED').map((f) => f.title) : [];
  return { ...(recent.length ? { recent } : {}), ...(own.length ? { ownDocuments: own.slice(0, 4) } : {}) };
}
interface Asked { companies: InstrumentRef[]; /** The one a group is compared with. */ focus: InstrumentRef | null; /** Said with the answer: who is in it, who did not fit, and whose figures we lack. */ notes: string[]; /** Named, and no company of our list. */ unlisted: string[]; /** The words name a company of ours. */ inWords: boolean }
/** Picked, and named in the words: "@Infosys compared with Wipro" is about both. A group such as "private sector banks" brings in every member we hold figures of. */
async function companiesAsked(picked: InstrumentRef[], question: string, userId: string, board: Promise<BoardDesk>, deps: Pick<AiDeps, 'market'>, /** A chosen document wins: "all private sector banks" is then part of what is asked about it, not an order for a comparison. */ aboutDocument = false): Promise<Asked> {
  // Of a document it does not matter whether its company is in our list.
  const words = await namesInQuestion(question, deps.market), named = words.companies, unlisted = aboutDocument ? [] : words.unlisted, most = BOARD_LIMITS.companies;
  const all = [...picked, ...named.filter((n) => !picked.some((p) => p.id === n.id))];
  const group = aboutDocument ? null : groupIn(question, all.length ? all : (await board).onBoard);
  if (!group) {
    const left = all.slice(most).map((c) => shortName(c));
    return { companies: all.slice(0, most), focus: null, unlisted, inWords: named.length > 0, notes: left.length ? [`You named ${all.length} companies. A board holds up to ${most}, so ${list(left)} ${left.length === 1 ? 'is' : 'are'} left out.`] : [] };
  }
  const refs = await boardCompanies(group.members, userId), members = group.members.flatMap((id) => refs.get(id) ?? []).filter((c) => !all.some((a) => a.id === c.id));
  const companies = [...all, ...members.filter((c) => c.coverage)], out = companies.slice(most), without = members.filter((c) => !c.coverage);
  const say = (some: readonly { short: string }[] | readonly InstrumentRef[]) => list(some.map((c) => ('short' in c ? c.short : shortName(c))));
  const notes = [
    `Compared here: ${say(companies.slice(0, most))}.`, ...(out.length ? [`A board holds up to ${most} companies, so ${say(out)} ${out.length === 1 ? 'is' : 'are'} left out.`] : []),
    ...(without.length ? [`We do not have figures yet for ${say(without)}, so they are not in this comparison.`] : []),
  ];
  // A follow-up such as "and its peers?" is still about the company in front.
  const { onBoard, board: shown } = await board, front = focusOf(shown) ?? (onBoard.length === 1 ? onBoard[0].id : null);
  return { companies: companies.slice(0, most), focus: all.find((c) => group.members.includes(c.id)) ?? companies.find((c) => c.id === front) ?? null, notes, unlisted, inWords: true };
}
/** The company in front on the charts of a board that compares many. */
const focusOf = (board: Board | null): string | null => board?.blocks.flatMap((b) => (b.type === 'chart' && b.focus ? [b.focus] : []))[0] ?? null;
/** A question about many companies: named, a group, or a new measure for the many that are on the board. */
function manyAsked({ companies, focus }: Asked, question: string, board: BoardDesk): Parameters<typeof loadMany>[0] | undefined {
  if (companies.length >= MANY) return { companies, focus };
  const { onBoard } = board;
  if (companies.length || onBoard.length < MANY || !onBoard.some((c) => topicMetrics(question, c.entityType).asked.length || askedChange(question))) return undefined;
  const front = focusOf(board.board);
  // "Which improved the most?" names no measure, so it is about those that are in order on the board.
  return { companies: onBoard, focus: onBoard.find((c) => c.id === front) ?? null, onBoard: [...new Set(board.board?.blocks.flatMap((b) => (b.type === 'chart' && b.kind === 'rank' ? b.metricKeys : [])) ?? [])] };
}
/** What the question named, added to an answer: who did not fit, and whose accounts we lack. */
const withAsked = (o: CopilotOutcome, { notes, unlisted }: Asked): CopilotOutcome => {
  const all = [...(unlisted.length && o.validation.reason !== 'not_listed' ? [`We do not have ${list(unlisted)} in our list of companies, so ${unlisted.length === 1 ? 'it is' : 'they are'} left out here.`] : []), ...notes];
  return all.length ? { ...o, answer: { ...o.answer, gaps: [...o.answer.gaps, ...all] } } : o;
};
/** A suggestion about a company we do not have leads nowhere. */
async function withoutUnlisted(o: CopilotOutcome, market: AiDeps['market']): Promise<CopilotOutcome> {
  const followUps = (await Promise.all(o.answer.followUps.map(async (f) => (mayNameAnother(f) && (await namesInQuestion(f, market)).unlisted.length ? [] : [f])))).flat();
  return followUps.length === o.answer.followUps.length ? o : { ...o, answer: { ...o.answer, followUps } };
}
const lacking = ({ companies, unlisted }: Pick<Asked, 'companies' | 'unlisted'>, meant: readonly InstrumentRef[] = []) => { const absent = unlisted.length ? { unlisted } : {}, none = [...companies, ...meant].filter((c) => !c.coverage).map((c) => ({ id: c.id, name: shortName(c) })); return { ...absent, ...(none.length ? { uncovered: none } : {}) }; };

/** Documents of this person whose title or company carries one of the names. */
async function titlesNaming(userId: string, names: readonly string[]): Promise<string[]> {
  const rows = await db.filing.findMany({ where: { ownerUserId: userId, status: 'INDEXED', OR: names.flatMap((n) => [{ title: { contains: n, mode: 'insensitive' as const } }, { companyName: { contains: n, mode: 'insensitive' as const } }]) }, select: { title: true }, orderBy: { createdAt: 'desc' }, take: 3 });
  return rows.map((r) => r.title);
}

/** The person's documents an answer was written with, also those it does not cite. */
const documentsBehind = ({ evidence, citations }: CopilotOutcome, asked: readonly { id: string }[]) => [...new Set([...asked.map((d) => d.id), ...evidence.passages.flatMap((p) => (p.own ? [p.filingId] : [])), ...citations.flatMap((c) => (c.type === 'passage' && c.provenance.licence === 'USER' ? [c.filingId] : [])), ...evidence.facts.flatMap((f) => reportsBehind(f.source))])];

/** Saves the answer and closes the run together. Gives what was saved: a document deleted meanwhile is no longer in it. False when the run was cancelled, or its user erased the account. */
async function complete(ref: RunRef, conversationId: string, written: MessageContent, given: Prisma.AiRunUpdateManyMutationInput, used: readonly string[] = []): Promise<MessageContent | false> {
  return db.$transaction(async (tx) => {
    // First, in the same order as a deletion takes them, so that neither waits for the other for ever.
    const { message, run } = await stillThere(tx, { message: written, run: { input: null, evidence: given.evidence, output: given.output, validation: given.validation } }, used);
    const data = { ...given, ...(used.length ? { evidence: asJson(run.evidence), output: asJson(run.output), validation: asJson(run.validation) } : {}) };
    if (!(await writeRun(ref, { ...data, finishedAt: new Date() }, { onlyOpen: true, tx }))) return false;
    if (await tx.conversation.count({ where: { id: conversationId } })) await tx.message.create({ data: { conversationId, role: 'assistant', runId: ref.id, content: asJson(message) } });
    return message;
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A repeat of the same request never runs or charges twice: it replays the stored answer or waits for it. */
async function replay(run: AiRun, { userId, emit, signal }: AskInput): Promise<void> {
  if (run.userId !== userId) throw new AppError('CONFLICT', 'This request was already used.');
  emit({ type: 'started', runId: run.id, conversationId: run.conversationId ?? '' });
  let current = run;
  const sent = new Set<number>();
  // Changes to the board are part of the answer, so someone who reconnects gets those too. They are read, never made again.
  const sendChanges = async () => {
    // The board can be read again by itself. A change this release cannot read must not keep back the answer.
    const fresh = (await changesOfRun(userId, run.id).catch((e: unknown) => { log.error('ai.replay_board_failed', { error: e instanceof Error ? e.name : 'unknown' }); return []; })).filter((c) => !sent.has(c.version));
    if (!fresh.length) return;
    const names = await boardCompanies(fresh.flatMap((c) => [...c.before.companyIds, ...c.operations.flatMap((op) => (op.op === 'setCompanies' ? op.companyIds : []))]), userId);
    for (const { before, ...c } of fresh) { sent.add(c.version); emit({ type: 'board', ...c, changes: describeChanges(before, c.operations, names) }); }
  };
  while (isOpenStatus(current.status)) {
    if (signal.aborted) return;
    await sendChanges();
    if (Date.now() - current.createdAt.getTime() > STALE_AFTER_MS) await closeRun(run, 'FAILED', 'stale', INTERRUPTED);
    else { emit({ type: 'progress', stage: 'reading', label: 'Still working on this answer' }); await sleep(1500); }
    current = await db.aiRun.findUniqueOrThrow({ where: { id: run.id } });
  }
  await sendChanges();
  emit({ type: 'done', runId: run.id, message: toRunView(current).message ?? INTERRUPTED });
}

export interface AiServiceOptions { deps: () => AiDeps; /** Tests inject a runtime and skip the key check. */ configured?: () => boolean }

export function createAiService({ deps: getDeps, configured }: AiServiceOptions): AiService {
  const available = () => (configured ? configured() : aiStatus().configured);

  async function resolveInstruments(deps: AiDeps, ids: readonly string[]): Promise<InstrumentRef[]> {
    const found = await Promise.all([...new Set(ids)].map((id) => deps.market.getInstrument(id)));
    if (found.some((i) => !i)) throw new AppError('INVALID_INPUT', 'One of the companies you picked is not in our list.');
    return found.filter((i) => i !== null);
  }

  /** Why the AI may not be used for this run, or null when it may. */
  async function blockedReason(userId: string, runId: string, depth: AskRequest['depth']): Promise<{ code: string; text: string } | null> {
    const p = await aiPermission({ userId, runId, reserveMicroUsd: RESERVE_MICRO_USD[depth], configured: available() });
    if (p.ok) return null;
    if (p.reason === 'not_configured') return { code: p.code, text: `${p.text} Here are the figures and passages we found for your question. It did not use your allowance.` };
    return { code: p.code, text: p.reason === 'no_consent' ? `${NO_CONSENT} Until then we show figures and passages only.` : p.text };
  }

  async function assertDeepLeft(userId: string): Promise<void> {
    if ((await billingService.getAllowance(userId)).deep.remaining <= 0) throw new AppError('ALLOWANCE_EXHAUSTED', 'You have used all your full reports. You can wait for your next allowance, buy a top-up or change plan.');
  }
  /** A step of the person's own that nothing we hold can answer is said before it starts, while they can still change it. */
  async function assertDoable(deps: AiDeps, userId: string, { own, request }: ApprovedPlan): Promise<void> {
    if (!own.length) return;
    const held = await whatWeHold({ input: { userId, instruments: await resolveInstruments(deps, request.instrumentIds) }, deps });
    for (const step of own) { const why = cannotDo(step, held); if (why) throw new AppError('INVALID_INPUT', `This step cannot be done: "${step}". ${why.charAt(0).toUpperCase()}${why.slice(1)}. Change it or take it out.`); }
  }
  /** Asked before the run exists, so a plan that cannot start now stays waiting instead of being used up. */
  async function assertCanStart(userId: string): Promise<void> {
    const p = await aiPermission({ userId, reserveMicroUsd: RESERVE_MICRO_USD.deep, configured: available() });
    if (!p.ok) throw new AppError('UNAVAILABLE', p.reason === 'budget' ? 'AI work has reached today’s limit. Your plan stays here, so you can start it later.' : p.reason === 'no_consent' ? `${NO_CONSENT} Your plan stays here until then.` : 'AI answers are not available just now. Your plan stays here, so you can start it later.');
    await assertDeepLeft(userId);
  }

  /** The board is a help beside the answer. If it cannot be drawn, the answer still counts. */
  async function drawWithoutAi(companies: InstrumentRef[], outcome: CopilotOutcome, desk: BoardDesk, question: string, many: CopilotInput['many']): Promise<CopilotOutcome> {
    try { await layOut({ question, companies, focus: many?.focus?.id ?? null, change: many?.change, level: many?.level, citations: outcome.citations, evidence: outcome.evidence }, desk); } catch (e) { log.error('ai.board_failed', { error: e instanceof Error ? e.name : 'unknown' }); }
    const { answer } = outcome;
    // "Which companies" has no figures of one company to list. The board is the whole answer; the first gap still says why no AI wrote it.
    return desk.change && desk.board?.blocks.length && !answer.sections.length && !answer.headlineCitationIds.length ? { ...outcome, answer: { ...answer, headline: 'What we have for this is on the board.', gaps: answer.gaps.filter((g) => !g.startsWith('We could not tell which company')) } } : outcome;
  }

  /** A report was promised with a board. What the writer did not draw is drawn by the rules, and what cannot be drawn is named. */
  async function drawReport({ sections, companies: about }: ApprovedPlan, companies: InstrumentRef[], outcome: CopilotOutcome, desk: BoardDesk, question: string): Promise<CopilotOutcome> {
    const { answer, citations, evidence } = outcome;
    try { await layOut({ question, companies: companies.length ? companies : await resolveInstruments(getDeps(), about.map((c) => c.id)), planned: sections, citations, evidence }, desk); } catch (e) { log.error('ai.board_failed', { error: e instanceof Error ? e.name : 'unknown' }); }
    const missing = sections.filter((s) => !desk.board?.blocks.some((b) => b.type === s));
    return missing.length ? { ...outcome, answer: { ...answer, gaps: [...answer.gaps, `Planned for the board but not on it, because there was nothing to show: ${list(missing.map((s) => PLAN_SECTIONS[s].toLowerCase()))}.`] } } : outcome;
  }

  /** The model answered and left the board as it was. When the question was about figures we hold, the rules draw them, as they do without a model. */
  async function drawUndrawn(question: string, named: InstrumentRef[], outcome: CopilotOutcome, desk: BoardDesk, deps: Pick<AiDeps, 'market'>): Promise<CopilotOutcome> {
    // Beside a refusal to give advice a board would look like a hint.
    if (outcome.validation.advice) return outcome;
    const cited = new Set(outcome.citations.map((c) => c.id)), ids = [...new Set(outcome.evidence.facts.flatMap((f) => (cited.has(f.id) && f.value !== null && f.company ? [f.company.id] : [])))];
    const known = named.length ? [] : (await Promise.all(ids.map((id) => deps.market.getInstrument(id)))).filter((i) => i !== null);
    const companies = companiesToDraw({ question, named, known, board: desk.board, cited: ids, quotes: outcome.citations.some((c) => c.type === 'passage') });
    if (!companies.length) return outcome;
    if (!asksWhatIf(question)) return drawWithoutAi(companies, outcome, desk, question, undefined);
    try { await drawWhatIf(question, companies[0], desk); } catch (e) { log.error('ai.board_failed', { error: e instanceof Error ? e.name : 'unknown' }); }
    return desk.whatIf ? { ...outcome, answer: { ...outcome.answer, gaps: [WHAT_IF_NOTE, ...outcome.answer.gaps] } } : outcome;
  }

  async function ask(input: AskInput): Promise<void> {
    const { userId, emit } = input;
    const idempotencyKey = input.request.plan ? planRunKey(userId, input.request.plan.id) : runKey(userId, input.request.idempotencyKey);
    const shared = getDeps();
    // Read for this person alone, so a company they have a confirmed report of has figures in this answer and in no other.
    const deps: AiDeps = { ...shared, market: viewerMarket(userId, undefined, shared.market) };
    const existing = db.aiRun.findUnique({ where: { idempotencyKey } });
    let approved: ApprovedPlan | null = null;
    if (input.request.plan) {
      const run = await existing;
      if (run) return replay(run, input);
      approved = await openPlan(userId, input.request.plan, input.request.idempotencyKey);
      await assertDoable(deps, userId, approved);
      await assertCanStart(userId);
      await input.beforeReport?.();
    }
    const request = approved?.request ?? input.request;
    const [found, instruments, lens] = await Promise.all([existing, resolveInstruments(deps, request.instrumentIds), request.lensSlug ? activeLens(request.lensSlug, approved !== null) : null]);
    if (found) return replay(found, input);
    const documents = await documentsToAsk(userId, request.documentIds ?? []);
    if (documents.length && request.depth === 'deep') throw new AppError('INVALID_INPUT', 'A full report is about a company and its accounts. Ask about a document with a quick answer, or take the document off the question.');
    const conversationId = await openConversation(userId, request);
    let run: AiRun;
    try {
      run = await db.aiRun.create({ data: {
        userId, kind: approved ? 'DEEP_MEMO' : request.depth === 'deep' ? 'DEEP_PLAN' : 'QUICK_ANSWER', status: 'RUNNING', instrumentId: instruments[0]?.id ?? null, conversationId, idempotencyKey,
        input: { question: request.question, depth: request.depth, instrumentIds: request.instrumentIds, includePortfolio: request.includePortfolio, lens: lens ? `${lens.slug}@${lens.version}` : null, ...(documents.length ? { documentIds: documents.map((d) => d.id) } : {}), ...(approved ? { plan: { id: approved.id, steps: approved.steps } } : {}) },
        requestId: requestContext.getStore()?.requestId,
      } });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // The same request arrived twice at once. Drop the conversation this copy opened and follow the first.
      if (!request.conversationId) await db.conversation.deleteMany({ where: { id: conversationId, userId, messages: { none: {} } } });
      return replay(await db.aiRun.findUniqueOrThrow({ where: { idempotencyKey } }), input);
    }

    const started = Date.now();
    const runId = run.id;
    const ref: RunRef = { id: runId, userId };
    const steps = new StepRecorder(ref);
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    input.signal.addEventListener('abort', onAbort, { once: true });
    if (input.signal.aborted) controller.abort();
    const stopWatching = watchRun(ref, controller);
    let desk: BoardDesk | null = null;
    const send = (e: CopilotEvent) => { if (!input.signal.aborted) emit(e); };

    try {
      // One statement that writes only while the run still belongs to this person.
      const content = JSON.stringify({ type: 'question', text: request.question, depth: request.depth, ...(lens ? { guide: lens.title } : {}) } satisfies MessageContent);
      const asked = approved ? await markApproved(userId, approved) : await db.$executeRaw`
        INSERT INTO messages (id, conversation_id, role, run_id, content)
        SELECT gen_random_uuid()::text, ${conversationId}, 'user', r.id, ${content}::jsonb FROM ai_runs r WHERE r.id = ${runId} AND r.user_id = ${userId} FOR UPDATE`;
      if (!asked) return;
      send({ type: 'started', runId, conversationId });

      const gate = evaluateGate(request.question);
      if (gate.action === 'DECLINE') {
        const message = declineMessage(gate);
        await complete(ref, conversationId, message, { status: 'DECLINED', output: asJson({ message }), validation: { outcome: 'DECLINED', reason: gate.topic }, latencyMs: Date.now() - started });
        send({ type: 'done', runId, message });
        return;
      }

      const opened = BoardDesk.open(boardPort({ userId, runId, conversationId }), request.question.replace(/\s+/g, ' ').slice(0, 80), send);
      const [scope, blocked, earlier, board] = await Promise.all([
        // Whose document it is counts as named. "They" is then that company.
        resolveInstruments(deps, documents.flatMap((d) => d.instrumentId ?? [])).then((own) => companiesAsked([...instruments, ...own.filter((o) => !instruments.some((i) => i.id === o.id))], request.question, userId, opened, deps, documents.length > 0)),
        blockedReason(userId, runId, request.depth), history(conversationId, runId), opened,
      ]);
      desk = board;
      // An approved plan has been past here: its question is not an order.
      const edited = gate.action === 'ALLOW' && !approved && !documents.length ? await runCommand(request.question, board, deps, instruments) : null;
      if (edited) {
        await complete(ref, conversationId, edited, { status: 'SUCCEEDED', output: asJson({ message: edited }), validation: { outcome: 'BOARD_EDIT' }, latencyMs: Date.now() - started });
        send({ type: 'done', runId, message: edited });
        return;
      }
      const asksMany = request.depth === 'quick' && !documents.length ? manyAsked(scope, request.question, board) : undefined, many = asksMany && await loadMany(asksMany, request.question, deps);
      const copilot: CopilotInput = {
        ...(many ? { many } : {}),
        allowEmbedding: blocked === null, runId, userId, question: request.question, depth: request.depth, instruments: documents.length ? scope.companies : instruments, includePortfolio: request.includePortfolio, reframe: gate.action === 'REFRAME' && !(documents.length > 0 && asksWhatWasSaid(request.question)),
        history: earlier, named: scope.companies, ...(scope.unlisted.length ? { unlisted: scope.unlisted } : {}), ...(!scope.companies.length && !documents.length && (earlier.length || board.onBoard.length) ? { strangers: strangers(request.question) } : {}), ...(await context(scope.companies, earlier, request.question, userId, deps)), lens, ...(documents.length ? { documents } : { board }), ...(approved ? { plan: approved } : {}), signal: controller.signal, onStep: steps.add,
        onProgress: (stage, label) => send({ type: 'progress', stage, label }),
      };
      // Nothing to answer from: said at once, before a model or the allowance is used.
      const absent = approved || documents.length ? [] : await namesNobodyHas(copilot, { ...scope, around: instruments.length > 0 || board.onBoard.length > 0 || Boolean(copilot.recent?.length) }, deps.market);
      const plain = absent.length ? await notInOurList(copilot, deps, absent, await titlesNaming(userId, absent)) : blocked || approved || documents.length ? null : await answerWithoutAsking(copilot, deps, scope.companies);
      if (!plain && !blocked && request.depth === 'deep' && !approved) {
        await assertDeepLeft(userId);
        const { companies: named } = scope;
        const companies = named.length ? named : board.onBoard;
        const { plan, modelId, prompts, usage } = await runPlanner({ ...copilot, instruments: companies }, deps);
        await steps.flush();
        const record = { modelId, promptRefs: asJson(prompts), ...usage, latencyMs: Date.now() - started };
        if (!plan) {
          await writeRun(ref, record);
          await closeRun(ref, 'CANCELLED', 'cancelled', STOPPED);
          send({ type: 'done', runId, message: await settleStopped(ref) });
          return;
        }
        const message = newPlanMessage(runId, { ...plan, companies: companies.map((c) => ({ id: c.id, name: c.name })) });
        const saved = await complete(ref, conversationId, message, { ...record, status: 'SUCCEEDED', output: asJson({ message }), validation: { outcome: 'PLAN' } });
        log.info('ai.plan', { runId, ms: Date.now() - started, steps: plan.steps.length, costMicroUsd: usage.costMicroUsd });
        if (saved) send({ type: 'plan', runId, message });
        send({ type: 'done', runId, message: saved ? message : await settleStopped(ref) });
        return;
      }
      let outcome: CopilotOutcome;
      const said = documents.length && gate.action === 'ALLOW' && asksWhatFollowed(request.question) ? await whatFollowed(userId, request.question, documents) : documents.length && asksForWarnings(request.question) ? await warningsOf(userId, documents) : null;
      if (said) outcome = said;
      else if (plain) outcome = plain;
      else if (blocked) {
        send({ type: 'progress', stage: 'reading', label: documents.length ? 'Looking through what you asked about' : 'Collecting reported figures and filing passages' });
        const { companies: named } = scope;
        // A follow-up that names no company is about the ones on the board.
        outcome = await factsOnly({ ...copilot, instruments: named.length || copilot.strangers?.length ? named : board.onBoard }, deps, blocked);
        if (!documents.length) outcome = await drawWithoutAi(named, outcome, board, request.question, many);
      } else {
        await billingService.debitForRun({ userId, runId, depth: request.depth });
        // Which charts a comparison of many needs does not depend on a model, so the reader sees them while it still writes.
        const drawn = many ? layOut({ question: request.question, companies: scope.companies, focus: many.focus?.id, change: many.change, level: many.level, citations: [], evidence: { facts: [], passages: [], injectionsRemoved: 0 } }, board).catch((e: unknown) => log.error('ai.board_failed', { error: e instanceof Error ? e.name : 'unknown' })) : null;
        [outcome] = await Promise.all([runCopilot(copilot, deps), drawn]);
        if (approved && !outcome.cancelled && !controller.signal.aborted) outcome = await drawReport(approved, scope.companies, outcome, board, request.question);
        else if (!outcome.cancelled && !controller.signal.aborted && !board.change && !documents.length) {
          // The model could not answer. The figures shown instead get a board as well.
          outcome = outcome.outcome === 'FACTS_ONLY' ? await drawWithoutAi(scope.companies, outcome, board, request.question, many) : await drawUndrawn(request.question, scope.companies, outcome, board, deps);
        }
      }
      if (outcome.answer.followUps.length) outcome = await withoutUnlisted(outcome, deps.market);
      if (!documents.length && !outcome.cancelled) {
        const beside = await besideAnswer(outcome, request.question, userId).catch((e: unknown) => { log.error('ai.beside_failed', { error: e instanceof Error ? e.name : 'unknown' }); return []; });
        if (beside.length) outcome = { ...outcome, answer: { ...outcome.answer, gaps: [...outcome.answer.gaps, ...beside] } };
      }
      await steps.flush();
      const usage = { modelId: outcome.modelId, promptRefs: asJson(outcome.prompts), ...outcome.usage, evidence: asJson(outcome.evidence), latencyMs: Date.now() - started };
      if (outcome.cancelled || controller.signal.aborted) {
        // Counts only: evidence of a stopped answer has no use, and the run may no longer be this user's.
        await writeRun(ref, { modelId: outcome.modelId, ...outcome.usage, latencyMs: usage.latencyMs });
        // Usually the person already closed the run from another request. Settling twice is harmless.
        await closeRun(ref, 'CANCELLED', 'cancelled', STOPPED);
        send({ type: 'done', runId, message: await settleStopped(ref) });
        return;
      }
      const charged = !blocked && outcome.chargeable;
      const message = { ...toMessage(withAsked(outcome, scope), charged, board.change), ...(documents.length ? {} : lacking(absent.length ? { ...scope, unlisted: [...absent] } : scope, outcome.meant)) };
      const saved = await complete(ref, conversationId, message, {
        ...usage, status: outcome.outcome === 'TRIMMED' ? 'TRIMMED' : 'SUCCEEDED', error: outcome.validation.reason, validation: asJson(outcome.validation),
        output: asJson({ message, thesisDraft: outcome.thesisDraft }),
      }, documentsBehind(outcome, documents));
      if (saved && !charged && !blocked) await refund(runId, outcome.validation.outcome.toLowerCase());
      // Stopped while the answer was being saved.
      const stopped = saved ? null : await settleStopped(ref);
      log.info('ai.run', { runId, depth: request.depth, outcome: outcome.outcome, charged, ms: Date.now() - started, costMicroUsd: outcome.usage.costMicroUsd, issues: outcome.validation.issues.length });
      send({ type: 'done', runId, message: stopped ?? (saved || message) });
    } catch (error) {
      await steps.flush().catch(() => undefined);
      const known = error instanceof AppError ? error : null;
      const failed = withBoardNote({ type: 'error' as const, message: known?.message ?? 'Something went wrong on our side. It did not use your allowance. Please try again.', charged: false }, Boolean(desk?.change));
      await closeRun(ref, 'FAILED', known?.code ?? (error instanceof Error ? error.name : 'unknown'), failed);
      // Money already spent on models still counts towards the budget.
      if (steps.costMicroUsd) await writeRun(ref, { costMicroUsd: steps.costMicroUsd }).catch(() => undefined);
      log.error('ai.run_failed', { runId, code: known?.code ?? 'INTERNAL', error: error instanceof Error ? error.name : 'unknown' });
      send({ type: 'error', code: known?.code ?? 'INTERNAL', message: failed.message });
    } finally {
      stopWatching();
      input.signal.removeEventListener('abort', onAbort);
    }
  }

  return { ask, status: () => { const s = aiStatus(); return { configured: available(), reason: s.reason }; } };
}
