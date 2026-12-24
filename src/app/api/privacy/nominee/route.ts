import { nomineeSchema } from '@/contracts';
import { route } from '@/server/lib/route';
import { removeNominee, setNominee } from '@/server/privacy';

export const PUT = route({ access: 'session', body: nomineeSchema }, ({ user, body }) => setNominee(user.id, body));
export const DELETE = route({ access: 'session' }, ({ user }) => removeNominee(user.id));
