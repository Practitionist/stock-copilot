'use client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

/** Browser calls to /api/auth. When sign-in needs a code, the user is sent to /two-factor. */
export const authClient = createAuthClient({
  plugins: [twoFactorClient({ onTwoFactorRedirect: () => { window.location.assign(`/two-factor${window.location.search}`); } })],
});
export const { signIn, signUp, signOut, useSession, changePassword, updateUser } = authClient;
export { safeCallbackUrl } from '@/server/auth/callback-url';
