import { textLink } from '@/components/ui/styles';
import { env } from '@/server/env';

/** Who to write to, from the settings. Null until an address is set: we never make one up. */
export function contact() {
  const { GRIEVANCE_CONTACT_EMAIL: email, GRIEVANCE_OFFICER_NAME: officer } = env();
  if (!email) return null;
  return <>Write to {officer ? `${officer}, our grievance officer, at ` : null}<a href={`mailto:${email}`} className={textLink}>{email}</a></>;
}
