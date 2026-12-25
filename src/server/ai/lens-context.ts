import 'server-only';
import { db } from '@/server/db';
import { lintLens } from '@/server/lenses/lint';
import { AppError } from '@/server/lib/errors';

/** The live version of a lens. It is linted again here, so a row marked PASSED by any other route still cannot steer the model. */
export async function activeLens(slug: string, forPlan = false) {
  const lens = await db.lens.findUnique({ where: { slug } });
  const version = lens?.activeVersionId ? await db.lensVersion.findFirst({ where: { id: lens.activeVersionId, lensId: lens.id, status: 'PASSED' } }) : null;
  if (!lens || !version || lintLens(version.body, lens.title, lens.description).length > 0) throw new AppError('CONFLICT', forPlan ? 'The guide this plan was made with is no longer available. Ask the question again to get a new plan without it.' : 'That guide is no longer available, so your question was not answered. You can ask it without the guide.');
  return { slug: lens.slug, version: version.version, title: lens.title, body: version.body };
}
