'use client';
import { useState } from 'react';
import { CompanySearch } from '@/components/shell/company-search';
import { Button } from '@/components/ui/button';
import { Combobox } from '@/components/ui/combobox';
import { Dialog, DialogClose } from '@/components/ui/dialog';
import { DropdownMenu } from '@/components/ui/dropdown-menu';
import { Popover } from '@/components/ui/popover';
import { Sheet } from '@/components/ui/sheet';
import { textLink } from '@/components/ui/styles';
import { Tabs } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { Tooltip } from '@/components/ui/tooltip';

const SECTORS = ['Textiles', 'Banks', 'Software', 'Chemicals'];

export function ClientDemos() {
  const toast = useToast();
  const [sector, setSector] = useState<string | null>(null);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Dialog
          title="Delete thesis" description="This cannot be undone." trigger={<Button variant="secondary">Open dialog</Button>}
          footer={<><DialogClose render={<Button variant="secondary" />}>Cancel</DialogClose><DialogClose render={<Button variant="danger" />}>Delete</DialogClose></>}
        >The reasons and check history will be removed.</Dialog>
        <Sheet title="Filters" trigger={<Button variant="secondary">Open sheet</Button>}>Sheet content.</Sheet>
        <Popover title="ROCE" trigger="What is ROCE?" triggerClassName={`min-h-11 ${textLink}`}>Yearly return on the money used in the business.</Popover>
        <Tooltip content="Copies the link"><Button variant="secondary">Hover for tooltip</Button></Tooltip>
        <DropdownMenu trigger="Menu" triggerClassName="min-h-11 rounded-md border border-rule-strong px-4 font-semibold" items={[{ type: 'link', label: 'Settings', href: '/settings' }, { type: 'separator' }, { label: 'Say hello', onSelect: () => toast({ title: 'Hello' }) }]} />
        <Button variant="secondary" onClick={() => toast({ title: 'Thesis saved', description: 'We will check it on the next filing.' })}>Show toast</Button>
      </div>
      <Tabs label="Company sections" tabs={[{ value: 'o', label: 'Overview', content: 'Overview panel' }, { value: 'f', label: 'Financials', content: 'Financials panel' }, { value: 'v', label: 'Valuation', content: 'Valuation panel' }]} />
      <Combobox label="Sector" items={SECTORS} getKey={(s) => s} getLabel={(s) => s} value={sector} onValueChange={setSector} placeholder="Type to filter" className="max-w-sm" />
      <CompanySearch hideLabel={false} className="max-w-sm" />
    </>
  );
}
