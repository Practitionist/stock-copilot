import 'server-only';
import { messageContentSchema, type ClaimStatus } from '@/contracts';
import { Prisma } from '@/generated/prisma/client';
import { DELETED_NOTE } from '@/server/ai/policy/notes';
import { db, type Tx } from '@/server/db';
import { nextClaimStatus, rollUp } from '@/server/thesis/check';
import { CODE_VERDICTS } from '@/server/thesis/verdicts';
import { copiesOf, GONE, LEFTOVER, redactSource, SOURCE_DELETED, withoutCopies, type DeletedSource } from './redact';

const json = (v: unknown) => v as Prisma.InputJsonValue;
const jsonOrNull = (v: unknown) => (v === null || v === undefined ? Prisma.DbNull : json(v));
type Found = { id: string }[];
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The record of a run that was given the document: what the checker noted, and a thesis it drafted, may repeat it in other words. */
function forgetRun(run: { input: unknown; evidence: unknown; output: unknown; validation: unknown }, source: DeletedSource, removed: Set<string>) {
  const clean = redactSource(run, source, { used: true, removed }), { output, validation, input } = clean;
  const draft = isRecord(run.output) && isRecord(run.output.thesisDraft) ? run.output.thesisDraft : null;
  // A condition on one of our measures is checked by code and holds nothing of the document.
  if (draft) for (const text of [draft.title, draft.summary, ...(Array.isArray(draft.claims) ? draft.claims.filter((c) => isRecord(c) && c.kind === 'TEXT').map((c) => (c as { text: unknown }).text) : [])]) if (typeof text === 'string') removed.add(text);
  return {
    evidence: clean.evidence ?? {},
    // Other work, such as a check of a thesis, keeps no message. Then nothing of its result is kept.
    output: isRecord(output) ? ('message' in output ? { ...output, ...('thesisDraft' in output ? { thesisDraft: null } : {}) } : {}) : output,
    validation: isRecord(validation) && Array.isArray(validation.issues) ? { ...validation, issues: validation.issues.map((i) => (isRecord(i) ? { ...i, detail: SOURCE_DELETED } : i)) } : validation,
    input: isRecord(input) && Array.isArray(input.documentIds) ? { ...input, documentIds: input.documentIds.filter((id) => id !== source.filingId) } : input,
  };
}

/** Runs of a person, or of everybody for the leftovers. */
const of = (column: Prisma.Sql, userId: string | null) => (userId === null ? Prisma.sql`TRUE` : Prisma.sql`${column} = ${userId}`);

/** Takes the document out of everything the person has saved. `names`: how to find a record that speaks of it, from its JSON as text. */
async function forget(tx: Tx, userId: string | null, source: DeletedSource, chunkIds: readonly string[]): Promise<number> {
  const removed = new Set<string>(), leftover = source.filingId === GONE;
  const ids = (rows: Found) => ({ id: { in: rows.map((r) => r.id) } });
  const has = (text: Prisma.Sql) => (leftover ? Prisma.sql`position('"filingId": "deleted"' IN ${text}) > 0 AND position(${DELETED_NOTE} IN ${text}) = 0` : Prisma.sql`position(${source.filingId} IN ${text}) > 0`);
  let changed = 0;

  // Of a leftover the id is gone, but the record still says that something was.
  const ran = Prisma.sql`concat(input::text, evidence::text, output::text, validation::text)`;
  // Everything that was written with the document names it by id, in the answer or in the record of its run. A check of a thesis names its passages.
  const runs = await tx.aiRun.findMany({ where: ids(await tx.$queryRaw<Found>`SELECT id FROM ai_runs WHERE ${of(Prisma.sql`user_id`, userId)} AND ${leftover ? Prisma.sql`evidence @? '$.passages[*] ? (@.deleted == true)' AND output @? '$.message ? (@.type == "answer")' AND position(${DELETED_NOTE} IN output::text) = 0` : Prisma.sql`(${has(ran)} OR input->'passages' ?| ${[...chunkIds]}::text[])`}`), select: { id: true, input: true, evidence: true, output: true, validation: true } });
  const messages = await tx.message.findMany({ where: ids(await tx.$queryRaw<Found>`SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE ${of(Prisma.sql`c.user_id`, userId)} AND ((${has(Prisma.sql`m.content::text`)}) OR (m.role = 'assistant' AND m.run_id = ANY(${runs.map((r) => r.id)})))`) });
  const withIt = new Set(runs.map((r) => r.id));
  for (const { id, ...r } of runs) {
    const clean = forgetRun(r, source, removed);
    await tx.aiRun.update({ where: { id }, data: { input: json(clean.input), evidence: json(clean.evidence), output: jsonOrNull(clean.output), validation: jsonOrNull(clean.validation) } });
    changed += 1;
  }
  for (const m of messages) {
    await tx.message.update({ where: { id: m.id }, data: { content: json(redactSource(m.content, source, { used: m.runId !== null && withIt.has(m.runId), removed })) } });
    changed += 1;
  }

  const checks = await tx.thesisCheck.findMany({ where: ids(await tx.$queryRaw<Found>`SELECT k.id FROM thesis_checks k JOIN thesis_claims c ON c.id = k.claim_id JOIN theses t ON t.id = c.thesis_id WHERE ${of(Prisma.sql`t.user_id`, userId)} AND ${leftover ? Prisma.sql`position('"filingId": "deleted"' IN k.evidence::text) > 0 AND k.explanation <> ${SOURCE_DELETED}` : has(Prisma.sql`k.evidence::text`)}`), select: { id: true, claimId: true, evidence: true, explanation: true } });
  for (const k of checks) {
    if (!CODE_VERDICTS.has(k.explanation)) removed.add(k.explanation);
    await tx.thesisCheck.update({ where: { id: k.id }, data: { evidence: json(redactSource(k.evidence, source)), explanation: SOURCE_DELETED, result: 'NO_DATA', observed: null } });
    changed += 1;
  }
  await settleClaims(tx, checks);

  // Quotes on a board are positions in the document, so they go with it. Their headings and the notes hold words, in every saved version.
  const oldNote = Prisma.sql`'$.** ? (@.type == "note" && @.text != "Source deleted" && exists(@.citations[*] ? (@.filingId == "deleted")))'::jsonpath`;
  const onBoard = (a: Prisma.Sql) => (leftover ? Prisma.sql`${a} @? ${oldNote}` : Prisma.sql`(position(${source.filingId} IN ${a}::text) > 0 OR jsonb_path_query_array(${a}, '$.**.chunkId') ?| ${[...chunkIds]}::text[])`);
  const chunks = new Set(chunkIds);
  const untitled = <T>(v: T): T => { if (Array.isArray(v)) return v.map(untitled) as T; if (!isRecord(v)) return v; const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, untitled(x)])); if (v.type === 'quotes' && Array.isArray(v.passages) && v.passages.some((p) => isRecord(p) && chunks.has(String(p.chunkId)))) delete out.title; return out as T; };
  const clear = (v: unknown) => untitled(redactSource(v, source, { removed }));
  const versions = await tx.$queryRaw<Version[]>`SELECT v.board_id AS "boardId", v.version, v.operations, v.state FROM board_versions v JOIN boards b ON b.id = v.board_id WHERE ${of(Prisma.sql`b.user_id`, userId)} AND (${onBoard(Prisma.sql`v.operations`)} OR ${onBoard(Prisma.sql`v.state`)})`;
  changed += await saveVersions(tx, versions.map((v) => ({ ...v, operations: clear(v.operations), state: clear(v.state) })));
  const shares = await tx.$queryRaw<{ boardId: string; state: unknown }[]>`SELECT s.board_id AS "boardId", s.state FROM board_shares s JOIN boards b ON b.id = s.board_id WHERE ${of(Prisma.sql`b.user_id`, userId)} AND ${onBoard(Prisma.sql`s.state`)}`;
  for (const s of shares) { await tx.boardShare.update({ where: { boardId: s.boardId }, data: { state: json(clear(s.state)) } }); changed += 1; }

  return changed + (userId === null ? 0 : await forgetCopies(tx, userId, source, removed));
}

interface Version { boardId: string; version: number; operations: unknown; state: unknown }
const AT_ONCE = 100;
/** Many in one trip: a board keeps up to 200 versions, and a quote may be in all of them. */
async function saveVersions(tx: Tx, all: readonly Version[]): Promise<number> {
  for (let i = 0; i < all.length; i += AT_ONCE) {
    const some = all.slice(i, i + AT_ONCE);
    await tx.$executeRaw`UPDATE board_versions AS v SET operations = x.operations::jsonb, state = x.state::jsonb
      FROM unnest(${some.map((v) => v.boardId)}::text[], ${some.map((v) => v.version)}::int[], ${some.map((v) => JSON.stringify(v.operations))}::text[], ${some.map((v) => JSON.stringify(v.state))}::text[]) AS x (board_id, version, operations, state)
      WHERE v.board_id = x.board_id AND v.version = x.version`;
  }
  return all.length;
}

/** A result that rested on the document no longer counts. The reason goes back to what the checks that are left say. */
async function settleClaims(tx: Tx, checks: readonly { id: string; claimId: string }[]): Promise<void> {
  const claims = await tx.thesisClaim.findMany({ where: { id: { in: checks.map((k) => k.claimId) } }, select: { id: true, thesisId: true, checks: { orderBy: { checkedAt: 'asc' }, select: { id: true, result: true } } } });
  const lost = new Set(checks.map((k) => k.id));
  for (const c of claims) await tx.thesisClaim.update({ where: { id: c.id }, data: { status: c.checks.filter((k) => !lost.has(k.id)).reduce<ClaimStatus>((s, k) => nextClaimStatus(s, k.result as ClaimStatus), 'UNCHECKED') } });
  for (const id of new Set(claims.map((c) => c.thesisId))) {
    const thesis = await tx.thesis.findUniqueOrThrow({ where: { id }, select: { status: true, claims: { select: { status: true } } } });
    if (thesis.status !== 'ARCHIVED') await tx.thesis.update({ where: { id }, data: { status: rollUp(thesis.claims.map((c) => c.status as ClaimStatus)) } });
  }
}

/** Sentences of those answers that were carried elsewhere: into a thesis, a note of the person's own, a later message. */
async function forgetCopies(tx: Tx, userId: string, source: DeletedSource, removed: ReadonlySet<string>): Promise<number> {
  const copies = copiesOf(removed), words = (v: string) => withoutCopies(redactSource(v, source), copies);
  let changed = 0;
  for (const t of await tx.thesis.findMany({ where: { userId }, select: { id: true, title: true, summary: true, claims: { select: { id: true, text: true } } } })) {
    const [title, summary] = [words(t.title), words(t.summary)];
    if (title !== t.title || summary !== t.summary) { await tx.thesis.update({ where: { id: t.id }, data: { title, summary } }); changed += 1; }
    for (const c of t.claims) if (words(c.text) !== c.text) { await tx.thesisClaim.update({ where: { id: c.id }, data: { text: words(c.text) } }); changed += 1; }
  }
  // A question is the person's own, and so is the name of the conversation it began. Only the document's title and quotes go.
  for (const c of await tx.conversation.findMany({ where: { userId }, select: { id: true, title: true } })) { const title = redactSource(c.title, source); if (title !== c.title) { await tx.conversation.update({ where: { id: c.id }, data: { title } }); changed += 1; } }
  if (!copies.length) return changed;
  const versions = await tx.$queryRaw<Version[]>`SELECT v.board_id AS "boardId", v.version, v.operations, v.state FROM board_versions v JOIN boards b ON b.id = v.board_id WHERE b.user_id = ${userId} AND v.state @? '$.** ? (@.type == "note")'`;
  changed += await saveVersions(tx, versions.flatMap((v) => { const clean = withoutCopies(v, copies); return same(clean, v) ? [] : [clean]; }));
  for (const s of await tx.boardShare.findMany({ where: { board: { userId } }, select: { boardId: true, state: true } })) { const clean = withoutCopies(s.state, copies); if (!same(clean, s.state)) { await tx.boardShare.update({ where: { boardId: s.boardId }, data: { state: json(clean) } }); changed += 1; } }
  for (const m of await tx.message.findMany({ where: { conversation: { userId }, role: 'assistant' }, select: { id: true, content: true } })) { const clean = withoutCopies(m.content, copies); if (!same(clean, m.content)) { await tx.message.update({ where: { id: m.id }, data: { content: json(clean) } }); changed += 1; } }
  // The record of an answer holds it a second time, and so may that of a later one that repeated it.
  for (const r of await tx.aiRun.findMany({ where: { userId, output: { not: Prisma.DbNull } }, select: { id: true, output: true, validation: true } })) { const old = { output: r.output, validation: r.validation }, clean = withoutCopies(old, copies); if (!same(clean, old)) { await tx.aiRun.update({ where: { id: r.id }, data: { output: jsonOrNull(clean.output), validation: jsonOrNull(clean.validation) } }); changed += 1; } }
  for (const n of await tx.notification.findMany({ where: { userId, type: 'THESIS_CHANGED' }, select: { id: true, body: true } })) if (words(n.body) !== n.body) { await tx.notification.update({ where: { id: n.id }, data: { body: words(n.body) } }); changed += 1; }
  return changed;
}

/** Call in the transaction that deletes the document, while its text can still be read. Returns how many records changed. */
export async function removeSource(tx: Tx, userId: string, filing: { id: string; title: string }): Promise<number> {
  // An answer that is being saved at this moment waits for this, or this waits for it. See `stillThere`.
  await tx.$queryRaw`SELECT id FROM filings WHERE id = ${filing.id} FOR UPDATE`;
  const chunks = await tx.documentChunk.findMany({ where: { filingId: filing.id }, orderBy: { ordinal: 'asc' }, select: { id: true, text: true } });
  return forget(tx, userId, { filingId: filing.id, title: filing.title, text: chunks.map((c) => c.text).join(' ') }, chunks.map((c) => c.id));
}

/** Answers whose document was deleted when only its quotes were removed. Repeating it changes nothing. */
export const removeLeftovers = (): Promise<number> => db.$transaction((tx) => forget(tx, null, LEFTOVER, []), { timeout: 120_000 });

/** Which of these documents are gone. Holds the others until the transaction ends. Call it first in the transaction, in the order a deletion takes them. */
export async function goneOf(tx: Tx, ids: readonly string[]): Promise<string[]> {
  if (!ids.length) return [];
  const there = new Set((await tx.$queryRaw<Found>`SELECT id FROM filings WHERE id = ANY(${[...ids]}) ORDER BY id FOR KEY SHARE`).map((f) => f.id));
  return ids.filter((id) => !there.has(id));
}

/** For an answer that is about to be saved: without the documents that were deleted while it was written. Holds the others until it is saved. */
export async function stillThere<T extends { message: unknown; run: Parameters<typeof forgetRun>[0] }>(tx: Tx, given: T, used: readonly string[]): Promise<T> {
  return (await goneOf(tx, used)).reduce((g, id) => {
    const source = { filingId: id, title: '', text: '' };
    return { ...g, message: messageContentSchema.parse(redactSource(g.message, source, { used: true })), run: { ...g.run, ...forgetRun(g.run, source, new Set()) } };
  }, given);
}
