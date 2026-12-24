import { pageFrom, searchCustomers } from '@/server/admin';
import { route } from '@/server/lib/route';

export const GET = route({ access: ['business_admin'] }, ({ req }) => searchCustomers(new URL(req.url).searchParams.get('q') ?? '', pageFrom(req)));
