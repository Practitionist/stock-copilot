import { deleteCorrection, updateCorrection } from '@/server/admin';
import { correctionPatchSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const PATCH = route({ access: ['business_admin'], body: correctionPatchSchema }, ({ user, body, params }) => updateCorrection(user.id, params.id, body));
export const DELETE = route({ access: ['business_admin'] }, ({ user, params }) => deleteCorrection(user.id, params.id));
