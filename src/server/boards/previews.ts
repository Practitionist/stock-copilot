import 'server-only';
import { fromMetrics } from '@/components/charts/from-metrics';
import { METRIC_BY_KEY, boardSchema, type Board } from '@/contracts';
import { shortName } from '@/features/company/name';
import { companiesOf } from '@/lib/board/rules';
import { db } from '@/server/db';
import { toRef } from '@/server/market/instruments';
import { getHistory } from '@/server/market/metrics';

export interface PreviewLine { name: string; color: number; values: (number | null)[] }
export interface BoardPreview { id: string; conversationId: string; title: string; updatedAt: string; companies: string[]; blockCount: number; /** The first chart in small. Null when there is nothing to draw. */ picture: { label: string; lines: PreviewLine[] } | null }

const YEARS = 8, LINES = 4;
/** What the small picture is of: the first chart, or else the first measure on the board. */
function subject(board: Board): { key: string; ids: string[] } | null {
  const block = board.blocks.find((b) => b.type === 'chart') ?? board.blocks.find((b) => b.type === 'tiles' || b.type === 'compare');
  return block && 'metricKeys' in block ? { key: block.metricKeys[0], ids: companiesOf(block, board).slice(0, LINES) } : null;
}

/** The newest boards with a small real chart each. Two trips, however many boards. */
export async function boardPreviews(userId: string, limit: number): Promise<BoardPreview[]> {
  const rows = await db.$queryRaw<{ id: string; conversationId: string; title: string; updatedAt: Date; state: unknown }[]>`
    SELECT b.id, b.conversation_id AS "conversationId", b.title, b.updated_at AS "updatedAt", v.state
    FROM boards b JOIN board_versions v ON v.board_id = b.id AND v.version = b.version WHERE b.user_id = ${userId} ORDER BY b.updated_at DESC, b.id LIMIT ${limit}`;
  const boards = rows.flatMap((r) => { const state = boardSchema.safeParse(r.state); return state.success ? [{ ...r, board: state.data, about: subject(state.data) }] : []; });
  const history = await getHistory([...new Set(boards.flatMap((b) => b.board.companyIds))], [...new Set(boards.flatMap((b) => b.about?.key ?? []))], ['ANNUAL']);
  const found = new Map(history.map((h) => [h.instrument.id, { name: shortName(toRef(h.instrument)), points: h.points }]));
  return boards.map(({ board, about, id, conversationId, title, updatedAt }) => {
    const lines = (about?.ids ?? []).flatMap((company): PreviewLine[] => {
      const h = found.get(company);
      const definition = METRIC_BY_KEY.get(about!.key);
      if (!h || !definition) return [];
      // Keeps the place of a year without a report, as the board does.
      const [{ values }] = fromMetrics({ series: [{ definition, latest: null, history: h.points.filter((p) => p.key === about!.key) }], periodType: 'ANNUAL', limit: YEARS }).series;
      return values.filter((v) => v !== null).length > 1 ? [{ name: h.name, color: (board.companyIds.indexOf(company) % 7) + 1, values: [...values] }] : [];
    });
    return {
      id, conversationId, title, updatedAt: updatedAt.toISOString(), blockCount: board.blocks.length, companies: board.companyIds.flatMap((c) => found.get(c)?.name ?? []),
      picture: lines.length ? { label: METRIC_BY_KEY.get(about!.key)?.label ?? '', lines } : null,
    };
  });
}
