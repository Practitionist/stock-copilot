import type { Metadata } from 'next';
import { DeletedReport } from '@/features/settings/deleted-report';

export const metadata: Metadata = { title: 'Your account is deleted', robots: { index: false } };

/** Where someone lands after deleting their account: signed out, with the list of what was kept. */
export default function AccountDeletedPage() { return <DeletedReport />; }
