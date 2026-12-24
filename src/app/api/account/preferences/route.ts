import { updatePreferences } from '@/server/auth/account';
import { preferencesSchema } from '@/server/auth/account-schema';
import { route } from '@/server/lib/route';

export const PATCH = route({ access: 'session', body: preferencesSchema }, ({ user, body }) => updatePreferences(user.id, body));
