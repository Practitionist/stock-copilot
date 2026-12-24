import type { InstrumentRef } from '@/contracts';

/** components/shell/company-search is a client module, so server components need their own copy. */
export const companyHref = (i: Pick<InstrumentRef, 'exchange' | 'symbol'>) => `/companies/${encodeURIComponent(i.exchange)}/${encodeURIComponent(i.symbol)}`;
