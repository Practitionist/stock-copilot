import { route } from '@/server/lib/route';
import { getLensForAdmin } from '@/server/lenses';
export const GET = route<never, readonly ['business_admin'], { id: string }>({ access: ['business_admin'] }, ({ params }) => getLensForAdmin(params.id));
