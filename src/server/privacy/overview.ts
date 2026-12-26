import 'server-only';
import type { DataCategory, PrivacyOverview } from '@/contracts';
import { NOTICE_VERSION } from '@/contracts';
import { getAllowance } from '@/server/billing/ledger';
import { db } from '@/server/db';
import { policy } from '@/server/policy';
import { listConsents } from './consent';
import { USER_TABLES, countTables, type CategoryId, type UserTable } from './inventory';
import { RETENTION, yearsFor } from './retention';

const HOST = ['Vercel (hosting)', 'Neon (database and files, in Singapore)'];
const untilDeleted = 'Until you delete it or your account.';
const CATEGORIES: Record<CategoryId, Omit<DataCategory, 'id' | 'count' | 'retention'>> = {
  account: { label: 'Account and sign-in', purpose: 'To let you in and keep your account safe', canDelete: false, processors: [...HOST, 'Google (if you sign in with it)', 'Resend (account emails, when switched on)'] },
  preferences: { label: 'Preferences', purpose: 'To show the market and level of detail you chose', canDelete: false, processors: HOST },
  research: { label: 'Questions, answers, boards, shared links and saved screens', purpose: 'To answer your questions, show your history and show a board to people you give its link', canDelete: true, processors: [...HOST, 'AI model providers, through Vercel AI Gateway'] },
  theses: { label: 'Theses', purpose: 'To check your reasons against new filings', canDelete: true, processors: [...HOST, 'AI model providers, through Vercel AI Gateway'] },
  portfolio: { label: 'Watchlists and holdings', purpose: 'To show your companies and totals', canDelete: true, processors: HOST },
  documents: { label: 'Documents you uploaded', purpose: 'To let you ask about them. Only you can see them', canDelete: true, processors: [...HOST, 'AI model providers, through Vercel AI Gateway'] },
  notifications: { label: 'Alerts', purpose: 'To tell you when something changed', canDelete: true, processors: HOST },
  billing: { label: 'Plan, usage and payments', purpose: 'To provide what you paid for and keep accounts', canDelete: false, processors: [...HOST, 'Razorpay (payments)'] },
  privacy: { label: 'Consent, requests and staff actions', purpose: 'To prove what you agreed to and how we handled your account', canDelete: false, processors: HOST },
};
const tableNames = Object.keys(USER_TABLES) as UserTable[];

function retentionText(category: CategoryId): string {
  const kept = new Set(tableNames.filter((t) => USER_TABLES[t].category === category).map((t) => USER_TABLES[t].onErase).filter((r) => r !== 'delete'));
  const notes = [...kept].map((id) => { const rule = RETENTION[id]; const years = yearsFor(rule, policy().registered); return `${rule.label}: kept for ${years} ${years === 1 ? 'year' : 'years'} after that, without your name. ${rule.keeps}`; });
  return [untilDeleted, ...notes].join(' ');
}

export async function getPrivacyOverview(userId: string): Promise<PrivacyOverview> {
  const [counts, consents, requests, nominee] = await Promise.all([
    countTables(db, { id: userId }), listConsents(userId),
    db.privacyRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }), db.nominee.findUnique({ where: { userId } }),
  ]);
  return {
    categories: (Object.keys(CATEGORIES) as CategoryId[]).map((id) => ({ id, ...CATEGORIES[id], retention: retentionText(id), count: tableNames.filter((t) => USER_TABLES[t].category === id).reduce((n, t) => n + counts.get(t)!, 0) })),
    consents,
    requests: requests.map((r) => ({ id: r.id, type: r.type, status: r.status, dueAt: r.dueAt.toISOString(), createdAt: r.createdAt.toISOString() })),
    nominee: nominee && { name: nominee.name, contact: nominee.contact },
  };
}

/** Everything we hold about the person, by table. Also logs that a download was made. */
export async function exportUserData(userId: string) {
  const data: Record<string, object[]> = {};
  // First, because the first look in a period issues that period's allowance, which the tables below then include.
  const allowance = await getAllowance(userId);
  const plan = await db.plan.findUnique({ where: { id: allowance.planId }, select: { name: true } });
  // Together, but listed in the usual order. The connection pool sets how many run at once.
  const rows = await Promise.all(tableNames.map((name) => USER_TABLES[name].load(db, { id: userId })));
  tableNames.forEach((name, i) => { data[name] = rows[i]; });
  const now = new Date();
  await db.privacyRequest.create({ data: { userId, type: 'EXPORT', status: 'COMPLETED', dueAt: now, completedAt: now } });
  return { generatedAt: now.toISOString(), noticeVersion: NOTICE_VERSION, plan: { name: plan?.name ?? allowance.planId, quickAnswers: allowance.quick, fullReports: allowance.deep, resetsAt: allowance.resetsAt }, leftOut: ['Password, sign-in tokens and two-factor keys, to keep your account safe', 'The original files you uploaded. Their text is here, and you can download the files from Documents'], data };
}
