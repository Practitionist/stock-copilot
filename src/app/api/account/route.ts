import { getAccount } from '@/server/auth/account';
import { route } from '@/server/lib/route';

/** `needsTwoFactor` is true for staff who must set up two-factor before any staff page opens. */
export const GET = route({ access: 'session' }, async ({ user, identity }) => ({ ...(await getAccount(user.id)), needsTwoFactor: identity.needsTwoFactor }));
