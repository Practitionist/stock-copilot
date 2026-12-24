'use client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api } from '@/features/settings/client';
import { ErrorText } from '@/features/settings/parts';
import { text, useAdmin } from './use-admin';

export interface PlanRow { id: string; name: string; quickPerMonth: number; deepPerMonth: number; thesisLimit: number; features: string[]; active: boolean }
export interface PriceRow { id: string; interval: string; currency: string; amountMinor: number; razorpayPlanId: string | null; active: boolean }
export interface PackRow { id: string; name: string; unit: string; quantity: number; currency: string; amountMinor: number; validDays: number; active: boolean }

const Reason = () => <Field label="Reason for the change" required><Input name="reason" minLength={5} maxLength={500} /></Field>;
const Num = ({ name, label, value, min = 0, step = '1' }: { name: string; label: string; value: number; min?: number; step?: string }) => (
  <Field label={label} required><Input name={name} type="number" min={min} step={step} defaultValue={value} className="tabular" /></Field>
);
const minor = (data: FormData) => Math.round(Number(text(data, 'amount')) * 100);
const Save = ({ admin, label }: { admin: ReturnType<typeof useAdmin>; label: string }) => (
  <><ErrorText>{admin.error}</ErrorText><div><Button type="submit" variant="secondary" pending={admin.pending} disabled={admin.disabled}>{label}</Button></div></>
);

export function PlanForm({ plan }: { plan: PlanRow }) {
  const admin = useAdmin();
  const submit = admin.submit((data) => api(`/api/admin/plans/${plan.id}`, 'PATCH', {
    name: text(data, 'name'), quickPerMonth: Number(text(data, 'quick')), deepPerMonth: Number(text(data, 'deep')), thesisLimit: Number(text(data, 'theses')),
    features: text(data, 'features').split('\n').map((l) => l.trim()).filter(Boolean), active: data.has('active'), reason: text(data, 'reason'),
  }), `${plan.name} saved`);
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      <Field label="Name" required><Input name="name" defaultValue={plan.name} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Num name="quick" label="Quick answers a month" value={plan.quickPerMonth} />
        <Num name="deep" label="Full reports a month" value={plan.deepPerMonth} />
        <Num name="theses" label="Theses allowed" value={plan.thesisLimit} />
      </div>
      <Field label="What else the plan page lists" hint="One line each. The numbers above are listed by themselves, so leave them out."><Textarea name="features" defaultValue={plan.features.join('\n')} /></Field>
      <Checkbox name="active" label="On sale" defaultChecked={plan.active} />
      <Reason />
      <Save admin={admin} label={`Save ${plan.name}`} />
    </form>
  );
}

export function PriceForm({ price, planName }: { price: PriceRow; planName: string }) {
  const admin = useAdmin();
  const label = `${planName}, ${price.interval === 'YEAR' ? 'yearly' : 'monthly'} ${price.currency}`;
  const submit = admin.submit((data) => {
    const gateway = text(data, 'gateway');
    return api(`/api/admin/prices/${price.id}`, 'PATCH', {
      amountMinor: minor(data), active: data.has('active'), reason: text(data, 'reason'),
      // Left alone unless changed, so a new amount drops the old gateway plan.
      ...(gateway === (price.razorpayPlanId ?? '') ? {} : { razorpayPlanId: gateway || null }),
    });
  }, `${label} saved`);
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3" aria-label={label}>
      <h4 className="text-lg">{price.interval === 'YEAR' ? 'Yearly' : 'Monthly'} price</h4>
      <Num name="amount" label={`Amount with GST (${price.currency})`} value={price.amountMinor / 100} min={1} step="0.01" />
      {price.interval === 'MONTH' ? <Field label="Razorpay plan id" hint="Needed for monthly billing. Changing the amount needs a new Razorpay plan."><Input name="gateway" defaultValue={price.razorpayPlanId ?? ''} /></Field> : null}
      <Checkbox name="active" label="On sale" defaultChecked={price.active} />
      <Reason />
      <Save admin={admin} label="Save price" />
    </form>
  );
}

export function PackForm({ pack }: { pack?: PackRow }) {
  const admin = useAdmin();
  const submit = admin.submit((data, form) => api(`/api/admin/packs/${encodeURIComponent(pack?.id ?? text(data, 'id'))}`, 'PUT', {
    name: text(data, 'name'), unit: text(data, 'unit'), quantity: Number(text(data, 'quantity')), currency: text(data, 'currency'),
    amountMinor: minor(data), validDays: Number(text(data, 'validDays')), active: data.has('active'), reason: text(data, 'reason'),
  }).then(() => { if (!pack) form.reset(); }), 'Top-up saved');
  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-3">
      {pack ? null : <Field label="Id" hint="Small letters, numbers, dashes. It cannot be changed." required><Input name="id" maxLength={64} /></Field>}
      <Field label="Name" required><Input name="name" defaultValue={pack?.name} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Gives"><Select name="unit" defaultValue={pack?.unit ?? 'QUICK'} options={[{ value: 'QUICK', label: 'Quick answers' }, { value: 'DEEP', label: 'Full reports' }]} /></Field>
        <Num name="quantity" label="How many" value={pack?.quantity ?? 50} min={1} />
        <Field label="Currency"><Select name="currency" defaultValue={pack?.currency ?? 'INR'} options={[{ value: 'INR', label: 'INR' }, { value: 'USD', label: 'USD' }]} /></Field>
        <Num name="amount" label="Amount with GST" value={pack ? pack.amountMinor / 100 : 99} min={1} step="0.01" />
        <Num name="validDays" label="Valid for (days, at most 365)" value={pack?.validDays ?? 365} min={1} />
      </div>
      <Checkbox name="active" label="On sale" defaultChecked={pack?.active ?? false} />
      <Reason />
      <Save admin={admin} label={pack ? 'Save top-up' : 'Add top-up'} />
    </form>
  );
}
