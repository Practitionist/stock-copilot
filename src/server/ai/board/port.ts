import 'server-only';
import { boardCompanies, measuresWithFigures } from '@/server/boards/companies';
import { locateQuotes } from '@/server/boards/quotes';
import { commitChange, insertBoard, loadBoard, moveTo } from '@/server/boards/store';
import type { BoardPort } from './desk';

export function boardPort({ userId, runId, conversationId }: { userId: string; runId: string; conversationId: string }): BoardPort {
  const writer = { userId, runId, by: 'COPILOT' as const };
  return {
    load: () => loadBoard(userId, { conversationId }),
    async save(from, start, change) {
      if (from) { const version = await commitChange(writer, from.id, from.version, change); return version === null ? null : { id: from.id, version }; }
      return insertBoard(writer, conversationId, start, change);
    },
    step: (direction, from) => moveTo(direction, writer, from.id, from.version),
    companies: (ids) => boardCompanies(ids, userId),
    held: (ids) => measuresWithFigures(ids, userId),
    locate: (refs) => locateQuotes(refs, userId),
  };
}
