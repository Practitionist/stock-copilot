import { BookOpen, Briefcase, Building2, ChartColumnBig, CreditCard, Eye, FileText, Inbox, type LucideIcon, MessageSquareText, Scale, Settings, ShieldCheck, SlidersHorizontal } from 'lucide-react';

export interface NavItem { href: string; label: string; icon: LucideIcon }
export const PRIMARY_NAV: readonly NavItem[] = [
  { href: '/ask', label: 'Ask', icon: MessageSquareText },
  { href: '/boards', label: 'Boards', icon: ChartColumnBig },
  { href: '/companies', label: 'Companies', icon: Building2 },
  { href: '/screener', label: 'Screener', icon: SlidersHorizontal },
  { href: '/portfolio', label: 'Portfolio', icon: Briefcase },
];
export const MORE_NAV: readonly NavItem[] = [
  { href: '/theses', label: 'Theses', icon: BookOpen },
  { href: '/watchlists', label: 'Watchlists', icon: Eye },
  { href: '/compare', label: 'Compare', icon: Scale },
  { href: '/documents', label: 'My documents', icon: FileText },
  { href: '/inbox', label: 'Inbox', icon: Inbox },
  { href: '/billing', label: 'Plan and billing', icon: CreditCard },
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/settings/privacy', label: 'Privacy centre', icon: ShieldCheck },
];
/** Phone bottom bar: these four plus More. A screen from 640 px wide has room for all of PRIMARY_NAV. */
export const PHONE_NAV = PRIMARY_NAV.slice(0, 4);
