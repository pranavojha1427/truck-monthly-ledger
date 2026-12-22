import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
} from 'lucide-react';
import { api } from '../api/client';
import {
  formatDateFull,
  formatDateShort,
  formatINR,
  formatMonthLabel,
  getDefaultDateForMonth,
} from '../utils/format';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';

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
  return { from: `${monthKey}-01`, to: getLastDayOfMonth(monthKey) };
}

function countInclusiveDays(fromDate, toDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    return 0;
  }
  const start = new Date(`${fromDate}T00:00:00Z`).getTime();
  const end = new Date(`${toDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86400000) + 1;
}

function parseHissabItems(h) {
  try {
    const parsed = typeof h.items_json === 'string' ? JSON.parse(h.items_json) : h.items_json;
    if (parsed && typeof parsed === 'object') {
      return {
        khoraki: parsed.khoraki && typeof parsed.khoraki === 'object' ? parsed.khoraki : null,
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      };
    }
  } catch {
    // ignore malformed json
  }
  return { khoraki: null, expenses: [], collections: [] };
}

function classifyExpenseCategory(label) {
  const lower = String(label || '').toLowerCase();
  if (lower.includes('diesel') || lower.includes('tel') || lower.includes('fuel')) {
    return 'Extra Diesel';
  }
  if (lower.includes('tyre') || lower.includes('puncture')) {
    return 'Tyre & Puncture';
  }
  if (lower.includes('toll') || lower.includes('challan') || lower.includes('rto')) {
    return 'Toll / Challan / RTO';
  }
  if (lower.includes('mistri') || lower.includes('grease') || lower.includes('repair') || lower.includes('service')) {
    return 'Maintenance & Repairs';
  }
  return 'Other Kharcha';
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

  const defaultDailyRate =
    summary?.driver?.daily_khoraki || truck?.default_daily_khoraki || 0;

  const [khorakiDays, setKhorakiDays] = useState(() =>
    String(countInclusiveDays(initialRange.from, initialRange.to) || ''),
  );
  const [khorakiRate, setKhorakiRate] = useState(() =>
    defaultDailyRate ? String(defaultDailyRate) : '',
  );
  const [khoraki, setKhoraki] = useState(() => {
    const d = countInclusiveDays(initialRange.from, initialRange.to);
    return defaultDailyRate && d > 0 ? String(Math.round(defaultDailyRate * d * 100) / 100) : '';
  });
  const [paidCash, setPaidCash] = useState('');
  const [paidUpi, setPaidUpi] = useState('');
  const [hissabNotes, setHissabNotes] = useState('');

  // Quick inline item adders inside the Excel Hissab sheet
  const [newExpAmount, setNewExpAmount] = useState('');
  const [newExpLabel, setNewExpLabel] = useState('');
  const [newExpDate, setNewExpDate] = useState(initialRange.to);

  const [newPayAmount, setNewPayAmount] = useState('');
  const [newPayDate, setNewPayDate] = useState(initialRange.to);
  const [newPayMode, setNewPayMode] = useState('upi');

  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [saving, setSaving] = useState(false);

  // Starting Leftover Money (Opening Baki from before using app / previous month)
  const [editingOldBaki, setEditingOldBaki] = useState(false);
  const [oldBakiAmount, setOldBakiAmount] = useState(() =>
    truck?.opening_baki_amount ? String(truck.opening_baki_amount) : '',
  );
  const [oldBakiMonth, setOldBakiMonth] = useState(
    () => truck?.opening_baki_month || monthKey,
  );

  // Separate standalone receipt for old / next-month Baki
  const [colForm, setColForm] = useState({
    collection_date: getDefaultDateForMonth(monthKey),
    amount: '',
    payment_mode: 'UPI',
    note: '',
  });

  useEffect(() => {
    const r = getDefaultHissabRange(monthKey, trips);
    const rate = summary?.driver?.daily_khoraki || truck?.default_daily_khoraki || 0;
    const days = countInclusiveDays(r.from, r.to);
    setFromDate(r.from);
    setToDate(r.to);
    setHissabDate(r.to);
    setNewExpDate(r.to);
    setNewPayDate(r.to);
    setKhorakiDays(days ? String(days) : '');
    setKhorakiRate(rate ? String(rate) : '');
    setKhoraki(rate && days > 0 ? String(Math.round(rate * days * 100) / 100) : '');
    setPaidCash('');
    setPaidUpi('');
    setHissabNotes('');
    setNewExpAmount('');
    setNewExpLabel('');
    setNewPayAmount('');
    setColForm({
      collection_date: getDefaultDateForMonth(monthKey),
      amount: '',
      payment_mode: 'UPI',
      note: '',
    });
    setEditingOldBaki(false);
    setOldBakiAmount(truck?.opening_baki_amount ? String(truck.opening_baki_amount) : '');
    setOldBakiMonth(truck?.opening_baki_month || monthKey);
  }, [truck?.id, monthKey]);

  useEffect(() => {
    if (defaultDailyRate > 0 && khorakiRate === '' && khoraki === '') {
      const days = Number(khorakiDays) || countInclusiveDays(fromDate, toDate);
      setKhorakiRate(String(defaultDailyRate));
      if (days > 0) {
        setKhorakiDays(String(days));
        setKhoraki(String(Math.round(defaultDailyRate * days * 100) / 100));
      }
    }
  }, [defaultDailyRate]);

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
  }, [
    fetchPreview,
    summary,
  ]);

  const khorakiNum = Number(khoraki) || 0;
  const cashNum = Number(paidCash) || 0;
  const upiNum = Number(paidUpi) || 0;
  const totalHuaBachat = preview?.bachat_before_khoraki || 0;
  const leftAmount = totalHuaBachat - khorakiNum;
  const finalClosingBaki = leftAmount - cashNum - upiNum;

  function updateKhorakiDaily(nextDays, nextRate) {
    setKhorakiDays(nextDays);
    setKhorakiRate(nextRate);
    const d = Number(nextDays) || 0;
    const r = Number(nextRate) || 0;
    if (d > 0 && r > 0) {
      setKhoraki(String(Math.round(d * r * 100) / 100));
    } else if (nextRate === '') {
      // Leave custom total intact if user cleared daily rate
    }
  }

  function syncDaysFromDates(nextFrom, nextTo) {
    const days = countInclusiveDays(nextFrom, nextTo);
    const daysStr = days ? String(days) : '';
    setKhorakiDays(daysStr);
    const r = Number(khorakiRate) || 0;
    if (days > 0 && r > 0) {
      setKhoraki(String(Math.round(days * r * 100) / 100));
    }
  }

  function applyPreset(kind) {
    let f = `${monthKey}-01`;
    let t = getLastDayOfMonth(monthKey);
    if (kind === '1-10') {
      t = `${monthKey}-10`;
    } else if (kind === '11-20') {
      f = `${monthKey}-11`;
      t = `${monthKey}-20`;
    } else if (kind === '21-end') {
      f = `${monthKey}-21`;
    }
    setFromDate(f);
    setToDate(t);
    setHissabDate(t);
    setNewExpDate(t);
    setNewPayDate(t);
    syncDaysFromDates(f, t);
  }

  async function handleQuickAddExpense(e) {
    if (e) e.preventDefault();
    if (!truck) return;
    const amt = Number(newExpAmount);
    if (!amt || amt <= 0) {
      onNotify('Enter expense amount first.', 'error');
      return;
    }
    const label = newExpLabel.trim() || 'kharcha';
    setSaving(true);
    try {
      await api.addExpense({
        truck_id: truck.id,
        month_key: newExpDate.slice(0, 7),
        expense_date: newExpDate,
        category: classifyExpenseCategory(label),
        description: label,
        amount: amt,
        payment_mode: 'Cash',
        paid_by: 'driver',
      });
      setNewExpAmount('');
      setNewExpLabel('');
      await onChanged();
      await fetchPreview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteExpenseItem(expenseId) {
    setSaving(true);
    try {
      await api.deleteExpense(expenseId);
      await onChanged();
      await fetchPreview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickAddPayment(e) {
    if (e) e.preventDefault();
    if (!truck) return;
    const amt = Number(newPayAmount);
    if (!amt || amt <= 0) {
      onNotify('Enter payment amount first.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.addDriverCollection({
        truck_id: truck.id,
        month_key: newPayDate.slice(0, 7),
        collection_date: newPayDate,
        amount: amt,
        payment_mode: newPayMode === 'cash' ? 'Cash' : 'UPI',
        note: 'Dated payment',
      });
      setNewPayAmount('');
      await onChanged();
      await fetchPreview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCollectionItem(collectionId) {
    setSaving(true);
    try {
      await api.deleteDriverCollection(collectionId);
      await onChanged();
      await fetchPreview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveHissab(e) {
    e.preventDefault();
    if (!truck) return;
    setSaving(true);
    try {
      await api.createHissab({
        truck_id: truck.id,
        month_key: monthKey,
        hissab_date: hissabDate,
        from_date: fromDate,
        to_date: toDate,
        driver_wage_deducted: khorakiNum,
        khoraki_days: Number(khorakiDays) || 0,
        khoraki_rate: Number(khorakiRate) || 0,
        paid_cash: cashNum,
        paid_upi: upiNum,
        notes: hissabNotes.trim(),
      });
      const rate = summary?.driver?.daily_khoraki || truck?.default_daily_khoraki || 0;
      const days = countInclusiveDays(fromDate, toDate);
      setKhorakiDays(days ? String(days) : '');
      setKhorakiRate(rate ? String(rate) : '');
      setKhoraki(rate && days > 0 ? String(Math.round(rate * days * 100) / 100) : '');
      setPaidCash('');
      setPaidUpi('');
      setHissabNotes('');
      onNotify('Hissab saved! Trips and expenses marked settled.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteHissab(id) {
    try {
      await api.deleteHissab(id);
      onNotify('Hissab undone. Trips and items returned to open list.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleSaveOldBaki(overrideAmount = null) {
    if (!truck) return;
    const amt =
      overrideAmount !== null && overrideAmount !== undefined
        ? Number(overrideAmount) || 0
        : Number(oldBakiAmount) || 0;
    const targetMonth = /^\d{4}-\d{2}$/.test(oldBakiMonth) ? oldBakiMonth : monthKey;
    setSaving(true);
    try {
      await api.updateTruck(truck.id, {
        opening_baki_amount: amt,
        opening_baki_month: amt !== 0 ? targetMonth : '',
      });
      if (amt === 0) setOldBakiAmount('0');
      setEditingOldBaki(false);
      onNotify(
        amt !== 0
          ? `Old leftover Baki (${formatINR(amt)} from ${formatMonthLabel(targetMonth)}) saved!`
          : 'Old leftover Baki cleared.',
        'success',
      );
      await onChanged();
      await fetchPreview();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddStandaloneCollection(e) {
    e.preventDefault();
    if (!truck) return;
    const amt = Number(colForm.amount);
    if (!amt || amt <= 0) {
      onNotify('Enter an amount greater than 0.', 'error');
      return;
    }
    setSaving(true);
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
      onNotify('Payment received from driver saved.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Exact Excel-Style Hissab Sheet */}
        <div className="space-y-4 lg:col-span-7">
          <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
            {/* Period Picker Header */}
            <div className="border-b border-slate-300 bg-slate-50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-1.5 text-sm font-semibold text-white">
                    <FileSpreadsheet className="h-4 w-4" />
                    1. Choose Dates &amp; Take Hissab
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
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
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-700 hover:bg-emerald-50"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">From Date</span>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFromDate(val);
                      syncDaysFromDates(val, toDate);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">To Date</span>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setToDate(val);
                      syncDaysFromDates(fromDate, val);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600">Hissab Date</span>
                  <input
                    type="date"
                    value={hissabDate}
                    onChange={(e) => setHissabDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base sm:text-sm"
                  />
                </label>
              </div>
            </div>

            {/* Quick Starting Old Leftover Baki Banner (for money left from before starting the app) */}
            <div className="border-b border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs">
              {!editingOldBaki ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-amber-950">
                    {truck?.opening_baki_amount ? (
                      <>
                        <strong>Old Leftover Baki Entered:</strong>{' '}
                        {formatINR(truck.opening_baki_amount)}{' '}
                        <span className="text-amber-800">
                          (from {formatMonthLabel(truck.opening_baki_month || monthKey)})
                        </span>
                      </>
                    ) : (
                      <span>
                        <strong>Last month money left before this?</strong> Add your starting
                        leftover balance here.
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOldBakiAmount(
                        truck?.opening_baki_amount ? String(truck.opening_baki_amount) : '',
                      );
                      setOldBakiMonth(truck?.opening_baki_month || monthKey);
                      setEditingOldBaki(true);
                    }}
                    className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    {truck?.opening_baki_amount ? 'Edit Old Baki' : '+ Add Last Month Left'}
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-amber-950">
                      Last Month Leftover Amount (₹)
                    </span>
                    <input
                      aria-label="Last month leftover amount"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      placeholder="e.g. 19000"
                      value={oldBakiAmount}
                      onChange={(e) => setOldBakiAmount(e.target.value)}
                      className="w-36 rounded-md border border-amber-400 bg-white px-2.5 py-1.5 text-sm font-bold text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[11px] font-semibold text-amber-950">
                      Add From Month
                    </span>
                    <input
                      aria-label="Old baki starting month"
                      type="month"
                      value={oldBakiMonth}
                      onChange={(e) => setOldBakiMonth(e.target.value)}
                      className="rounded-md border border-amber-400 bg-white px-2 py-1.5 text-xs font-semibold text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveOldBaki()}
                    className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    Save Old Baki
                  </button>
                  {truck?.opening_baki_amount ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveOldBaki(0)}
                      className="rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      Clear
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setEditingOldBaki(false)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {preview?.pending_bhada_count > 0 && (
              <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  {preview.pending_bhada_count} trip(s) in these dates still have missing Bhada.
                </span>
                <button
                  type="button"
                  onClick={onOpenTrips}
                  className="font-bold text-amber-900 underline"
                >
                  Add Bhada First
                </button>
              </div>
            )}

            {/* Excel Sheet Matching Screenshot: Amount | Item / Date | Type | Action */}
            {loadingPreview || !preview ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Loading Hissab sheet...
              </div>
            ) : (
              <form onSubmit={handleSaveHissab}>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] border-collapse text-sm tabular-nums">
                    <thead>
                      <tr className="bg-emerald-900 text-xs font-semibold uppercase text-white">
                        <th className="w-36 border border-emerald-800 px-3 py-2.5 text-right">
                          Amount (₹)
                        </th>
                        <th className="border border-emerald-800 px-3 py-2.5 text-left">
                          Item / Date
                        </th>
                        <th className="w-28 border border-emerald-800 px-3 py-2.5 text-left">
                          Mode / Label
                        </th>
                        <th className="w-20 border border-emerald-800 px-2 py-2.5 text-center">
                          Row
                        </th>
                      </tr>
                    </thead>

                    <tbody>
                      {/* Previous Leftover Baki if non-zero */}
                      {preview.previous_unpaid_baki !== 0 && (
                        <tr className="bg-amber-50/70 font-semibold text-amber-950">
                          <td className="border border-slate-300 px-3 py-2.5 text-right text-base">
                            {formatINR(preview.previous_unpaid_baki)}
                          </td>
                          <td className="border border-slate-300 px-3 py-2.5">
                            Previous Left (Baki)
                          </td>
                          <td className="border border-slate-300 px-3 py-2.5 text-xs text-amber-800">
                            carried
                          </td>
                          <td className="border border-slate-300 px-2 py-2.5 text-center text-xs text-slate-400">
                            —
                          </td>
                        </tr>
                      )}

                      {/* Starting Row: Total hua */}
                      <tr className="bg-emerald-50/80 font-bold text-slate-900">
                        <td className="border border-slate-300 px-3 py-3 text-right text-base text-emerald-900">
                          {formatINR(preview.total_hua)}
                        </td>
                        <td className="border border-slate-300 px-3 py-3">
                          <div className="text-base">Total hua</div>
                          <div className="text-xs font-normal text-slate-500">
                            {preview.unsettled_trips.length} trip(s) · Bhada{' '}
                            {formatINR(preview.bhada_total)} − Trip Tel {formatINR(preview.tel_total)}{' '}
                            − Maal {formatINR(preview.maal_total)}
                          </div>
                        </td>
                        <td className="border border-slate-300 px-3 py-3 text-xs font-medium text-emerald-800">
                          trips
                        </td>
                        <td className="border border-slate-300 px-2 py-3 text-center text-xs text-slate-400">
                          —
                        </td>
                      </tr>

                      {/* Individual Expense / Diesel rows (like 500 diesel, 200 Diesel, 250 mistri, 150 grease) */}
                      {preview.unsettled_expenses.map((exp) => (
                        <tr key={`exp-${exp.id}`} className="bg-white hover:bg-slate-50">
                          <td className="border border-slate-300 px-3 py-2 text-right font-semibold text-slate-900">
                            {formatINR(exp.amount)}
                          </td>
                          <td className="border border-slate-300 px-3 py-2 text-slate-800">
                            {exp.description || exp.category}
                          </td>
                          <td className="border border-slate-300 px-3 py-2 text-xs text-slate-500">
                            {formatDateShort(exp.expense_date)}
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1.5 text-center">
                            <ConfirmDeleteButton
                              onConfirm={() => handleDeleteExpenseItem(exp.id)}
                              title="Remove expense"
                            />
                          </td>
                        </tr>
                      ))}

                      {/* Inline Quick-Add Expense Row (diesel / mistri / grease) */}
                      <tr className="bg-orange-50/40">
                        <td className="border border-slate-300 p-1">
                          <input
                            aria-label="Add hissab expense amount"
                            type="number"
                            inputMode="decimal"
                            min="1"
                            step="any"
                            placeholder="500"
                            value={newExpAmount}
                            onChange={(e) => setNewExpAmount(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleQuickAddExpense();
                              }
                            }}
                            className="min-h-[36px] w-full rounded border border-orange-300 bg-white px-2 py-1 text-right text-base sm:text-sm focus:border-emerald-700 focus:outline-none"
                          />
                        </td>
                        <td className="border border-slate-300 p-1">
                          <input
                            aria-label="Add hissab expense item"
                            type="text"
                            placeholder="diesel, mistri, grease..."
                            value={newExpLabel}
                            onChange={(e) => setNewExpLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleQuickAddExpense();
                              }
                            }}
                            className="min-h-[36px] w-full rounded border border-orange-300 bg-white px-2 py-1 text-base sm:text-sm focus:border-emerald-700 focus:outline-none"
                          />
                        </td>
                        <td className="border border-slate-300 p-1">
                          <input
                            aria-label="Add hissab expense date"
                            type="date"
                            value={newExpDate}
                            onChange={(e) => setNewExpDate(e.target.value)}
                            className="min-h-[36px] w-full rounded border border-orange-200 bg-white px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="border border-slate-300 p-1 text-center">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleQuickAddExpense}
                            className="inline-flex min-h-[36px] w-full items-center justify-center gap-0.5 rounded bg-orange-600 px-2 py-1 text-xs font-bold text-white hover:bg-orange-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        </td>
                      </tr>

                      {/* Dated UPI / Cash Payments already sent (like 8000 | 19-Nov | upi) */}
                      {preview.unsettled_collections.map((col) => (
                        <tr key={`col-${col.id}`} className="bg-indigo-50/30 hover:bg-indigo-50/60">
                          <td className="border border-slate-300 px-3 py-2 text-right font-semibold text-indigo-950">
                            {formatINR(col.amount)}
                          </td>
                          <td className="border border-slate-300 px-3 py-2 font-medium text-slate-900">
                            {formatDateShort(col.collection_date)}
                          </td>
                          <td className="border border-slate-300 px-3 py-2">
                            <span
                              className={`rounded px-2 py-0.5 text-xs font-bold lowercase ${
                                String(col.payment_mode).toLowerCase() === 'cash'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-indigo-100 text-indigo-800'
                              }`}
                            >
                              {String(col.payment_mode).toLowerCase()}
                            </span>
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1.5 text-center">
                            <ConfirmDeleteButton
                              onConfirm={() => handleDeleteCollectionItem(col.id)}
                              title="Remove payment"
                            />
                          </td>
                        </tr>
                      ))}

                      {/* Inline Quick-Add Dated UPI / Cash Row */}
                      <tr className="bg-indigo-50/40">
                        <td className="border border-slate-300 p-1">
                          <input
                            aria-label="Add dated payment amount"
                            type="number"
                            inputMode="decimal"
                            min="1"
                            step="any"
                            placeholder="8000"
                            value={newPayAmount}
                            onChange={(e) => setNewPayAmount(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleQuickAddPayment();
                              }
                            }}
                            className="min-h-[36px] w-full rounded border border-indigo-300 bg-white px-2 py-1 text-right text-base sm:text-sm focus:border-emerald-700 focus:outline-none"
                          />
                        </td>
                        <td className="border border-slate-300 p-1">
                          <input
                            aria-label="Add dated payment date"
                            type="date"
                            value={newPayDate}
                            onChange={(e) => setNewPayDate(e.target.value)}
                            className="min-h-[36px] w-full rounded border border-indigo-300 bg-white px-2 py-1 text-base sm:text-sm focus:border-emerald-700 focus:outline-none"
                          />
                        </td>
                        <td className="border border-slate-300 p-1">
                          <select
                            aria-label="Add dated payment mode"
                            value={newPayMode}
                            onChange={(e) => setNewPayMode(e.target.value)}
                            className="min-h-[36px] w-full rounded border border-indigo-300 bg-white px-2 py-1 text-sm font-medium"
                          >
                            <option value="upi">upi</option>
                            <option value="cash">cash</option>
                          </select>
                        </td>
                        <td className="border border-slate-300 p-1 text-center">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={handleQuickAddPayment}
                            className="inline-flex min-h-[36px] w-full items-center justify-center gap-0.5 rounded bg-indigo-700 px-2 py-1 text-xs font-bold text-white hover:bg-indigo-800"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        </td>
                      </tr>

                      {/* Subtotal Row: Total hua | bachat */}
                      <tr className="bg-slate-200/80 font-bold text-slate-900">
                        <td className="border border-slate-300 px-3 py-2.5 text-right text-base">
                          {formatINR(totalHuaBachat)}
                        </td>
                        <td className="border border-slate-300 px-3 py-2.5 text-base">
                          Total hua
                        </td>
                        <td className="border border-slate-300 px-3 py-2.5 text-sm font-bold text-emerald-800">
                          bachat
                        </td>
                        <td className="border border-slate-300 px-2 py-2.5" />
                      </tr>

                      {/* Khoraki Row (Daily Basis: Days × ₹/day or direct total) */}
                      <tr className="bg-white">
                        <td className="border border-slate-300 p-1">
                          <input
                            aria-label="Khoraki amount"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            placeholder="9000"
                            value={khoraki}
                            onChange={(e) => {
                              setKhoraki(e.target.value);
                              if (khorakiRate) setKhorakiRate('');
                            }}
                            className="min-h-[40px] w-full rounded border-2 border-emerald-600 bg-white px-2.5 py-1 text-right text-base font-bold text-slate-900 focus:outline-none sm:text-sm"
                          />
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-base font-bold text-slate-900">
                          <div>Khoraki</div>
                          <div className="text-[11px] font-normal text-slate-500">
                            Daily basis (not per trip)
                          </div>
                        </td>
                        <td colSpan={2} className="border border-slate-300 p-1.5">
                          <div className="flex flex-wrap items-center gap-1 text-xs">
                            <input
                              aria-label="Khoraki days"
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              placeholder="Days"
                              value={khorakiDays}
                              onChange={(e) => updateKhorakiDaily(e.target.value, khorakiRate)}
                              className="w-14 rounded border border-slate-300 bg-slate-50 px-1.5 py-1 text-center font-semibold text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
                            />
                            <span className="text-slate-500">d × ₹</span>
                            <input
                              aria-label="Daily Khoraki rate"
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              placeholder="300"
                              value={khorakiRate}
                              onChange={(e) => updateKhorakiDaily(khorakiDays, e.target.value)}
                              className="w-16 rounded border border-slate-300 bg-slate-50 px-1.5 py-1 text-right font-semibold text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
                            />
                            <span className="text-slate-500">/day</span>
                          </div>
                        </td>
                      </tr>

                      {/* Final Left Row */}
                      <tr
                        className={`font-bold ${
                          leftAmount > 0.01 ? 'bg-amber-100/90 text-amber-950' : 'bg-emerald-100/80 text-emerald-950'
                        }`}
                      >
                        <td className="border border-slate-300 px-3 py-3 text-right text-lg">
                          {formatINR(leftAmount)}
                        </td>
                        <td className="border border-slate-300 px-3 py-3 text-base">
                          left
                        </td>
                        <td colSpan={2} className="border border-slate-300 px-3 py-3 text-xs">
                          {leftAmount > 0.01
                            ? 'Driver still needs to give this'
                            : 'Nothing left with driver'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Optional Extra Payment Today on Hissab Day + Save Button */}
                <div className="space-y-3 border-t border-slate-300 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                      2. Paid on Hissab Day? (Optional)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const due = Math.max(0, leftAmount);
                          setPaidUpi(due ? String(due) : '0');
                          setPaidCash('0');
                        }}
                        className="rounded-md bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Paid Full by UPI
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const due = Math.max(0, leftAmount);
                          setPaidCash(due ? String(due) : '0');
                          setPaidUpi('0');
                        }}
                        className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        Paid Full by Cash
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPaidCash('0');
                          setPaidUpi('0');
                        }}
                        className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        Keep as Left (Next Month)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-600">
                        Cash Given Today (₹)
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder="0"
                        value={paidCash}
                        onChange={(e) => setPaidCash(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base tabular-nums sm:text-sm"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-slate-600">
                        UPI Given Today (₹)
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder="0"
                        value={paidUpi}
                        onChange={(e) => setPaidUpi(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base tabular-nums sm:text-sm"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums">
                    <span className="text-slate-700">Final Baki Left After Today:</span>
                    <span className={finalClosingBaki > 0.01 ? 'text-amber-700' : 'text-emerald-700'}>
                      {formatINR(finalClosingBaki)}
                    </span>
                  </div>

                  <input
                    type="text"
                    placeholder="Optional note (e.g. Nov hissab)"
                    value={hissabNotes}
                    onChange={(e) => setHissabNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm"
                  />

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {saving ? 'Saving Hissab...' : 'Save This Hissab'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Right: Saved Hissab Sheets (Rendered in the Same Excel Layout) + Old Baki Payment */}
        <div className="space-y-5 lg:col-span-5">
          {/* Saved Hissabs */}
          <div className="rounded-xl border border-slate-300 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  Saved Hissabs in {formatMonthLabel(monthKey)} ({hissabs.length})
                </h3>
              </div>
            </div>

            {hissabs.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500">
                No Hissab saved in {formatMonthLabel(monthKey)} yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {hissabs.map((h, idx) => {
                  const items = parseHissabItems(h);
                  const totalHua = h.bhada_total - h.tel_total - h.maal_total;
                  const bachatSub =
                    h.bachat_subtotal ||
                    h.opening_baki + totalHua - h.kharcha_total - (h.pre_paid_total || 0);
                  const leftBeforeToday = bachatSub - h.driver_wage_deducted;
                  const paidToday = h.paid_cash + h.paid_upi;

                  return (
                    <div key={h.id} className="p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div>
                          <span className="rounded bg-emerald-800 px-2 py-0.5 text-xs font-bold text-white">
                            Hissab #{idx + 1}
                          </span>
                          <span className="ml-2 text-xs font-semibold text-slate-700">
                            {formatDateShort(h.from_date)} to {formatDateShort(h.to_date)}
                          </span>
                        </div>
                        <ConfirmDeleteButton
                          onConfirm={() => handleDeleteHissab(h.id)}
                          label="Undo"
                          title="Undo this Hissab"
                        />
                      </div>

                      <table className="w-full border-collapse text-xs tabular-nums">
                        <tbody>
                          {h.opening_baki !== 0 && (
                            <tr className="bg-amber-50/70">
                              <td className="w-28 border border-slate-300 px-2 py-1 text-right font-semibold">
                                {formatINR(h.opening_baki)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1">Prev Baki</td>
                              <td className="w-20 border border-slate-300 px-2 py-1" />
                            </tr>
                          )}
                          <tr className="bg-emerald-50/70 font-bold">
                            <td className="w-28 border border-slate-300 px-2 py-1 text-right">
                              {formatINR(totalHua)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1">Total hua</td>
                            <td className="w-20 border border-slate-300 px-2 py-1" />
                          </tr>
                          {items.expenses.map((item, i) => (
                            <tr key={`se-${i}`}>
                              <td className="border border-slate-300 px-2 py-1 text-right">
                                {formatINR(item.amount)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1">{item.label}</td>
                              <td className="border border-slate-300 px-2 py-1 text-slate-400" />
                            </tr>
                          ))}
                          {items.collections.map((item, i) => (
                            <tr key={`sc-${i}`}>
                              <td className="border border-slate-300 px-2 py-1 text-right">
                                {formatINR(item.amount)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1">
                                {formatDateShort(item.date)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1 lowercase text-indigo-700">
                                {item.mode}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-slate-100 font-bold">
                            <td className="border border-slate-300 px-2 py-1 text-right">
                              {formatINR(bachatSub)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1">Total hua</td>
                            <td className="border border-slate-300 px-2 py-1 text-emerald-700">
                              bachat
                            </td>
                          </tr>
                          <tr>
                            <td className="border border-slate-300 px-2 py-1 text-right">
                              {formatINR(h.driver_wage_deducted)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1 font-medium">
                              Khoraki
                            </td>
                            <td className="border border-slate-300 px-2 py-1 text-[11px] text-slate-500">
                              {items.khoraki?.days > 0 && items.khoraki?.rate > 0
                                ? `${items.khoraki.days}d × ₹${items.khoraki.rate}/d`
                                : ''}
                            </td>
                          </tr>
                          <tr className="bg-amber-50 font-bold">
                            <td className="border border-slate-300 px-2 py-1 text-right">
                              {formatINR(leftBeforeToday)}
                            </td>
                            <td className="border border-slate-300 px-2 py-1">left</td>
                            <td className="border border-slate-300 px-2 py-1" />
                          </tr>
                          {paidToday > 0 && (
                            <tr className="bg-emerald-50">
                              <td className="border border-slate-300 px-2 py-1 text-right font-semibold text-emerald-800">
                                − {formatINR(paidToday)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1">
                                Paid on {formatDateShort(h.hissab_date)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1 text-[11px] font-bold">
                                Baki: {formatINR(h.closing_baki)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                      {h.notes && (
                        <div className="mt-1.5 text-xs text-slate-500">Note: {h.notes}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Driver Paid Old / Leftover Money (Outside Hissab) */}
          <form
            onSubmit={handleAddStandaloneCollection}
            className="rounded-xl border border-slate-300 bg-white p-4 shadow-xs"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
                  <ArrowDownLeft className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Driver Paid Old / Leftover Money
                  </h3>
                  <p className="text-xs text-slate-500">
                    Record Cash or UPI when the driver pays last month&apos;s leftover amount.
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
                      note: prev.note || 'Old Baki paid',
                    }))
                  }
                  className="shrink-0 rounded-md bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100"
                >
                  Fill {formatINR(totals.closing_baki)}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Date</span>
                <input
                  type="date"
                  required
                  value={colForm.collection_date}
                  onChange={(e) =>
                    setColForm({ ...colForm, collection_date: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base sm:text-sm"
                />
              </label>
              <label className="block">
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
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-base tabular-nums sm:text-sm"
                />
              </label>
              <label className="block">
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
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Note</span>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Last month left"
                    value={colForm.note}
                    onChange={(e) => setColForm({ ...colForm, note: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    Save
                  </button>
                </div>
              </label>
            </div>

            {collections.length > 0 && (
              <div className="mt-4 border-t border-slate-200 pt-3">
                <div className="mb-2 text-xs font-bold text-slate-600">
                  All Cash / UPI Entries in {formatMonthLabel(monthKey)} ({collections.length})
                </div>
                <div className="space-y-1.5">
                  {collections.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs tabular-nums"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800">
                          {formatDateShort(c.collection_date)}
                        </span>
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold lowercase text-indigo-700">
                          {c.payment_mode}
                        </span>
                        {c.hissab_id ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            in Hissab
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{formatINR(c.amount)}</span>
                        <ConfirmDeleteButton
                          onConfirm={() => handleDeleteCollectionItem(c.id)}
                          title="Delete entry"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
