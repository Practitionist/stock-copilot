import { route } from '@/server/lib/route';
import { startFromSample, startGuideSchema } from '@/server/samples';

/** 201 when it made a draft, 200 when that guide was there already. */
export const POST = route({ access: ['business_admin'], body: startGuideSchema }, async ({ user, body }) => {
  const started = await startFromSample(user.id, body.sample);
  return Response.json(started, { status: started.made ? 201 : 200 });
});
