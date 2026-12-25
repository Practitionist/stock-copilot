import type { CompanyView } from '@/contracts';
import { AppError } from '@/server/lib/errors';
import { keptMarket } from '@/server/market/kept';

/** Shared data only. The whole company is most of a megabyte to read, so it comes from what is kept and is never sent. */
export async function companyOf(raw: string): Promise<CompanyView> {
  let id = raw;
  try { id = decodeURIComponent(raw); } catch { /* already decoded */ }
  const company = await keptMarket.getCompany(id);
  if (!company) throw new AppError('NOT_FOUND', 'We could not find that company.');
  return company;
}
