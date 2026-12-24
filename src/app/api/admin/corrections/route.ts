import { createCorrection, listCorrections } from '@/server/admin';
import { correctionSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const GET = route({ access: ['business_admin'] }, () => listCorrections());
export const POST = route({ access: ['business_admin'], body: correctionSchema }, ({ user, body }) => createCorrection(user.id, body));
