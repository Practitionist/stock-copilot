/**
 * What outlives a deleted account, for how long, and why.
 */
export interface RetentionRule {
  id: 'PROCESSING_LOG' | 'CONSENT_PROOF' | 'PRIVACY_REQUEST' | 'FINANCIAL' | 'STAFF_AUDIT';
  label: string;
  /** What is left in the record once the person is removed from it. */
  keeps: string;
  years: number;
  /** Applies instead of `years` once a SEBI Research Analyst registration is on file. */
  yearsWhenRegistered?: number;
  basis: string;
}

export const RETENTION: Record<RetentionRule['id'], RetentionRule> = {
  PROCESSING_LOG: { id: 'PROCESSING_LOG', label: 'AI run log', keeps: 'Time, type, model, size and cost of each run. Your question, the answer, the sources and your identity are removed.', years: 1, yearsWhenRegistered: 5, basis: 'DPDP Rules 2025, rule 8(3): processing logs for one year. SEBI Research Analyst Regulations: records for five years once registered.' },
  CONSENT_PROOF: { id: 'CONSENT_PROOF', label: 'Consent history', keeps: 'What was agreed to or withdrawn, the notice version and the time, without your identity.', years: 1, yearsWhenRegistered: 5, basis: 'DPDP Act 2023, section 6(10): we must be able to show that consent was given.' },
  PRIVACY_REQUEST: { id: 'PRIVACY_REQUEST', label: 'Privacy requests', keeps: 'Type, dates and result of each request, including this deletion. Anything you wrote is removed.', years: 1, yearsWhenRegistered: 5, basis: 'DPDP Rules 2025: proof that requests were answered in time.' },
  FINANCIAL: { id: 'FINANCIAL', label: 'Payment records', keeps: 'Amount, date, item, status and the payment gateway reference, without your identity.', years: 8, basis: 'Companies Act 2013, section 128(5): books of account for eight financial years.' },
  STAFF_AUDIT: { id: 'STAFF_AUDIT', label: 'Staff action log', keeps: 'Changes our staff made to the account, under its internal id only. The free-text reason is removed.', years: 1, yearsWhenRegistered: 5, basis: 'DPDP Rules 2025, rule 6: access and change logs kept to investigate misuse.' },
};

export const yearsFor = (rule: RetentionRule, registered: boolean) => (registered && rule.yearsWhenRegistered) || rule.years;
/** The latest creation date that is now old enough to delete. */
export function purgeBefore(rule: RetentionRule, registered: boolean, now: Date): Date {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - yearsFor(rule, registered));
  return cutoff;
}
