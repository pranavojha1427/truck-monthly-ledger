import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CopyPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import {
  fileToBase64,
  formatDateShort,
  formatINR,
  formatNum,
  getDefaultDateForMonth,
} from '../utils/format';

function buildInitialDraft(truck, monthKey, lastDate) {
  return {
    trip_date: lastDate || getDefaultDateForMonth(monthKey),
    trip_count: '1',
    place: '',
    bhada: '',
    tel_amount: '',
    tel_liters: '',
    km: '',
    maal_price: truck?.default_maal_price ? String(truck.default_maal_price) : '0',
    notes: '',
  };
}

function previewDraftMetrics(draft, dieselRate) {
  const bhada = Number(draft.bhada) || 0;
  const rawTelAmt = Number(draft.tel_amount) || 0;
  const rawTelLiters = Number(draft.tel_liters) || 0;
  const km = Number(draft.km) || 0;
  const maal = Number(draft.maal_price) || 0;
  const rate = Number(dieselRate) || 0;

  const telAmt = rawTelAmt > 0 ? rawTelAmt : rawTelLiters > 0 && rate > 0 ? rawTelLiters * rate : 0;
  const telLiters =
    rawTelLiters > 0 ? rawTelLiters : rawTelAmt > 0 && rate > 0 ? rawTelAmt / rate : 0;
  const mileage = km > 0 && telLiters > 0 ? km / telLiters : null;
  const bachat = bhada - telAmt - maal;

  return { telAmt, telLiters, mileage, bachat };
}

export function TripsTab({ summary, monthKey, onChanged, onNotify }) {
  const truck = summary?.truck;
  const trips = summary?.trips || [];
  const totals = summary?.totals || {};
  const knownPlaces = summary?.known_places || [];

  const lastTripDate = trips.length > 0 ? trips[trips.length - 1].trip_date : '';
  const [draft, setDraft] = useState(() => buildInitialDraft(truck, monthKey, lastTripDate));
  const [search, setSearch] = useState('');
  const [onlyPendingBhada, setOnlyPendingBhada] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [quickBhadaId, setQuickBhadaId] = useState(null);
  const [quickBhadaValue, setQuickBhadaValue] = useState('');

  const fileInputRef = useRef(null);
  const placeInputRef = useRef(null);

  useEffect(() => {
    setDraft(buildInitialDraft(truck, monthKey, lastTripDate));
    setEditingId(null);
    setEditDraft(null);
    setQuickBhadaId(null);
    setOnlyPendingBhada(false);
  }, [truck?.id, monthKey]);

  const draftPreview = useMemo(
    () => previewDraftMetrics(draft, truck?.default_diesel_rate),
    [draft, truck?.default_diesel_rate],
  );

  const pendingCount = totals.pending_bhada_count || 0;

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips.filter((t) => {
      if (onlyPendingBhada && !t.bhada_pending) return false;
      if (!q) return true;
      return (
        t.place.toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q) ||
        formatDateShort(t.trip_date).toLowerCase().includes(q)
      );
    });
  }, [trips, search, onlyPendingBhada]);

  async function handleAddTrip(e) {
    e.preventDefault();
    if (!truck) return;
    if (!draft.place.trim()) {
      onNotify('Please enter a Place / destination.', 'error');
      placeInputRef.current?.focus();
      return;
    }

    const bhadaNum = Number(draft.bhada) || 0;
    const isBhadaEmpty = draft.bhada === '' || bhadaNum <= 0;

    setSaving(true);
    try {
      await api.createTrip({
        truck_id: truck.id,
        trip_date: draft.trip_date,
        trip_count: Number(draft.trip_count) || 1,
        place: draft.place.trim(),
        bhada: bhadaNum,
        bhada_pending: isBhadaEmpty ? 1 : 0,
        tel_amount: Number(draft.tel_amount) || 0,
        tel_liters: Number(draft.tel_liters) || 0,
        km: Number(draft.km) || 0,
        maal_price: Number(draft.maal_price) || 0,
        notes: draft.notes.trim(),
      });
      setDraft((prev) => ({
        ...buildInitialDraft(truck, monthKey, prev.trip_date),
        trip_date: prev.trip_date,
      }));
      onNotify(
        isBhadaEmpty
          ? 'Trip saved (marked Pending Bhada so you can add it later).'
          : 'Trip added to ledger.',
        'success',
      );
      await onChanged();
      placeInputRef.current?.focus();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function startQuickBhada(trip) {
    setEditingId(null);
    setQuickBhadaId(trip.id);
    setQuickBhadaValue(trip.bhada > 0 ? String(trip.bhada) : '');
  }

  async function saveQuickBhada(trip) {
    const val = Number(quickBhadaValue) || 0;
    setSaving(true);
    try {
      await api.updateTrip(trip.id, {
        bhada: val,
        bhada_pending: val > 0 ? 0 : 1,
      });
      setQuickBhadaId(null);
      setQuickBhadaValue('');
      onNotify(`Updated Bhada for ${trip.place} (${formatDateShort(trip.trip_date)}).`, 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(trip) {
    setQuickBhadaId(null);
    setEditingId(trip.id);
    setEditDraft({
      trip_date: trip.trip_date,
      trip_count: String(trip.trip_count),
      place: trip.place,
      bhada: String(trip.bhada),
      tel_amount: String(trip.tel_amount),
      tel_liters: String(trip.tel_liters),
      km: String(trip.km),
      maal_price: String(trip.maal_price),
      notes: trip.notes || '',
    });
  }

  async function saveEdit(tripId) {
    if (!editDraft || !editDraft.place.trim()) {
      onNotify('Place cannot be empty.', 'error');
      return;
    }
    const bhadaNum = Number(editDraft.bhada) || 0;
    setSaving(true);
    try {
      await api.updateTrip(tripId, {
        trip_date: editDraft.trip_date,
        trip_count: Number(editDraft.trip_count) || 1,
        place: editDraft.place.trim(),
        bhada: bhadaNum,
        bhada_pending: bhadaNum > 0 ? 0 : 1,
        tel_amount: Number(editDraft.tel_amount) || 0,
        tel_liters: Number(editDraft.tel_liters) || 0,
        km: Number(editDraft.km) || 0,
        maal_price: Number(editDraft.maal_price) || 0,
        notes: editDraft.notes.trim(),
      });
      setEditingId(null);
      setEditDraft(null);
      onNotify('Trip updated.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tripId) {
    setSaving(true);
    try {
      await api.deleteTrip(tripId);
      onNotify('Trip deleted.', 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !truck) return;

    setImporting(true);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await api.importTrips({
        truck_id: truck.id,
        month_key: monthKey,
        filename: file.name,
        content_base64: contentBase64,
      });
      onNotify(`Imported ${res.imported_count} trip(s) from ${file.name}.`, 'success');
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setImporting(false);
    }
  }

  function prefillSameDate(dateStr) {
    setDraft((prev) => ({
      ...prev,
      trip_date: dateStr,
      km: '',
    }));
    placeInputRef.current?.focus();
    placeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <div className="space-y-4">
      {/* Quick Add Trip Form */}
      <form
        onSubmit={handleAddTrip}
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Add Trip Entry</h2>
            <p className="text-xs text-slate-500">
              You can save the <strong>Place</strong> now and leave <strong>Bhada</strong> blank
              to fill in days later. Diesel rate (₹{truck?.default_diesel_rate ?? 95}/L) estimates
              missing fuel values.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="rounded-md bg-slate-100 px-2.5 py-1 font-medium text-slate-700 tabular-nums">
              Mileage:{' '}
              {draftPreview.mileage !== null ? `${formatNum(draftPreview.mileage)} km/L` : '—'}
            </span>
            <span
              className={`rounded-md px-2.5 py-1 font-semibold tabular-nums ${
                draftPreview.bachat >= 0
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-rose-50 text-rose-700'
              }`}
            >
              Est. Bachat: {formatINR(draftPreview.bachat)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-9">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Date</span>
            <input
              type="date"
              required
              value={draft.trip_date}
              onChange={(e) => setDraft({ ...draft, trip_date: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Trip</span>
            <input
              type="number"
              inputMode="numeric"
              min="1"
              value={draft.trip_count}
              onChange={(e) => setDraft({ ...draft, trip_count: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="col-span-2 block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Place *</span>
            <input
              ref={placeInputRef}
              type="text"
              list="known-places-list"
              placeholder="e.g. Mankar, Panagarh"
              value={draft.place}
              onChange={(e) => setDraft({ ...draft, place: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
            <datalist id="known-places-list">
              {knownPlaces.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">
              Bhada (₹)
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="Add later"
              value={draft.bhada}
              onChange={(e) => setDraft({ ...draft, bhada: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Tel (₹)</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="0"
              value={draft.tel_amount}
              onChange={(e) => setDraft({ ...draft, tel_amount: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Tel (Liters)</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="Opt."
              value={draft.tel_liters}
              onChange={(e) => setDraft({ ...draft, tel_liters: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">KM</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="0"
              value={draft.km}
              onChange={(e) => setDraft({ ...draft, km: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Maal ka price</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="0"
              value={draft.maal_price}
              onChange={(e) => setDraft({ ...draft, maal_price: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-base tabular-nums sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            placeholder="Optional notes (e.g. party name, material, remarks)"
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-base sm:py-1.5 sm:text-sm focus:border-teal-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-50 sm:w-auto sm:py-2"
          >
            <Plus className="h-4 w-4" />
            Add Trip
          </button>
        </div>
      </form>

      {/* Pending Bhada Alert Banner */}
      {pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>
                {pendingCount} trip{pendingCount === 1 ? '' : 's'}
              </strong>{' '}
              still need Bhada added. Click <strong>+ Add Bhada</strong> on any row below to
              enter it in one click.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOnlyPendingBhada((v) => !v)}
            className={`rounded-lg px-3 py-1 font-semibold transition ${
              onlyPendingBhada
                ? 'bg-amber-700 text-white'
                : 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-100'
            }`}
          >
            {onlyPendingBhada ? 'Show All Trips' : `Show Pending Bhada (${pendingCount})`}
          </button>
        </div>
      )}

      {/* Toolbar & Excel-like Trip Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Daily Trip Ledger ({filteredTrips.length}
              {onlyPendingBhada ? ` of ${trips.length}` : ''})
            </h3>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search place or date..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-48 rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs focus:border-teal-600 focus:outline-none sm:w-64"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={handleImportFile}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              title="Import existing Excel (.xlsx) or CSV sheet with Date, Trip, Place, Bhada, Tel, KM, Maal ka price"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? 'Importing...' : 'Import Excel / CSV'}
            </button>
          </div>
        </div>

        {/* Mobile Trip Cards (< md) */}
        <div className="divide-y divide-slate-100 md:hidden">
          {filteredTrips.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              {trips.length === 0
                ? 'No trips logged for this month yet. Add a trip above or import your Excel/CSV sheet.'
                : 'No trips match your filter.'}
            </div>
          ) : (
            filteredTrips.map((trip) => {
              const isEditing = editingId === trip.id;
              const isQuickBhada = quickBhadaId === trip.id;

              if (isEditing && editDraft) {
                return (
                  <div key={trip.id} className="space-y-3 bg-amber-50/60 p-4">
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">Date</span>
                        <input
                          type="date"
                          value={editDraft.trip_date}
                          onChange={(e) => setEditDraft({ ...editDraft, trip_date: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">Trip</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          value={editDraft.trip_count}
                          onChange={(e) => setEditDraft({ ...editDraft, trip_count: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base tabular-nums"
                        />
                      </label>
                      <label className="col-span-2 block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">Place</span>
                        <input
                          type="text"
                          value={editDraft.place}
                          onChange={(e) => setEditDraft({ ...editDraft, place: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">Bhada (₹)</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          value={editDraft.bhada}
                          onChange={(e) => setEditDraft({ ...editDraft, bhada: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">Maal Price</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          value={editDraft.maal_price}
                          onChange={(e) => setEditDraft({ ...editDraft, maal_price: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">Tel (₹)</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          value={editDraft.tel_amount}
                          onChange={(e) => setEditDraft({ ...editDraft, tel_amount: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-600">KM</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          value={editDraft.km}
                          onChange={(e) => setEditDraft({ ...editDraft, km: e.target.value })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-base tabular-nums"
                        />
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveEdit(trip.id)}
                        disabled={saving}
                        className="flex-1 rounded-lg bg-teal-700 py-2 text-sm font-semibold text-white"
                      >
                        Save Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditDraft(null);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div key={trip.id} className="space-y-2.5 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700 tabular-nums">
                          {formatDateShort(trip.trip_date)}
                        </span>
                        <span className="text-xs text-slate-500">Trip {trip.trip_count}</span>
                        {trip.hissab_id ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Settled
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-base font-bold text-slate-900">{trip.place}</div>
                      {trip.notes && <div className="text-xs text-slate-500">{trip.notes}</div>}
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-[11px] font-medium text-slate-500">Bachat</div>
                      <div
                        className={`text-base font-bold ${
                          trip.bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatINR(trip.bachat)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs tabular-nums">
                    <div>
                      <div className="text-[11px] text-slate-500">Bhada</div>
                      {isQuickBhada ? (
                        <div className="mt-1 flex items-center gap-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="any"
                            autoFocus
                            placeholder="₹"
                            value={quickBhadaValue}
                            onChange={(e) => setQuickBhadaValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveQuickBhada(trip);
                              }
                            }}
                            className="w-24 rounded border border-teal-600 bg-white px-2 py-1 text-base font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => saveQuickBhada(trip)}
                            className="rounded bg-teal-700 p-1.5 text-white"
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickBhadaId(null)}
                            className="rounded border border-slate-300 bg-white p-1.5 text-slate-600"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : trip.bhada_pending ? (
                        <button
                          type="button"
                          onClick={() => startQuickBhada(trip)}
                          className="mt-0.5 inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800"
                        >
                          + Add Bhada
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startQuickBhada(trip)}
                          className="mt-0.5 text-sm font-semibold text-slate-900 underline decoration-slate-300"
                        >
                          {formatINR(trip.bhada)}
                        </button>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">Tel (Fuel)</div>
                      <div className="mt-0.5 text-sm font-medium text-slate-900">
                        {trip.effective_tel_amount > 0
                          ? `${formatINR(trip.effective_tel_amount)} (${formatNum(trip.effective_tel_liters)} L)`
                          : '—'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">KM &amp; Mileage</div>
                      <div className="mt-0.5 font-medium text-slate-800">
                        {trip.km > 0 ? `${formatNum(trip.km)} km` : '—'}
                        {trip.mileage !== null ? ` · ${formatNum(trip.mileage)} km/L` : ''}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">Maal ka price</div>
                      <div className="mt-0.5 font-medium text-slate-800">
                        {formatINR(trip.maal_price)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => prefillSameDate(trip.trip_date)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      Same Date
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(trip)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(trip.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })
          )}
          {trips.length > 0 && (
            <div className="bg-slate-50 p-4 text-xs font-semibold tabular-nums">
              <div className="flex justify-between text-slate-700">
                <span>Monthly Totals ({totals.total_trips} trips · {formatNum(totals.total_km)} km)</span>
                <span className={totals.trip_bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                  Bachat: {formatINR(totals.trip_bachat)}
                </span>
              </div>
              <div className="mt-1 flex justify-between text-slate-500 font-normal">
                <span>Bhada {formatINR(totals.total_bhada)}</span>
                <span>Tel {formatINR(totals.total_tel_amount)}</span>
                <span>Maal {formatINR(totals.total_maal_price)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Spreadsheet Table (md+) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-3 py-2.5">Date</th>
                <th className="px-2 py-2.5 text-center">Trip</th>
                <th className="px-3 py-2.5">Place</th>
                <th className="px-3 py-2.5 text-right">Bhada</th>
                <th className="px-3 py-2.5 text-right">Tel (₹ / L)</th>
                <th className="px-3 py-2.5 text-right">KM</th>
                <th className="px-3 py-2.5 text-right">Mileage</th>
                <th className="px-3 py-2.5 text-right">Bachat</th>
                <th className="px-3 py-2.5 text-right">Maal ka price</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTrips.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-500">
                    {trips.length === 0
                      ? 'No trips logged for this month yet. Add a trip above or import your Excel/CSV sheet.'
                      : 'No trips match your filter.'}
                  </td>
                </tr>
              ) : (
                filteredTrips.map((trip, index) => {
                  const isEditing = editingId === trip.id;
                  const isQuickBhada = quickBhadaId === trip.id;
                  const prevTrip = index > 0 ? filteredTrips[index - 1] : null;
                  const sameDateAsPrev = prevTrip && prevTrip.trip_date === trip.trip_date;

                  if (isEditing && editDraft) {
                    return (
                      <tr key={trip.id} className="bg-amber-50/50">
                        <td className="px-2 py-2">
                          <input
                            type="date"
                            value={editDraft.trip_date}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, trip_date: e.target.value })
                            }
                            className="w-32 rounded border border-slate-300 px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="1"
                            value={editDraft.trip_count}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, trip_count: e.target.value })
                            }
                            className="w-12 rounded border border-slate-300 px-1.5 py-1 text-center text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={editDraft.place}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, place: e.target.value })
                            }
                            className="w-36 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={editDraft.bhada}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, bhada: e.target.value })
                            }
                            className="w-24 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="₹"
                              value={editDraft.tel_amount}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, tel_amount: e.target.value })
                              }
                              className="w-20 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums"
                            />
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="L"
                              value={editDraft.tel_liters}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, tel_liters: e.target.value })
                              }
                              className="w-14 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums"
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={editDraft.km}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, km: e.target.value })
                            }
                            className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-3 py-2 text-right text-xs text-slate-400">Auto</td>
                        <td className="px-3 py-2 text-right text-xs text-slate-400">Auto</td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={editDraft.maal_price}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, maal_price: e.target.value })
                            }
                            className="w-20 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => saveEdit(trip.id)}
                              disabled={saving}
                              className="rounded bg-teal-700 p-1.5 text-white hover:bg-teal-800"
                              title="Save"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                              className="rounded border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={trip.id}
                      onDoubleClick={() => startEdit(trip)}
                      className="transition hover:bg-slate-50/80"
                    >
                      <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-800 tabular-nums">
                        {sameDateAsPrev ? (
                          <span className="text-xs text-slate-400">
                            ↳ {formatDateShort(trip.trip_date)}
                          </span>
                        ) : (
                          formatDateShort(trip.trip_date)
                        )}
                      </td>
                      <td className="px-2 py-2 text-center text-slate-700 tabular-nums">
                        {trip.trip_count}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">{trip.place}</span>
                          {trip.hissab_id ? (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Settled
                            </span>
                          ) : null}
                        </div>
                        {trip.notes && (
                          <div className="text-xs text-slate-500">{trip.notes}</div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {isQuickBhada ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              autoFocus
                              placeholder="₹ Bhada"
                              value={quickBhadaValue}
                              onChange={(e) => setQuickBhadaValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  saveQuickBhada(trip);
                                } else if (e.key === 'Escape') {
                                  setQuickBhadaId(null);
                                }
                              }}
                              className="w-24 rounded border border-teal-600 bg-white px-2 py-1 text-right text-xs font-semibold tabular-nums focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => saveQuickBhada(trip)}
                              disabled={saving}
                              className="rounded bg-teal-700 p-1 text-white hover:bg-teal-800"
                              title="Save Bhada"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuickBhadaId(null)}
                              className="rounded border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100"
                              title="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : trip.bhada_pending ? (
                          <button
                            type="button"
                            onClick={() => startQuickBhada(trip)}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
                            title="Click to enter Bhada now"
                          >
                            + Add Bhada
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startQuickBhada(trip)}
                            className="font-medium text-slate-900 underline decoration-transparent transition hover:text-teal-700 hover:decoration-teal-500"
                            title="Click to update Bhada"
                          >
                            {formatINR(trip.bhada)}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {trip.effective_tel_amount > 0 || trip.effective_tel_liters > 0 ? (
                          <div>
                            <div className="text-slate-900">
                              {formatINR(trip.effective_tel_amount)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatNum(trip.effective_tel_liters)} L
                              {trip.tel_liters_estimated ? ' (est)' : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-slate-800 tabular-nums">
                        {trip.km > 0 ? formatNum(trip.km) : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {trip.mileage !== null ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700">
                            {formatNum(trip.mileage)}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${
                          trip.bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatINR(trip.bachat)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right text-slate-800 tabular-nums">
                        {formatINR(trip.maal_price)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => prefillSameDate(trip.trip_date)}
                            title={`Add another trip on ${formatDateShort(trip.trip_date)}`}
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                          >
                            <CopyPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(trip)}
                            title="Edit full trip row"
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(trip.id)}
                            title="Delete trip"
                            className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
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
            {trips.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900 tabular-nums">
                  <td className="px-3 py-2.5">TOTAL</td>
                  <td className="px-2 py-2.5 text-center">{totals.total_trips}</td>
                  <td className="px-3 py-2.5 text-xs text-slate-500">
                    {trips.length} row{trips.length === 1 ? '' : 's'}
                  </td>
                  <td className="px-3 py-2.5 text-right">{formatINR(totals.total_bhada)}</td>
                  <td className="px-3 py-2.5 text-right">
                    <div>{formatINR(totals.total_tel_amount)}</div>
                    {totals.total_tel_liters > 0 && (
                      <div className="text-[11px] font-normal text-slate-500">
                        {formatNum(totals.total_tel_liters)} L
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">{formatNum(totals.total_km)}</td>
                  <td className="px-3 py-2.5 text-right">
                    {totals.average_mileage !== null ? formatNum(totals.average_mileage) : '—'}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right ${
                      totals.trip_bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatINR(totals.trip_bachat)}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {formatINR(totals.total_maal_price)}
                  </td>
                  <td className="px-3 py-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
