import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { db, type Tx } from '@/server/db';
import type { RetentionRule } from './retention';

type Db = Tx | typeof db;
export interface Subject { id: string }

export type CategoryId = 'account' | 'preferences' | 'research' | 'theses' | 'portfolio' | 'documents' | 'notifications' | 'billing' | 'privacy';
interface Table {
  category: CategoryId;
  /** 'delete': gone. Otherwise the named retention rule says what stays, stripped of the person. */
  onErase: 'delete' | RetentionRule['id'];
  load: (db: Db, s: Subject) => Promise<object[]>;
}
/** The call every Prisma model has. The filters differ in type per model; a test runs it for every table. */
interface Reader { findMany(args: { where: object; omit?: object; orderBy?: object }): Promise<object[]> }
const table = (category: CategoryId, onErase: Table['onErase'], model: Uncapitalize<Prisma.ModelName>, where: (s: Subject) => object, extra: { omit?: object; orderBy?: object } = {}): Table => {
  const reader = (d: Db) => d[model] as unknown as Reader;
  return { category, onErase, load: (d, s) => reader(d).findMany({ where: where(s), ...extra }) };
};
const own = (s: Subject) => ({ userId: s.id });
const inUpload = (s: Subject) => ({ filing: { ownerUserId: s.id } });

/**
 * Every table that holds something about a person. A test compares this with the Prisma schema, so a new
 * table that points at a user cannot be left out of the download or the deletion.
 * Secrets (passwords, tokens, two-factor keys) are left out of the download on purpose.
 */
export const USER_TABLES = {
  // Left out: columns from an earlier design that nothing reads. The plan and allowance are in the other tables.
  User: table('account', 'delete', 'user', (s) => ({ id: s.id }), { omit: { planTier: true, creditBalance: true, onboardingStep: true, onboardingPreferences: true } }),
  Session: table('account', 'delete', 'session', own, { omit: { token: true } }),
  Account: table('account', 'delete', 'account', own, { omit: { password: true, accessToken: true, refreshToken: true, idToken: true } }),
  TwoFactor: table('account', 'delete', 'twoFactor', own, { omit: { secret: true, backupCodes: true } }),
  UserPreference: table('preferences', 'delete', 'userPreference', own),
  Conversation: table('research', 'delete', 'conversation', own),
  Message: table('research', 'delete', 'message', (s) => ({ conversation: own(s) }), { orderBy: { createdAt: 'asc' } }),
  Board: table('research', 'delete', 'board', own),
  BoardVersion: table('research', 'delete', 'boardVersion', (s) => ({ board: own(s) }), { orderBy: { version: 'asc' } }),
  // The fingerprint of the address is left out: it is of no use to the person and could be tried against an address.
  BoardShare: table('research', 'delete', 'boardShare', (s) => ({ board: own(s) }), { omit: { tokenHash: true } }),
  AiRun: table('research', 'PROCESSING_LOG', 'aiRun', own),
  AiRunStep: table('research', 'PROCESSING_LOG', 'aiRunStep', (s) => ({ run: own(s) })),
  SavedScreen: table('research', 'delete', 'savedScreen', own),
  Thesis: table('theses', 'delete', 'thesis', own),
  ThesisClaim: table('theses', 'delete', 'thesisClaim', (s) => ({ thesis: own(s) })),
  ThesisCheck: table('theses', 'delete', 'thesisCheck', (s) => ({ claim: { thesis: own(s) } })),
  Watchlist: table('portfolio', 'delete', 'watchlist', own),
  WatchlistItem: table('portfolio', 'delete', 'watchlistItem', (s) => ({ watchlist: own(s) })),
  // What the "What's new" page showed: dates, rule names and ids.
  CompanyLook: table('portfolio', 'delete', 'companyLook', own),
  InvestorPortfolio: table('portfolio', 'delete', 'investorPortfolio', own),
  Holding: table('portfolio', 'delete', 'holding', (s) => ({ portfolio: own(s) })),
  Filing: table('documents', 'delete', 'filing', (s) => ({ ownerUserId: s.id })),
  DocumentChunk: table('documents', 'delete', 'documentChunk', inUpload),
  StatementPeriod: table('documents', 'delete', 'statementPeriod', inUpload),
  ReportRead: table('documents', 'delete', 'reportRead', inUpload),
  ReportStatement: table('documents', 'delete', 'reportStatement', inUpload),
  GuidanceItem: table('documents', 'delete', 'guidanceItem', inUpload),
  Notification: table('notifications', 'delete', 'notification', own),
  Subscription: table('billing', 'delete', 'subscription', own),
  CreditGrant: table('billing', 'delete', 'creditGrant', own),
  UsageEntry: table('billing', 'delete', 'usageEntry', own, { omit: { actorId: true } }),
  Payment: table('billing', 'FINANCIAL', 'payment', own),
  ConsentRecord: table('privacy', 'CONSENT_PROOF', 'consentRecord', own, { orderBy: { createdAt: 'asc' } }),
  PrivacyRequest: table('privacy', 'PRIVACY_REQUEST', 'privacyRequest', own),
  Nominee: table('privacy', 'delete', 'nominee', own),
  AuditLog: table('privacy', 'STAFF_AUDIT', 'auditLog', (s) => ({ OR: [{ target: s.id }, { actorId: s.id }] }), { omit: { actorId: true } }),
} satisfies Partial<Record<Prisma.ModelName, Table>>;
export type UserTable = keyof typeof USER_TABLES;

const mine = (name: string) => (s: Subject) => Prisma.sql`${Prisma.raw(name)} WHERE user_id = ${s.id}`;
const upload = (name: string) => (s: Subject) => Prisma.sql`${Prisma.raw(name)} x JOIN filings f ON f.id = x.filing_id WHERE f.owner_user_id = ${s.id}`;
const child = (name: string, key: string, parent: string) => (s: Subject) => Prisma.sql`${Prisma.raw(`${name} x JOIN ${parent} p ON p.id = x.${key}`)} WHERE p.user_id = ${s.id}`;
/**
 * The same rows as USER_TABLES, for counting them all in one query: forty queries, one after another, took ten
 * seconds from another continent. The type asks for every table and a test compares each count with the rows.
 */
const COUNT_FROM: Record<UserTable, (s: Subject) => Prisma.Sql> = {
  User: (s) => Prisma.sql`better_auth_users WHERE id = ${s.id}`, Session: mine('better_auth_sessions'), Account: mine('better_auth_accounts'), TwoFactor: mine('better_auth_two_factors'),
  UserPreference: mine('user_preferences'), Conversation: mine('conversations'), Message: child('messages', 'conversation_id', 'conversations'), Board: mine('boards'), BoardVersion: child('board_versions', 'board_id', 'boards'), BoardShare: child('board_shares', 'board_id', 'boards'), AiRun: mine('ai_runs'), AiRunStep: child('ai_run_steps', 'run_id', 'ai_runs'),
  SavedScreen: mine('saved_screens'), Thesis: mine('theses'), ThesisClaim: child('thesis_claims', 'thesis_id', 'theses'),
  ThesisCheck: (s) => Prisma.sql`thesis_checks k JOIN thesis_claims c ON c.id = k.claim_id JOIN theses t ON t.id = c.thesis_id WHERE t.user_id = ${s.id}`,
  Watchlist: mine('watchlists'), WatchlistItem: child('watchlist_items', 'watchlist_id', 'watchlists'), CompanyLook: mine('company_looks'), InvestorPortfolio: mine('investor_portfolios'), Holding: child('holdings', 'portfolio_id', 'investor_portfolios'),
  Filing: (s) => Prisma.sql`filings WHERE owner_user_id = ${s.id}`, DocumentChunk: upload('document_chunks'), StatementPeriod: upload('statement_periods'), ReportRead: upload('report_reads'), ReportStatement: upload('report_statements'), GuidanceItem: upload('guidance_items'),
  Notification: mine('user_notifications'), Subscription: mine('subscriptions'), CreditGrant: mine('credit_grants'), UsageEntry: mine('usage_entries'), Payment: mine('payments'),
  ConsentRecord: mine('consent_records'), PrivacyRequest: mine('privacy_requests'), Nominee: mine('nominees'), AuditLog: (s) => Prisma.sql`audit_logs WHERE target = ${s.id} OR actor_id = ${s.id}`,
};
export async function countTables(d: Db, s: Subject): Promise<Map<UserTable, number>> {
  const parts = (Object.keys(COUNT_FROM) as UserTable[]).map((name) => Prisma.sql`SELECT ${name}::text AS name, count(*)::int AS n FROM ${COUNT_FROM[name](s)}`);
  return new Map((await d.$queryRaw<{ name: UserTable; n: number }[]>`${Prisma.join(parts, ' UNION ALL ')}`).map((r) => [r.name, r.n]));
}

/** The columns that hold most of what is written about a person, by the names COUNT_FROM gives the tables. */
const LONG: Partial<Record<UserTable, string>> = {
  Message: 'x.content::text', AiRun: 'input::text, output::text, evidence::text, validation::text', AiRunStep: 'x.input::text, x.output::text', BoardVersion: 'x.state::text, x.operations::text', BoardShare: 'x.state::text',
  DocumentChunk: 'x.text', StatementPeriod: 'x.items::text', ReportRead: 'x.read::text, x.edits::text', ReportStatement: 'x.items::text, x.places::text', GuidanceItem: 'x.quote',
};
const ROW_BYTES = 400;
/** About how large the download is, worked out in the database so that nothing has to be sent to know it. */
export async function exportBytes(d: Db, s: Subject): Promise<number> {
  const parts = (Object.keys(COUNT_FROM) as UserTable[]).map((name) => Prisma.sql`SELECT count(*) * ${ROW_BYTES} + coalesce(sum(octet_length(concat(${Prisma.raw(LONG[name] ?? "''")}))), 0) AS n FROM ${COUNT_FROM[name](s)}`);
  return (await d.$queryRaw<{ n: number }[]>`SELECT sum(n)::float8 AS n FROM (${Prisma.join(parts, ' UNION ALL ')}) t`)[0].n;
}

/** Tables of shared content that staff write. That is company work, not the person's own data. */
export const STAFF_AUTHORED: Partial<Record<Prisma.ModelName, string>> = {
  LensVersion: 'Internal id of the staff member who wrote a shared guide.',
  ModelPortfolio: 'Internal id of the staff member who wrote a shared model portfolio.',
  TestQuestion: 'Holds no id of a person: who wrote, ran or judged it is in the staff action log. Its AI run belongs to nobody either, so it stays when an account is erased.',
};

/** Deletes from the tables with no cascade from the user row. The rest go when the user row does. For use after WITH. */
export const unlinkedDeletes = (s: Subject, email: string): Prisma.Sql => Prisma.sql`
  -- Codes and limits have no user column. Whole values or whole endings are compared, so a short address cannot match inside a longer one.
  codes AS (DELETE FROM better_auth_verifications WHERE value = ${s.id} OR position(to_json(${s.id}::text)::text IN value) > 0 OR lower(value) = lower(${email})
    OR lower(identifier) = lower(${email}) OR right(lower(identifier), length(${email}) + 1) IN ('-' || lower(${email}), ':' || lower(${email}))),
  limits AS (DELETE FROM better_auth_rate_limits WHERE right(key, length(${s.id}) + 1) = ':' || ${s.id})`;
