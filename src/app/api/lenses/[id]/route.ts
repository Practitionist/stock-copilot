import { route } from '@/server/lib/route';
import { deleteLens, getLensForAdmin } from '@/server/lenses';
export const GET = route<never, readonly ['business_admin'], { id: string }>({ access: ['business_admin'] }, ({ params }) => getLensForAdmin(params.id));
export const DELETE = route<never, readonly ['business_admin'], { id: string }>({ access: ['business_admin'] }, ({ user, params }) => deleteLens(user.id, params.id));
