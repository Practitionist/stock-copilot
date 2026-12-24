import { completeOnboarding } from '@/server/auth/account';
import { onboardingSchema } from '@/server/auth/account-schema';
import { route } from '@/server/lib/route';

export const POST = route({ access: 'session', body: onboardingSchema }, ({ user, body }) => completeOnboarding(user, body));
