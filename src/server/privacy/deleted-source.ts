import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import type { Tx } from '@/server/db';
import { redactSource, type DeletedSource } from './redact';

const json = (v: unknown) => v as Prisma.InputJsonValue;
const jsonOrNull = (v: unknown) => (v === null ? Prisma.DbNull : json(v));

/** Call in the transaction that deletes the document, while its text can still be read. Returns how many records changed. */
export async function removeSourceQuotes(tx: Tx, userId: string, filing: { id: string; title: string }): Promise<number> {
  const chunks = await tx.documentChunk.findMany({ where: { filingId: filing.id }, orderBy: { ordinal: 'asc' }, select: { text: true } });
  const source: DeletedSource = { filingId: filing.id, title: filing.title, text: chunks.map((c) => c.text).join(' ') };
  const ids = (rows: { id: string }[]) => ({ id: { in: rows.map((r) => r.id) } });

  // Everything that quotes a document also names it by id, so the id finds every record to change.
  const messages = await tx.message.findMany({ where: ids(await tx.$queryRaw`SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = ${userId} AND position(${filing.id} IN m.content::text) > 0`) });
  for (const m of messages) await tx.message.update({ where: { id: m.id }, data: { content: json(redactSource(m.content, source)) } });

  const runs = await tx.aiRun.findMany({ where: ids(await tx.$queryRaw`SELECT id FROM ai_runs WHERE user_id = ${userId} AND position(${filing.id} IN concat(evidence::text, output::text, validation::text)) > 0`), select: { id: true, evidence: true, output: true, validation: true } });
  for (const { id, ...r } of runs) {
    const clean = redactSource(r, source); // together, so a quote cited in one part is found in the others
    await tx.aiRun.update({ where: { id }, data: { evidence: json(clean.evidence ?? {}), output: jsonOrNull(clean.output), validation: jsonOrNull(clean.validation) } });
  }

  const checks = await tx.thesisCheck.findMany({ where: ids(await tx.$queryRaw`SELECT k.id FROM thesis_checks k JOIN thesis_claims c ON c.id = k.claim_id JOIN theses t ON t.id = c.thesis_id WHERE t.user_id = ${userId} AND position(${filing.id} IN k.evidence::text) > 0`), select: { id: true, evidence: true, explanation: true } });
  for (const { id, ...k } of checks) {
    const clean = redactSource(k, source);
    await tx.thesisCheck.update({ where: { id }, data: { evidence: json(clean.evidence), explanation: clean.explanation } });
  }
  // Quotes on a board are positions in the document, so they go with it. Notes hold words, in every saved version.
  const versions = await tx.$queryRaw<{ boardId: string; version: number; operations: unknown; state: unknown }[]>`SELECT v.board_id AS "boardId", v.version, v.operations, v.state FROM board_versions v JOIN boards b ON b.id = v.board_id WHERE b.user_id = ${userId} AND position(${filing.id} IN concat(v.operations::text, v.state::text)) > 0`;
  for (const { boardId, version, ...v } of versions) {
    const clean = redactSource(v, source);
    await tx.boardVersion.update({ where: { boardId_version: { boardId, version } }, data: { operations: json(clean.operations), state: json(clean.state) } });
  }
  return messages.length + runs.length + checks.length + versions.length;
}
