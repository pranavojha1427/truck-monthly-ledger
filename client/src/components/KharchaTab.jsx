import { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2, Wallet, X } from 'lucide-react';
import { api } from '../api/client';
import {
  formatDateFull,
  formatINR,
  getDefaultDateForMonth,
} from '../utils/format';

export function KharchaTab({
  summary,
  monthKey,
  categories,
  paymentModes,
  onChanged,
  onNotify,
}) {
  const truck = summary?.truck;
  const expenses = summary?.expenses || [];
  const byCategory = summary?.kharcha_by_category || [];
  const totals = summary?.totals || {};
  const totalKharcha = totals.total_kharcha || 0;

  const [form, setForm] = useState({
    expense_date: getDefaultDateForMonth(monthKey),
    category: categories[0] || 'Maintenance & Repairs',
    description: '',
    amount: '',
    payment_mode: paymentModes[0] || 'Cash',
    paid_by: 'driver',
  });
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);

  useEffect(() => {
    setForm((prev) => ({
      ...prev,
      expense_date: getDefaultDateForMonth(monthKey),
    }));
    setFilterCategory('ALL');
    setEditingId(null);
  }, [truck?.id, monthKey]);

  const filteredExpenses = useMemo(() => {
    if (filterCategory === 'ALL') return expenses;
    return expenses.filter((e) => e.category === filterCategory);
  }, [expenses, filterCategory]);

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [filteredExpenses],
  );

  async function handleAdd(e) {
    e.preventDefault();
    if (!truck) return;
    const amt = Number(form.amount);
    if (!amt || amt <= 0) {
      onNotify('Enter an expense amount greater than 0.', 'error');
      return;
    }

    setSaving(true);
    try {
      await api.addExpense({
        truck_id: truck.id,
        month_key: monthKey,
        expense_date: form.expense_date,
        category: form.category,
        description: form.description.trim(),
        amount: amt,
        payment_mode: form.payment_mode,
        paid_by: form.paid_by,
      });
      setForm((prev) => ({ ...prev, description: '', amount: '' }));
      onNotify('Kharcha added.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(id) {
    const amt = Number(editDraft?.amount);
    if (!amt || amt <= 0) {
      onNotify('Expense amount must be greater than 0.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.updateExpense(id, {
        expense_date: editDraft.expense_date,
        month_key: monthKey,
        category: editDraft.category,
        description: editDraft.description.trim(),
        amount: amt,
        payment_mode: editDraft.payment_mode,
        paid_by: editDraft.paid_by,
      });
      setEditingId(null);
      setEditDraft(null);
      onNotify('Kharcha updated.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    try {
      await api.deleteExpense(id);
      onNotify('Expense removed.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  return (
    <div className="space-y-4">
      {/* Add Expense Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Add Monthly Kharcha (Repairs, Tyre, Toll, Permit, EMI, Misc)
            </h2>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
            <span>Driver Paid (in Hissab): {formatINR(totals.driver_paid_kharcha)}</span>
            <span>·</span>
            <span>Owner Paid Directly: {formatINR(totals.owner_paid_kharcha)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Date</span>
            <input
              type="date"
              required
              value={form.expense_date}
              onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </label>

          <label className="sm:col-span-3">
            <span className="mb-1 block text-xs font-medium text-slate-600">Category</span>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>

          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Description</span>
            <input
              type="text"
              placeholder="e.g. Grease & filter"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </label>

          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Paid By</span>
            <select
              value={form.paid_by}
              onChange={(e) => setForm({ ...form, paid_by: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            >
              <option value="driver">Driver (Hissab)</option>
              <option value="owner">Owner (Direct)</option>
            </select>
          </label>

          <label className="sm:col-span-1">
            <span className="mb-1 block text-xs font-medium text-slate-600">Amount</span>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              required
              placeholder="0"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm"
            />
          </label>

          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Mode</span>
            <div className="flex gap-2">
              <select
                value={form.payment_mode}
                onChange={(e) => setForm({ ...form, payment_mode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              >
                {paymentModes.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </div>
          </label>
        </div>
      </form>

      {/* Category Breakdown + Expenses Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            Kharcha by Category
          </h3>
          {byCategory.length === 0 ? (
            <p className="text-xs text-slate-500">No expenses logged this month.</p>
          ) : (
            <div className="space-y-3">
              {byCategory.map((item) => {
                const pct =
                  totalKharcha > 0 ? Math.round((item.amount / totalKharcha) * 100) : 0;
                return (
                  <button
                    key={item.category}
                    type="button"
                    onClick={() =>
                      setFilterCategory((prev) =>
                        prev === item.category ? 'ALL' : item.category,
                      )
                    }
                    className={`w-full rounded-lg p-2 text-left transition ${
                      filterCategory === item.category
                        ? 'bg-teal-50 ring-1 ring-teal-500'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{item.category}</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatINR(item.amount)} ({pct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-orange-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Expense Entries ({filteredExpenses.length})
            </h3>
            {filterCategory !== 'ALL' && (
              <button
                type="button"
                onClick={() => setFilterCategory('ALL')}
                className="text-xs font-medium text-teal-700 hover:underline"
              >
                Show all categories ({expenses.length})
              </button>
            )}
          </div>

          {/* Mobile Expense Cards (< md) */}
          <div className="divide-y divide-slate-100 md:hidden">
            {filteredExpenses.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500">
                No kharcha entries for this filter.
              </div>
            ) : (
              filteredExpenses.map((exp) => {
                const isOwnerPaid = (exp.paid_by || 'driver') === 'owner';
                return (
                  <div key={exp.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-800">
                            {exp.category}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              isOwnerPaid
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isOwnerPaid ? 'Owner' : 'Driver'}
                          </span>
                          {exp.hissab_id ? (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Settled
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-sm font-medium text-slate-900">
                          {exp.description || '—'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatDateFull(exp.expense_date)} · {exp.payment_mode}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-base font-bold text-slate-900 tabular-nums">
                          {formatINR(exp.amount)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDelete(exp.id)}
                          className="mt-1 inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-xs text-rose-700"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Description</th>
                  <th className="px-3 py-2">Paid By</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                      No kharcha entries for this filter.
                    </td>
                  </tr>
                ) : (
                  filteredExpenses.map((exp) => {
                    if (editingId === exp.id && editDraft) {
                      return (
                        <tr key={exp.id} className="bg-amber-50/50">
                          <td className="px-2 py-2">
                            <input
                              type="date"
                              value={editDraft.expense_date}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, expense_date: e.target.value })
                              }
                              className="w-32 rounded border border-slate-300 px-1.5 py-1 text-xs"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={editDraft.category}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, category: e.target.value })
                              }
                              className="rounded border border-slate-300 px-1.5 py-1 text-xs"
                            >
                              {categories.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              value={editDraft.description}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, description: e.target.value })
                              }
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={editDraft.paid_by}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, paid_by: e.target.value })
                              }
                              className="rounded border border-slate-300 px-1.5 py-1 text-xs"
                            >
                              <option value="driver">Driver</option>
                              <option value="owner">Owner</option>
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={editDraft.payment_mode}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, payment_mode: e.target.value })
                              }
                              className="rounded border border-slate-300 px-1.5 py-1 text-xs"
                            >
                              {paymentModes.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              min="1"
                              step="any"
                              value={editDraft.amount}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, amount: e.target.value })
                              }
                              className="w-24 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-2 text-right">
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(exp.id)}
                                className="rounded bg-teal-700 p-1.5 text-white hover:bg-teal-800"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(null);
                                  setEditDraft(null);
                                }}
                                className="rounded border border-slate-300 bg-white p-1.5 text-slate-600"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }

                    const isOwnerPaid = (exp.paid_by || 'driver') === 'owner';

                    return (
                      <tr key={exp.id} className="hover:bg-slate-50">
                        <td className="whitespace-nowrap px-3 py-2 text-slate-800 tabular-nums">
                          {formatDateFull(exp.expense_date)}
                        </td>
                        <td className="px-3 py-2">
                          <span className="rounded-md bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-800">
                            {exp.category}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          <span>{exp.description || '—'}</span>
                          {exp.hissab_id ? (
                            <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Settled
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                              isOwnerPaid
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isOwnerPaid ? 'Owner' : 'Driver'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600">{exp.payment_mode}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                          {formatINR(exp.amount)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-right">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(exp.id);
                                setEditDraft({
                                  expense_date: exp.expense_date,
                                  category: exp.category,
                                  description: exp.description || '',
                                  amount: String(exp.amount),
                                  payment_mode: exp.payment_mode,
                                  paid_by: exp.paid_by || 'driver',
                                });
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-700"
                              title="Edit"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(exp.id)}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredExpenses.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold tabular-nums">
                    <td colSpan={5} className="px-3 py-2.5">
                      Total{filterCategory !== 'ALL' ? ` (${filterCategory})` : ' Monthly Kharcha'}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-900">
                      {formatINR(filteredTotal)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
