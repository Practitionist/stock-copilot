import { route } from '@/server/lib/route';
import { addVersion, newVersionSchema } from '@/server/lenses';
export const POST = route<typeof newVersionSchema, readonly ['business_admin'], { id: string }>({ access: ['business_admin'], body: newVersionSchema }, async ({ user, params, body }) => Response.json(await addVersion(user.id, params.id, body), { status: 201 }));
