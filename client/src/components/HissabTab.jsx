import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  Calendar,
  CheckCircle2,
  HandCoins,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client';
import {
  formatDateFull,
  formatDateShort,
  formatINR,
  formatMonthLabel,
  getDefaultDateForMonth,
} from '../utils/format';

function getLastDayOfMonth(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m, 0).getDate();
  return `${monthKey}-${String(d).padStart(2, '0')}`;
}

function getDefaultHissabRange(monthKey, trips = []) {
  const unsettled = trips.filter((t) => !t.hissab_id);
  if (unsettled.length > 0) {
    const firstDate = unsettled[0].trip_date;
    const day = Number(firstDate.slice(8, 10));
    if (day <= 10) return { from: `${monthKey}-01`, to: `${monthKey}-10` };
    if (day <= 20) return { from: `${monthKey}-11`, to: `${monthKey}-20` };
    return { from: `${monthKey}-21`, to: getLastDayOfMonth(monthKey) };
  }
  return { from: `${monthKey}-01`, to: `${monthKey}-10` };
}

export function HissabTab({ summary, monthKey, onChanged, onOpenTrips, onNotify }) {
  const truck = summary?.truck;
  const totals = summary?.totals || {};
  const hissabs = summary?.hissabs || [];
  const collections = summary?.driver_collections || [];
  const trips = summary?.trips || [];

  const initialRange = useMemo(
    () => getDefaultHissabRange(monthKey, trips),
    [monthKey, truck?.id],
  );

  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [hissabDate, setHissabDate] = useState(initialRange.to);
  const [driverWage, setDriverWage] = useState('');
  const [paidCash, setPaidCash] = useState('');
  const [paidUpi, setPaidUpi] = useState('');
  const [hissabNotes, setHissabNotes] = useState('');
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [savingHissab, setSavingHissab] = useState(false);

  const [colForm, setColForm] = useState({
    collection_date: getDefaultDateForMonth(monthKey),
    amount: '',
    payment_mode: 'UPI',
    note: '',
  });
  const [savingCol, setSavingCol] = useState(false);

  useEffect(() => {
    const r = getDefaultHissabRange(monthKey, trips);
    setFromDate(r.from);
    setToDate(r.to);
    setHissabDate(r.to);
    setDriverWage('');
    setPaidCash('');
    setPaidUpi('');
    setHissabNotes('');
    setColForm({
      collection_date: getDefaultDateForMonth(monthKey),
      amount: '',
      payment_mode: 'UPI',
      note: '',
    });
  }, [truck?.id, monthKey]);

  const fetchPreview = useCallback(async () => {
    if (!truck?.id || !fromDate || !toDate) return;
    setLoadingPreview(true);
    try {
      const data = await api.previewHissab(truck.id, monthKey, fromDate, toDate);
      setPreview(data);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoadingPreview(false);
    }
  }, [truck?.id, monthKey, fromDate, toDate, onNotify]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview, summary?.totals?.trip_rows, summary?.totals?.total_kharcha, hissabs.length, collections.length]);

  const wageNum = Number(driverWage) || 0;
  const cashNum = Number(paidCash) || 0;
  const upiNum = Number(paidUpi) || 0;
  const periodNet = (preview?.period_before_wage || 0) - wageNum;
  const totalPayableNow = (preview?.previous_unpaid_baki || 0) + periodNet;
  const closingBakiAfter = totalPayableNow - cashNum - upiNum;

  function applyPreset(kind) {
    if (kind === '1-10') {
      setFromDate(`${monthKey}-01`);
      setToDate(`${monthKey}-10`);
      setHissabDate(`${monthKey}-10`);
    } else if (kind === '11-20') {
      setFromDate(`${monthKey}-11`);
      setToDate(`${monthKey}-20`);
      setHissabDate(`${monthKey}-20`);
    } else if (kind === '21-end') {
      const end = getLastDayOfMonth(monthKey);
      setFromDate(`${monthKey}-21`);
      setToDate(end);
      setHissabDate(end);
    } else {
      const end = getLastDayOfMonth(monthKey);
      setFromDate(`${monthKey}-01`);
      setToDate(end);
      setHissabDate(end);
    }
  }

  async function handleSaveHissab(e) {
    e.preventDefault();
    if (!truck) return;
    setSavingHissab(true);
    try {
      await api.createHissab({
        truck_id: truck.id,
        month_key: monthKey,
        hissab_date: hissabDate,
        from_date: fromDate,
        to_date: toDate,
        driver_wage_deducted: wageNum,
        paid_cash: cashNum,
        paid_upi: upiNum,
        notes: hissabNotes.trim(),
      });
      setDriverWage('');
      setPaidCash('');
      setPaidUpi('');
      setHissabNotes('');
      onNotify('Hissab saved and unsettled trips marked settled.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingHissab(false);
    }
  }

  async function handleDeleteHissab(id) {
    try {
      await api.deleteHissab(id);
      onNotify('Hissab undone. Trips and expenses are unsettled again.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleAddCollection(e) {
    e.preventDefault();
    if (!truck) return;
    const amt = Number(colForm.amount);
    if (!amt || amt <= 0) {
      onNotify('Enter an amount greater than 0.', 'error');
      return;
    }
    setSavingCol(true);
    try {
      await api.addDriverCollection({
        truck_id: truck.id,
        month_key: monthKey,
        collection_date: colForm.collection_date,
        amount: amt,
        payment_mode: colForm.payment_mode,
        note: colForm.note.trim(),
      });
      setColForm((prev) => ({ ...prev, amount: '', note: '' }));
      onNotify('Payment received from driver recorded.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingCol(false);
    }
  }

  async function handleDeleteCollection(id) {
    try {
      await api.deleteDriverCollection(id);
      onNotify('Collection entry deleted.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  const hasClosingBaki = totals.closing_baki > 0.01;

  return (
    <div className="space-y-5">
      {/* Carry-Forward & Live Driver Khata Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Prev Month Baki (Carry-Forward)
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatINR(totals.opening_baki)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Unpaid profit carried into {formatMonthLabel(monthKey)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            This Month Driver Net
          </div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums">
            {formatINR(totals.current_month_driver_net)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {totals.unsettled_trips_count} unsettled trip(s) ({formatINR(totals.unsettled_bhada)})
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Received from Driver
          </div>
          <div className="mt-1.5 text-xl font-bold text-emerald-700 tabular-nums">
            {formatINR(totals.received_total)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Cash: {formatINR(totals.received_cash)} · UPI: {formatINR(totals.received_upi)}
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 shadow-xs ${
            hasClosingBaki
              ? 'border-amber-300 bg-amber-50/70'
              : 'border-emerald-200 bg-emerald-50/60'
          }`}
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Balance Left with Driver
          </div>
          <div
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              hasClosingBaki ? 'text-amber-800' : 'text-emerald-700'
            }`}
          >
            {formatINR(totals.closing_baki)}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {hasClosingBaki
              ? 'Carries forward to next month if unpaid'
              : 'All cleared for this month'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Take 10-Day / Custom Hissab */}
        <form
          onSubmit={handleSaveHissab}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-teal-50 p-2 text-teal-700">
                <HandCoins className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Take Driver Hissab (Settlement)
                </h2>
                <p className="text-xs text-slate-500">
                  Deduct Tel, Maal, Kharcha &amp; Wages from Bhada collected, then record Cash/UPI.
                </p>
              </div>
            </div>
          </div>

          {/* Preset 10-day Period Buttons */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-500">Quick period:</span>
            {[
              { id: '1-10', label: '1st – 10th' },
              { id: '11-20', label: '11th – 20th' },
              { id: '21-end', label: '21st – End' },
              { id: 'full', label: 'Full Month' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-teal-600 hover:bg-teal-50 hover:text-teal-800"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">From Date</span>
              <input
                type="date"
                required
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">To Date</span>
              <input
                type="date"
                required
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600">Hissab Date</span>
              <input
                type="date"
                required
                value={hissabDate}
                onChange={(e) => setHissabDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
          </div>

          {preview?.pending_bhada_count > 0 && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                {preview.pending_bhada_count} trip(s) in this range still have Pending Bhada.
              </span>
              <button
                type="button"
                onClick={onOpenTrips}
                className="font-semibold text-amber-800 underline"
              >
                Add Bhada
              </button>
            </div>
          )}

          {/* Live Hissab Calculation Card */}
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm tabular-nums">
            {loadingPreview || !preview ? (
              <div className="py-4 text-center text-xs text-slate-500">
                Calculating unsettled trips and expenses...
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Unsettled in range: <strong>{preview.unsettled_trips.length} trip(s)</strong> ·{' '}
                    <strong>{preview.unsettled_expenses.length} driver kharcha</strong>
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-slate-600">Bhada Collected by Driver</span>
                  <span className="font-semibold text-slate-900">
                    {formatINR(preview.bhada_total)}
                  </span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Less: Tel (Fuel)</span>
                  <span>− {formatINR(preview.tel_total)}</span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Less: Maal ka Price</span>
                  <span>− {formatINR(preview.maal_total)}</span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Less: Driver-Paid Kharcha</span>
                  <span>− {formatINR(preview.kharcha_total)}</span>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-2">
                  <span className="text-xs font-medium text-slate-700">
                    Less: Driver Wage / Khuraki Deducted (₹)
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={driverWage}
                    onChange={(e) => setDriverWage(e.target.value)}
                    className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-base font-semibold tabular-nums sm:py-1 sm:text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                <div className="flex justify-between border-t border-slate-200 pt-2 font-medium text-slate-800">
                  <span>This Hissab Net Profit</span>
                  <span>{formatINR(periodNet)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Plus: Previous Unpaid Baki</span>
                  <span>+ {formatINR(preview.previous_unpaid_baki)}</span>
                </div>
                <div className="flex justify-between rounded-lg bg-slate-900 px-3 py-2 text-base font-bold text-white">
                  <span>Total Due from Driver</span>
                  <span>{formatINR(totalPayableNow)}</span>
                </div>
              </div>
            )}
          </div>

          {/* Payment Split (Cash / UPI) */}
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                Profit Received from Driver Today
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const due = Math.max(0, totalPayableNow);
                    setPaidUpi(due ? String(due) : '0');
                    setPaidCash('0');
                  }}
                  className="rounded-md bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Full in UPI
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const due = Math.max(0, totalPayableNow);
                    setPaidCash(due ? String(due) : '0');
                    setPaidUpi('0');
                  }}
                  className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  Full in Cash
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaidCash('0');
                    setPaidUpi('0');
                  }}
                  className="rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  Leave for Next Time
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">
                  Cash Received (₹)
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={paidCash}
                  onChange={(e) => setPaidCash(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">
                  UPI Received (₹)
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="0"
                  value={paidUpi}
                  onChange={(e) => setPaidUpi(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div
              className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold tabular-nums ${
                closingBakiAfter > 0.01
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <span>Remaining Baki Left with Driver After Hissab:</span>
              <span className="text-sm">{formatINR(closingBakiAfter)}</span>
            </div>

            <input
              type="text"
              placeholder="Optional Hissab note (e.g. 10-day hissab settled via PhonePe)"
              value={hissabNotes}
              onChange={(e) => setHissabNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
            />

            <button
              type="submit"
              disabled={savingHissab}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {savingHissab ? 'Saving Hissab...' : 'Save Hissab & Settle Period'}
            </button>
          </div>
        </form>

        {/* Right: Direct Baki Collection + History */}
        <div className="space-y-5 lg:col-span-6">
          {/* Receive Leftover / Previous Month Payment */}
          <form
            onSubmit={handleAddCollection}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
                  <ArrowDownLeft className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Receive Leftover Profit / Previous Baki
                  </h3>
                  <p className="text-xs text-slate-500">
                    Use this when the driver pays leftover last-month profit or sends money via
                    UPI/Cash between Hissabs.
                  </p>
                </div>
              </div>
              {totals.closing_baki > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setColForm((prev) => ({
                      ...prev,
                      amount: String(totals.closing_baki),
                      note: prev.note || 'Baki settled',
                    }))
                  }
                  className="shrink-0 rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  Fill {formatINR(totals.closing_baki)}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <label className="sm:col-span-3">
                <span className="mb-1 block text-xs font-medium text-slate-600">Date</span>
                <input
                  type="date"
                  required
                  value={colForm.collection_date}
                  onChange={(e) =>
                    setColForm({ ...colForm, collection_date: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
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
                  placeholder="0"
                  value={colForm.amount}
                  onChange={(e) => setColForm({ ...colForm, amount: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-slate-600">Mode</span>
                <select
                  value={colForm.payment_mode}
                  onChange={(e) => setColForm({ ...colForm, payment_mode: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                >
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank</option>
                </select>
              </label>
              <label className="sm:col-span-4">
                <span className="mb-1 block text-xs font-medium text-slate-600">Note</span>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Nov Baki cleared"
                    value={colForm.note}
                    onChange={(e) => setColForm({ ...colForm, note: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingCol}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    Save
                  </button>
                </div>
              </label>
            </div>
          </form>

          {/* Hissabs Taken This Month */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-teal-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Hissabs Taken This Month ({hissabs.length})
                </h3>
              </div>
            </div>

            {hissabs.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No Hissab settlements recorded in {formatMonthLabel(monthKey)} yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {hissabs.map((h, idx) => (
                  <div key={h.id} className="p-4 hover:bg-slate-50/70">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                            Hissab #{idx + 1}
                          </span>
                          <span className="text-sm font-semibold text-slate-900">
                            {formatDateShort(h.from_date)} to {formatDateShort(h.to_date)}
                          </span>
                          <span className="text-xs text-slate-500">
                            (Settled {formatDateFull(h.hissab_date)})
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                          <span>Bhada: {formatINR(h.bhada_total)}</span>
                          <span>Tel+Maal: {formatINR(h.tel_total + h.maal_total)}</span>
                          <span>Kharcha: {formatINR(h.kharcha_total)}</span>
                          <span>Wage: {formatINR(h.driver_wage_deducted)}</span>
                          <span>Prev Baki: {formatINR(h.opening_baki)}</span>
                        </div>
                        {h.notes && (
                          <div className="mt-1 text-xs text-slate-500">{h.notes}</div>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right tabular-nums">
                          <div className="text-xs text-slate-500">
                            Recd:{' '}
                            <span className="font-semibold text-emerald-700">
                              {formatINR(h.paid_cash + h.paid_upi)}
                            </span>
                          </div>
                          <div className="flex justify-end gap-1.5 text-[11px] text-slate-500">
                            {h.paid_cash > 0 && <span>Cash {formatINR(h.paid_cash)}</span>}
                            {h.paid_upi > 0 && <span>UPI {formatINR(h.paid_upi)}</span>}
                          </div>
                          <div
                            className={`mt-0.5 text-xs font-bold ${
                              h.closing_baki > 0.01 ? 'text-amber-700' : 'text-teal-700'
                            }`}
                          >
                            Baki: {formatINR(h.closing_baki)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteHissab(h.id)}
                          className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Undo Hissab (unlocks trips and expenses)"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Direct Collections Log */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Direct Cash / UPI Collections ({collections.length})
              </h3>
            </div>
            {collections.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-slate-500">
                No direct Cash/UPI receipts logged outside Hissabs this month.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Mode</th>
                      <th className="px-3 py-2">Note</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {collections.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2">{formatDateFull(c.collection_date)}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              String(c.payment_mode).toLowerCase() === 'cash'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {c.payment_mode}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{c.note || '—'}</td>
                        <td className="px-3 py-2 text-right font-semibold text-slate-900">
                          {formatINR(c.amount)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteCollection(c.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
