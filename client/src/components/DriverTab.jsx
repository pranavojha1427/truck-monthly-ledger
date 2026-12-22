import { useEffect, useMemo, useState } from 'react';
import { Plus, Save, UserCheck } from 'lucide-react';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { api } from '../api/client';
import {
  formatDateFull,
  formatINR,
  getDefaultDateForMonth,
} from '../utils/format';

function getDaysInMonth(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return 30;
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function DriverTab({ summary, monthKey, paymentModes, onChanged, onNotify }) {
  const truck = summary?.truck;
  const driver = summary?.driver || {};
  const totalBhada = summary?.totals?.total_bhada || 0;
  const activeTripDays = summary?.totals?.active_trip_days || 0;
  const monthCalendarDays = getDaysInMonth(monthKey);

  const [configForm, setConfigForm] = useState({
    driver_name: '',
    base_salary: '',
    daily_khoraki: '',
    khoraki_days: '',
    commission_pct: '',
    notes: '',
  });
  const [paymentForm, setPaymentForm] = useState({
    payment_date: getDefaultDateForMonth(monthKey),
    amount: '',
    payment_mode: 'Cash',
    note: '',
  });
  const [savingConfig, setSavingConfig] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);

  useEffect(() => {
    const defaultRate =
      driver.daily_khoraki || truck?.default_daily_khoraki || 0;
    setConfigForm({
      driver_name: driver.driver_name || truck?.default_driver_name || '',
      base_salary: driver.base_salary ? String(driver.base_salary) : '',
      daily_khoraki: defaultRate ? String(defaultRate) : '',
      khoraki_days: driver.khoraki_days ? String(driver.khoraki_days) : '',
      commission_pct: driver.commission_pct ? String(driver.commission_pct) : '',
      notes: driver.notes || '',
    });
    setPaymentForm({
      payment_date: getDefaultDateForMonth(monthKey),
      amount: '',
      payment_mode: paymentModes[0] || 'Cash',
      note: '',
    });
  }, [
    truck?.id,
    truck?.default_daily_khoraki,
    monthKey,
    driver.driver_name,
    driver.base_salary,
    driver.daily_khoraki,
    driver.khoraki_days,
    driver.commission_pct,
    driver.notes,
  ]);

  const livePreview = useMemo(() => {
    const base = Number(configForm.base_salary) || 0;
    const dailyRate = Number(configForm.daily_khoraki) || 0;
    const days = Number(configForm.khoraki_days) || 0;
    const khorakiTotal = dailyRate * days;
    const commPct = Number(configForm.commission_pct) || 0;
    const commTotal = (totalBhada * commPct) / 100;
    const legacyBata = driver.bata_total || 0;
    const hissabWages = driver.hissab_wages_total || 0;
    const total = base + khorakiTotal + legacyBata + commTotal + hissabWages;
    const paid = driver.total_advances_paid || 0;
    const due = total - paid;
    return { base, dailyRate, days, khorakiTotal, commTotal, legacyBata, hissabWages, total, paid, due };
  }, [
    configForm,
    totalBhada,
    driver.bata_total,
    driver.hissab_wages_total,
    driver.total_advances_paid,
  ]);

  async function handleSaveConfig(e) {
    e.preventDefault();
    if (!truck) return;
    setSavingConfig(true);
    try {
      await api.saveDriverConfig({
        truck_id: truck.id,
        month_key: monthKey,
        driver_name: configForm.driver_name.trim(),
        base_salary: Number(configForm.base_salary) || 0,
        daily_khoraki: Number(configForm.daily_khoraki) || 0,
        khoraki_days: Number(configForm.khoraki_days) || 0,
        per_trip_bata: driver.per_trip_bata || 0,
        commission_pct: Number(configForm.commission_pct) || 0,
        notes: configForm.notes.trim(),
      });
      onNotify('Driver salary & daily khoraki saved for this month.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleAddPayment(e) {
    e.preventDefault();
    if (!truck) return;
    const amt = Number(paymentForm.amount);
    if (!amt || amt <= 0) {
      onNotify('Enter an advance / payment amount greater than 0.', 'error');
      return;
    }
    setSavingPayment(true);
    try {
      await api.addDriverPayment({
        truck_id: truck.id,
        month_key: monthKey,
        payment_date: paymentForm.payment_date,
        amount: amt,
        payment_mode: paymentForm.payment_mode,
        note: paymentForm.note.trim(),
      });
      setPaymentForm((prev) => ({ ...prev, amount: '', note: '' }));
      onNotify('Driver advance / payment recorded.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingPayment(false);
    }
  }

  async function handleDeletePayment(id) {
    try {
      await api.deleteDriverPayment(id);
      onNotify('Payment entry removed.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  const payments = driver.payments || [];

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Wage Structure Card */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
      >
        <div className="mb-4 flex items-center gap-2">
          <UserCheck className="h-5 w-5 text-violet-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Driver Monthly Salary & Wages
            </h2>
            <p className="text-xs text-slate-500">
              Automatically deducted from Trip Bachat for {monthKey}.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Driver Name</span>
            <input
              type="text"
              placeholder="e.g. Ramesh Mondal"
              value={configForm.driver_name}
              onChange={(e) =>
                setConfigForm({ ...configForm, driver_name: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">
              Fixed Monthly Salary (₹)
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="e.g. 12000"
              value={configForm.base_salary}
              onChange={(e) =>
                setConfigForm({ ...configForm, base_salary: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">
                Daily Khoraki (₹/day)
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="e.g. 300"
                value={configForm.daily_khoraki}
                onChange={(e) =>
                  setConfigForm({ ...configForm, daily_khoraki: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums sm:text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Working Days</span>
                <span className="flex gap-1">
                  {activeTripDays > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfigForm((prev) => ({ ...prev, khoraki_days: String(activeTripDays) }))
                      }
                      className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 hover:bg-teal-50"
                    >
                      {activeTripDays}d
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setConfigForm((prev) => ({ ...prev, khoraki_days: String(monthCalendarDays) }))
                    }
                    className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    {monthCalendarDays}d
                  </button>
                </span>
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="0"
                value={configForm.khoraki_days}
                onChange={(e) =>
                  setConfigForm({ ...configForm, khoraki_days: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums sm:text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">
              Commission (% Bhada)
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="100"
              step="any"
              placeholder="0"
              value={configForm.commission_pct}
              onChange={(e) =>
                setConfigForm({ ...configForm, commission_pct: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          {livePreview.hissabWages > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              {formatINR(livePreview.hissabWages)} of Khoraki is already deducted inside 10-Day
              Hissabs. Keep Working Days at 0 here if all Khoraki is settled in Hissab.
            </div>
          )}

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Notes</span>
            <input
              type="text"
              placeholder="Optional salary terms or remarks"
              value={configForm.notes}
              onChange={(e) => setConfigForm({ ...configForm, notes: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>
        </div>

        {/* Live Wage Calculation Box */}
        <div className="mt-4 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs tabular-nums">
          <div className="flex justify-between text-slate-600">
            <span>Fixed Salary</span>
            <span>{formatINR(livePreview.base)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>
              Daily Khoraki ({livePreview.days} days × {formatINR(livePreview.dailyRate)}/day)
            </span>
            <span>{formatINR(livePreview.khorakiTotal)}</span>
          </div>
          {livePreview.legacyBata > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Other Trip Bata</span>
              <span>{formatINR(livePreview.legacyBata)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>Commission ({Number(configForm.commission_pct) || 0}% of {formatINR(totalBhada)})</span>
            <span>{formatINR(livePreview.commTotal)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Deducted inside 10-day Hissabs</span>
            <span>{formatINR(livePreview.hissabWages)}</span>
          </div>
          <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-semibold text-slate-900">
            <span>Total Driver Wage</span>
            <span>{formatINR(livePreview.total)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Less: Advances Paid</span>
            <span>− {formatINR(livePreview.paid)}</span>
          </div>
          <div
            className={`flex justify-between border-t border-slate-200 pt-1.5 font-semibold ${
              livePreview.due > 0
                ? 'text-amber-700'
                : livePreview.due < 0
                ? 'text-rose-700'
                : 'text-emerald-700'
            }`}
          >
            <span>{livePreview.due < 0 ? 'Overpaid Advance' : 'Balance Payable'}</span>
            <span>{formatINR(Math.abs(livePreview.due))}</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={savingConfig}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {savingConfig ? 'Saving...' : 'Save Driver Wages'}
        </button>
      </form>

      {/* Advances & Payments Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Driver Advances & Salary Payments
          </h2>
          <p className="text-xs text-slate-500">
            Record mid-month cash/UPI given to the driver or final salary settlement.
          </p>
        </div>

        <form
          onSubmit={handleAddPayment}
          className="mb-5 grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12"
        >
          <label className="sm:col-span-3">
            <span className="mb-1 block text-xs font-medium text-slate-600">Date</span>
            <input
              type="date"
              required
              value={paymentForm.payment_date}
              onChange={(e) =>
                setPaymentForm({ ...paymentForm, payment_date: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
          </label>
          <label className="sm:col-span-3">
            <span className="mb-1 block text-xs font-medium text-slate-600">Amount (₹)</span>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              required
              placeholder="e.g. 2000"
              value={paymentForm.amount}
              onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm"
            />
          </label>
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-slate-600">Mode</span>
            <select
              value={paymentForm.payment_mode}
              onChange={(e) =>
                setPaymentForm({ ...paymentForm, payment_mode: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
            >
              {paymentModes.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-4">
            <span className="mb-1 block text-xs font-medium text-slate-600">Note</span>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Advance / Salary"
                value={paymentForm.note}
                onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
              <button
                type="submit"
                disabled={savingPayment}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Add
              </button>
            </div>
          </label>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Mode</th>
                <th className="px-3 py-2">Note</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                    No advances or salary payments logged for this month yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-800 tabular-nums">
                      {formatDateFull(p.payment_date)}
                    </td>
                    <td className="px-3 py-2 text-xs font-medium text-slate-600">
                      {p.payment_mode}
                    </td>
                    <td className="px-3 py-2 text-slate-700">{p.note || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                      {formatINR(p.amount)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <ConfirmDeleteButton
                        onConfirm={() => handleDeletePayment(p.id)}
                        title="Delete payment"
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {payments.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold tabular-nums">
                  <td colSpan={3} className="px-3 py-2">
                    Total Advances / Paid
                  </td>
                  <td className="px-3 py-2 text-right text-slate-900">
                    {formatINR(driver.total_advances_paid)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
