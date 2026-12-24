import { updatePrivacyRequest } from '@/server/admin';
import { privacyRequestUpdateSchema } from '@/server/admin/schemas';
import { route } from '@/server/lib/route';

export const PATCH = route({ access: ['business_admin'], body: privacyRequestUpdateSchema }, ({ user, body, params }) => updatePrivacyRequest(user.id, params.id, body));
