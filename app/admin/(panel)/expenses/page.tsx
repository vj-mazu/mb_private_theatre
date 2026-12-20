'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { DateInput } from '@/components/DateInput';
import { PageHeader } from '@/components/admin/AdminShell';
import { Button, Empty, Field, Input, Modal, Select, api, cn, useConfirm, useToast } from '@/components/ui';
import { addDays, formatDate, inr, todayIST } from '@/lib/booking-rules';

type Row = { id: number; spent_on: string; branch_id: number | null; branch: string | null; name: string; amount: number; created_by: string; can_change: boolean };

function presets() {
  const t = todayIST();
  const monthStart = `${t.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  return {
    'Today': [t, t],
    'This month': [monthStart, t],
    'Last month': [`${lastMonthEnd.slice(0, 7)}-01`, lastMonthEnd],
    'Last 30 days': [addDays(t, -29), t],
  } as Record<string, [string, string]>;
}

/** Shop expenses: date, branch, name and amount. Staff add their own; admins see and change everything. */
export default function ExpensesPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const ranges = useMemo(presets, []);
  const [preset, setPreset] = useState('This month');
  const [[from, to], setRange] = useState(ranges['This month']);
  const [branch, setBranch] = useState('');
  const [d, setD] = useState<{ rows: Row[]; total: number; branches: { id: number; name: string }[]; me: { name?: string; role?: string; branch_id?: number | null } } | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<{ id?: number; spent_on: string; branch_id: string; name: string; amount: string; added_by: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError('');
    api(`/api/admin/expenses?from=${from}&to=${to}${branch ? `&branch=${branch}` : ''}`).then(setD).catch((e) => { setD({ rows: [], total: 0, branches: [], me: {} }); setError(e.message); });
  }, [from, to, branch]);
  useEffect(() => { setD(null); load(); }, [load]);

  const branches = d?.branches || [];
  const me = d?.me || {};
  const open = (r?: Row) => setForm(r
    ? { id: r.id, spent_on: r.spent_on, branch_id: String(r.branch_id || ''), name: r.name, amount: String(r.amount), added_by: r.created_by }
    : { spent_on: todayIST(), branch_id: String(me.branch_id || (branches.length === 1 ? branches[0].id : '')), name: '', amount: '', added_by: me.name || '' });

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      const body = { spent_on: form.spent_on, branch_id: Number(form.branch_id), name: form.name, amount: Number(form.amount) };
      await api(form.id ? `/api/admin/expenses/${form.id}` : '/api/admin/expenses', { method: form.id ? 'PATCH' : 'POST', json: body });
      toast(form.id ? 'Expense updated' : 'Expense added');
      setForm(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); } finally { setSaving(false); }
  }

  async function remove(r: Row) {
    if (!(await confirm({ title: 'Delete this expense?', message: `${r.name} · ${inr(r.amount)}`, confirmLabel: 'Delete', danger: true }))) return;
    try { await api(`/api/admin/expenses/${r.id}`, { method: 'DELETE' }); toast('Expense deleted'); load(); }
    catch (e: any) { toast(e.message, 'error'); }
  }

  const lockedBranch = !!me.branch_id && me.role !== 'admin';

  return (
    <>
      <PageHeader title="Expenses" subtitle={`${formatDate(from, { day: '2-digit', month: '2-digit', year: 'numeric' })} – ${formatDate(to, { day: '2-digit', month: '2-digit', year: 'numeric' })}`}
        actions={<Button onClick={() => open()}><Plus className="h-4 w-4" />Add expense</Button>} />

      <div className="card mb-5 flex flex-wrap items-center gap-2 p-3">
        {Object.keys(ranges).map((k) => (
          <button key={k} onClick={() => { setPreset(k); setRange(ranges[k]); }}
            className={cn('rounded-lg px-3 py-2.5 text-sm font-medium sm:py-1.5 transition-colors', preset === k ? 'bg-navy text-cream' : 'text-navy-soft hover:bg-cream-deep')}>{k}</button>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <DateInput className="h-9 w-auto" value={from} onChange={(e) => { setPreset(''); setRange([e.target.value, to]); }} />
          <span className="text-sm text-navy-soft">to</span>
          <DateInput className="h-9 w-auto" value={to} onChange={(e) => { setPreset(''); setRange([from, e.target.value]); }} />
        </div>
        <Select className="h-9 w-auto sm:ml-auto" value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">All branches</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {!d && <div className="skeleton h-48" />}
      {d && (
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <p className="text-sm text-navy-soft">{d.rows.length} {d.rows.length === 1 ? 'entry' : 'entries'}</p>
            <p className="text-lg font-bold tabular-nums">Total {inr(d.total)}</p>
          </div>
          {d.rows.length === 0 ? <div className="p-6"><Empty title="No expenses in these dates">Use “Add expense” to record one.</Empty></div> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-cream text-left text-xs uppercase tracking-wide text-navy-soft">
                  <tr><th className="px-5 py-2.5">Date</th><th className="px-3 py-2.5">Branch</th><th className="px-3 py-2.5">Name</th><th className="px-3 py-2.5 text-right">Amount</th><th className="hidden px-3 py-2.5 sm:table-cell">Added by</th><th className="w-24 px-3 py-2.5" /></tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <tr key={r.id} className="border-t border-line">
                      <td className="whitespace-nowrap px-5 py-2.5">{formatDate(r.spent_on, { day: '2-digit', month: '2-digit', year: 'numeric' })}</td>
                      <td className="px-3 py-2.5">{r.branch || '—'}</td>
                      <td className="px-3 py-2.5"><p className="font-medium">{r.name}</p>{r.created_by && <p className="text-xs text-navy-soft sm:hidden">Added by {r.created_by}</p>}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{inr(r.amount)}</td>
                      <td className="hidden px-3 py-2.5 text-navy-soft sm:table-cell">{r.created_by}</td>
                      <td className="px-3 py-2.5">
                        {r.can_change && (
                          <div className="flex justify-end gap-1">
                            <button aria-label="Edit" onClick={() => open(r)} className="rounded-lg p-2 text-navy-soft hover:bg-cream-deep"><Pencil className="h-4 w-4" /></button>
                            <button aria-label="Delete" onClick={() => remove(r)} className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit expense' : 'Add expense'}
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>Cancel</Button><Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></>}>
        {form && (
          <div className="space-y-4">
            <Field label="Date" required><DateInput value={form.spent_on} onChange={(e) => setForm({ ...form, spent_on: e.target.value })} /></Field>
            <Field label="Branch" required>
              <Select value={form.branch_id} disabled={lockedBranch} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}>
                <option value="">Choose branch</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Name (what it was for)" required><Input value={form.name} maxLength={120} placeholder="Balloons, cake, electricity bill…" onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Amount (₹)" required><Input inputMode="numeric" value={form.amount} placeholder="0" onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/\D/g, '') })} /></Field>
            <Field label="Added by" hint="Filled in automatically from the login"><Input value={form.added_by} readOnly disabled /></Field>
          </div>
        )}
      </Modal>
    </>
  );
}
