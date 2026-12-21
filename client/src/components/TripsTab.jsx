import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CopyPlus,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import {
  fileToBase64,
  formatDateShort,
  formatINR,
  formatNum,
  getDefaultDateForMonth,
} from '../utils/format';

const EDITABLE_FIELDS = [
  'trip_date',
  'trip_count',
  'place',
  'bhada',
  'tel_amount',
  'tel_liters',
  'km',
  'maal_price',
  'notes',
];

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

  const telAmt =
    rawTelAmt > 0 ? rawTelAmt : rawTelLiters > 0 && rate > 0 ? rawTelLiters * rate : 0;
  const telLiters =
    rawTelLiters > 0 ? rawTelLiters : rawTelAmt > 0 && rate > 0 ? rawTelAmt / rate : 0;
  const mileage = km > 0 && telLiters > 0 ? km / telLiters : null;
  const bachat = bhada - telAmt - maal;

  return { telAmt, telLiters, mileage, bachat };
}

function getRawFieldValue(trip, field) {
  const val = trip[field];
  if (val === null || val === undefined) return '';
  if ((field === 'bhada' || field === 'tel_amount' || field === 'tel_liters' || field === 'km') && Number(val) === 0) {
    return '';
  }
  return String(val);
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
  const [activeCell, setActiveCell] = useState(null); // { id, field, value, original }

  const fileInputRef = useRef(null);
  const newPlaceInputRef = useRef(null);
  const skipNextBlurRef = useRef(false);

  useEffect(() => {
    setDraft(buildInitialDraft(truck, monthKey, lastTripDate));
    setActiveCell(null);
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

  async function handleAddRow(e) {
    if (e) e.preventDefault();
    if (!truck) return;
    if (!draft.place.trim()) {
      onNotify('Enter a Place in the new row first.', 'error');
      newPlaceInputRef.current?.focus();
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
          ? 'Row added (Bhada marked Pending so you can fill it later).'
          : 'Trip row added.',
        'success',
      );
      await onChanged();
      newPlaceInputRef.current?.focus();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleNewRowKeyDown(e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddRow();
    }
  }

  function startCellEdit(trip, field) {
    const raw = getRawFieldValue(trip, field);
    skipNextBlurRef.current = false;
    setActiveCell({ id: trip.id, field, value: raw, original: raw });
  }

  async function commitCell(cellToCommit = activeCell) {
    if (!cellToCommit) return;
    const { id, field, value, original } = cellToCommit;
    const trip = trips.find((t) => t.id === id);
    if (!trip) {
      setActiveCell(null);
      return;
    }

    if (String(value) === String(original)) {
      setActiveCell(null);
      return;
    }

    let payload = {};
    if (field === 'place') {
      if (!value.trim()) {
        onNotify('Place cannot be empty.', 'error');
        setActiveCell(null);
        return;
      }
      payload = { place: value.trim() };
    } else if (field === 'trip_date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        setActiveCell(null);
        return;
      }
      payload = { trip_date: value };
    } else if (field === 'trip_count') {
      payload = { trip_count: Math.max(1, Math.round(Number(value) || 1)) };
    } else if (field === 'bhada') {
      const b = Math.max(0, Number(value) || 0);
      payload = { bhada: b, bhada_pending: b > 0 ? 0 : 1 };
    } else if (field === 'notes') {
      payload = { notes: value.trim() };
    } else {
      payload = { [field]: Math.max(0, Number(value) || 0) };
    }

    setSaving(true);
    try {
      await api.updateTrip(id, payload);
      await onChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleCellKeyDown(e, trip, field) {
    if (e.key === 'Escape') {
      e.preventDefault();
      skipNextBlurRef.current = true;
      setActiveCell(null);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      skipNextBlurRef.current = true;
      const snapshot = activeCell;
      setActiveCell(null);
      await commitCell(snapshot);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      skipNextBlurRef.current = true;
      const snapshot = activeCell;
      const idx = EDITABLE_FIELDS.indexOf(field);
      const nextIdx = e.shiftKey ? idx - 1 : idx + 1;

      await commitCell(snapshot);

      if (nextIdx >= 0 && nextIdx < EDITABLE_FIELDS.length) {
        const nextField = EDITABLE_FIELDS[nextIdx];
        const refreshedTrip = trips.find((t) => t.id === trip.id) || trip;
        startCellEdit(refreshedTrip, nextField);
      } else {
        setActiveCell(null);
      }
    }
  }

  async function handleCellBlur() {
    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }
    const snapshot = activeCell;
    setActiveCell(null);
    await commitCell(snapshot);
  }

  async function handleDelete(tripId) {
    setSaving(true);
    try {
      await api.deleteTrip(tripId);
      onNotify('Row deleted.', 'success');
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
    newPlaceInputRef.current?.focus();
    newPlaceInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderEditableCell(trip, field, displayNode, options = {}) {
    const isActive = activeCell?.id === trip.id && activeCell?.field === field;
    const {
      type = 'text',
      inputMode = undefined,
      align = 'left',
      tdClass = '',
      placeholder = '',
      list = undefined,
    } = options;

    if (isActive) {
      return (
        <td className={`border border-emerald-600 bg-emerald-50/40 p-0 ${tdClass}`}>
          <input
            type={type}
            inputMode={inputMode}
            step={type === 'number' ? 'any' : undefined}
            min={type === 'number' ? (field === 'trip_count' ? '1' : '0') : undefined}
            autoFocus
            list={list}
            placeholder={placeholder}
            value={activeCell.value}
            onChange={(e) => setActiveCell({ ...activeCell, value: e.target.value })}
            onBlur={handleCellBlur}
            onKeyDown={(e) => handleCellKeyDown(e, trip, field)}
            className={`h-full min-h-[34px] w-full bg-white px-2 py-1 text-base text-slate-900 focus:outline-none sm:text-xs ${
              align === 'right'
                ? 'text-right tabular-nums'
                : align === 'center'
                ? 'text-center tabular-nums'
                : 'text-left'
            }`}
          />
        </td>
      );
    }

    return (
      <td
        onClick={() => startCellEdit(trip, field)}
        title="Click to edit cell"
        className={`cursor-cell border border-slate-300 px-2 py-1.5 transition hover:bg-emerald-50/50 ${
          align === 'right'
            ? 'text-right tabular-nums'
            : align === 'center'
            ? 'text-center tabular-nums'
            : 'text-left'
        } ${tdClass}`}
      >
        {displayNode}
      </td>
    );
  }

  return (
    <div className="space-y-3">
      <datalist id="known-places-list">
        {knownPlaces.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>

      {/* Pending Bhada Alert Strip */}
      {pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong>
                {pendingCount} trip{pendingCount === 1 ? '' : 's'}
              </strong>{' '}
              pending Bhada — tap any amber <strong>Pending</strong> cell below to type the
              amount.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOnlyPendingBhada((v) => !v)}
            className={`rounded-md px-2.5 py-1 font-semibold transition ${
              onlyPendingBhada
                ? 'bg-amber-700 text-white'
                : 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-100'
            }`}
          >
            {onlyPendingBhada ? 'Show All Rows' : `Filter Pending (${pendingCount})`}
          </button>
        </div>
      )}

      {/* Excel-Style Spreadsheet Container */}
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
        {/* Excel Ribbon / Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 bg-slate-50 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 rounded-md bg-emerald-800 px-2.5 py-1 text-xs font-semibold text-white">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Trip Sheet ({filteredTrips.length})</span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Find place or date..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-40 rounded-md border border-slate-300 bg-white py-1 pl-7 pr-2.5 text-xs focus:border-emerald-700 focus:outline-none sm:w-52"
              />
            </div>

            <span className="hidden text-[11px] text-slate-500 xl:inline">
              Click any cell to edit · Tab moves across cells · Enter saves
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {lastTripDate && (
              <button
                type="button"
                onClick={() => prefillSameDate(lastTripDate)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <CopyPlus className="h-3.5 w-3.5 text-emerald-700" />
                + Same Date ({formatDateShort(lastTripDate)})
              </button>
            )}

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
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? 'Importing...' : 'Import'}
            </button>

            {truck && (
              <button
                type="button"
                onClick={() =>
                  api
                    .downloadMonthlyXlsx(truck.id, monthKey)
                    .catch((err) => onNotify(err.message, 'error'))
                }
                className="inline-flex items-center gap-1 rounded-md border border-emerald-700 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Export .xlsx
              </button>
            )}
          </div>
        </div>

        {/* Excel Grid Table (works cleanly on both desktop and mobile via horizontal sheet scroll) */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              {/* Excel-style Column Letters Strip */}
              <tr className="bg-slate-100 text-[10px] font-semibold text-slate-500">
                <th className="w-9 border border-slate-300 bg-slate-200/70 py-0.5 text-center" />
                <th className="border border-slate-300 py-0.5 text-center">A</th>
                <th className="border border-slate-300 py-0.5 text-center">B</th>
                <th className="border border-slate-300 py-0.5 text-center">C</th>
                <th className="border border-slate-300 py-0.5 text-center">D</th>
                <th className="border border-slate-300 py-0.5 text-center">E</th>
                <th className="border border-slate-300 py-0.5 text-center">F</th>
                <th className="border border-slate-300 py-0.5 text-center">G</th>
                <th className="border border-slate-300 py-0.5 text-center">H</th>
                <th className="border border-slate-300 py-0.5 text-center">I</th>
                <th className="border border-slate-300 py-0.5 text-center">J</th>
                <th className="border border-slate-300 py-0.5 text-center">K</th>
                <th className="w-16 border border-slate-300 py-0.5 text-center" />
              </tr>
              {/* Column Headers matching user's Excel sheet */}
              <tr className="bg-emerald-900 text-xs font-semibold text-white">
                <th className="border border-emerald-800 px-2 py-2 text-center">#</th>
                <th className="w-28 border border-emerald-800 px-2 py-2">Date</th>
                <th className="w-14 border border-emerald-800 px-2 py-2 text-center">Trip</th>
                <th className="min-w-[160px] border border-emerald-800 px-2 py-2">Place</th>
                <th className="w-28 border border-emerald-800 px-2 py-2 text-right">Bhada</th>
                <th className="w-24 border border-emerald-800 px-2 py-2 text-right">Tel (₹)</th>
                <th className="w-20 border border-emerald-800 px-2 py-2 text-right">Tel (L)</th>
                <th className="w-20 border border-emerald-800 px-2 py-2 text-right">KM</th>
                <th className="w-20 border border-emerald-800 px-2 py-2 text-right">Mileage</th>
                <th className="w-28 border border-emerald-800 px-2 py-2 text-right">Bachat</th>
                <th className="w-28 border border-emerald-800 px-2 py-2 text-right">
                  Maal ka price
                </th>
                <th className="min-w-[130px] border border-emerald-800 px-2 py-2">Notes</th>
                <th className="w-16 border border-emerald-800 px-2 py-2 text-center">Row</th>
              </tr>
            </thead>

            <tbody>
              {filteredTrips.map((trip, index) => {
                const prevTrip = index > 0 ? filteredTrips[index - 1] : null;
                const sameDateAsPrev = prevTrip && prevTrip.trip_date === trip.trip_date;

                return (
                  <tr
                    key={trip.id}
                    className={
                      index % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'
                    }
                  >
                    {/* Row number gutter */}
                    <td className="border border-slate-300 bg-slate-100 px-1.5 py-1.5 text-center text-[11px] font-medium text-slate-500 tabular-nums select-none">
                      {index + 1}
                    </td>

                    {/* Date */}
                    {renderEditableCell(
                      trip,
                      'trip_date',
                      sameDateAsPrev ? (
                        <span className="text-slate-400">
                          ↳ {formatDateShort(trip.trip_date)}
                        </span>
                      ) : (
                        <span className="font-medium text-slate-800">
                          {formatDateShort(trip.trip_date)}
                        </span>
                      ),
                      { type: 'date', tdClass: 'whitespace-nowrap' },
                    )}

                    {/* Trip count */}
                    {renderEditableCell(
                      trip,
                      'trip_count',
                      <span className="text-slate-800">{trip.trip_count}</span>,
                      { type: 'number', inputMode: 'numeric', align: 'center' },
                    )}

                    {/* Place */}
                    {renderEditableCell(
                      trip,
                      'place',
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-medium text-slate-900">{trip.place}</span>
                        {trip.hissab_id ? (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            Settled
                          </span>
                        ) : null}
                      </div>,
                      { list: 'known-places-list' },
                    )}

                    {/* Bhada */}
                    {renderEditableCell(
                      trip,
                      'bhada',
                      trip.bhada_pending ? (
                        <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          Pending
                        </span>
                      ) : (
                        <span className="font-medium text-slate-900">
                          {formatINR(trip.bhada)}
                        </span>
                      ),
                      {
                        type: 'number',
                        inputMode: 'decimal',
                        align: 'right',
                        placeholder: '0',
                        tdClass: trip.bhada_pending ? 'bg-amber-50/60' : '',
                      },
                    )}

                    {/* Tel (₹) */}
                    {renderEditableCell(
                      trip,
                      'tel_amount',
                      trip.effective_tel_amount > 0 ? (
                        <span className="text-slate-900">
                          {formatINR(trip.effective_tel_amount)}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      ),
                      { type: 'number', inputMode: 'decimal', align: 'right', placeholder: '0' },
                    )}

                    {/* Tel (L) */}
                    {renderEditableCell(
                      trip,
                      'tel_liters',
                      trip.effective_tel_liters > 0 ? (
                        <span className="text-slate-700">
                          {formatNum(trip.effective_tel_liters)}
                          {trip.tel_liters_estimated ? '*' : ''}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      ),
                      { type: 'number', inputMode: 'decimal', align: 'right', placeholder: '0' },
                    )}

                    {/* KM */}
                    {renderEditableCell(
                      trip,
                      'km',
                      trip.km > 0 ? (
                        <span className="text-slate-900">{formatNum(trip.km)}</span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      ),
                      { type: 'number', inputMode: 'decimal', align: 'right', placeholder: '0' },
                    )}

                    {/* Mileage (Formula) */}
                    <td className="border border-slate-300 bg-slate-50/80 px-2 py-1.5 text-right font-medium text-slate-700 tabular-nums">
                      {trip.mileage !== null ? formatNum(trip.mileage) : <span className="text-slate-400">—</span>}
                    </td>

                    {/* Bachat (Formula) */}
                    <td
                      className={`border border-slate-300 bg-slate-50/80 px-2 py-1.5 text-right font-bold tabular-nums ${
                        trip.bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {formatINR(trip.bachat)}
                    </td>

                    {/* Maal ka price */}
                    {renderEditableCell(
                      trip,
                      'maal_price',
                      <span className="text-slate-800">{formatINR(trip.maal_price)}</span>,
                      { type: 'number', inputMode: 'decimal', align: 'right', placeholder: '0' },
                    )}

                    {/* Notes */}
                    {renderEditableCell(
                      trip,
                      'notes',
                      trip.notes ? (
                        <span className="text-slate-600">{trip.notes}</span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      ),
                      { placeholder: 'Add note...' },
                    )}

                    {/* Row Actions */}
                    <td className="border border-slate-300 px-1 py-1 text-center">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => prefillSameDate(trip.trip_date)}
                          title={`Add 2nd trip on ${formatDateShort(trip.trip_date)}`}
                          className="rounded p-1 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                        >
                          <CopyPlus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(trip.id)}
                          title="Delete row"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {/* Inline Excel New-Row Entry */}
              <tr className="bg-emerald-50/40">
                <td className="border border-slate-300 bg-emerald-100/70 px-1.5 py-1.5 text-center font-bold text-emerald-800">
                  +
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row date"
                    type="date"
                    value={draft.trip_date}
                    onChange={(e) => setDraft({ ...draft, trip_date: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-1.5 py-1 text-base text-slate-900 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row trip count"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    value={draft.trip_count}
                    onChange={(e) => setDraft({ ...draft, trip_count: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-1.5 py-1 text-center text-base tabular-nums text-slate-900 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    ref={newPlaceInputRef}
                    aria-label="New row place"
                    type="text"
                    list="known-places-list"
                    placeholder="Type Place..."
                    value={draft.place}
                    onChange={(e) => setDraft({ ...draft, place: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row bhada"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Later"
                    value={draft.bhada}
                    onChange={(e) => setDraft({ ...draft, bhada: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row tel rupees"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={draft.tel_amount}
                    onChange={(e) => setDraft({ ...draft, tel_amount: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row tel liters"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Opt."
                    value={draft.tel_liters}
                    onChange={(e) => setDraft({ ...draft, tel_liters: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row km"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={draft.km}
                    onChange={(e) => setDraft({ ...draft, km: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 bg-slate-50/70 px-2 py-1.5 text-right text-slate-500 tabular-nums">
                  {draftPreview.mileage !== null ? formatNum(draftPreview.mileage) : '—'}
                </td>
                <td
                  className={`border border-slate-300 bg-slate-50/70 px-2 py-1.5 text-right font-semibold tabular-nums ${
                    draftPreview.bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {draft.place || draft.bhada || draft.tel_amount ? formatINR(draftPreview.bachat) : '—'}
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row maal price"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={draft.maal_price}
                    onChange={(e) => setDraft({ ...draft, maal_price: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-right text-base tabular-nums text-slate-900 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-0">
                  <input
                    aria-label="New row notes"
                    type="text"
                    placeholder="Note..."
                    value={draft.notes}
                    onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                    onKeyDown={handleNewRowKeyDown}
                    className="h-full min-h-[36px] w-full bg-transparent px-2 py-1 text-base text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none sm:text-xs"
                  />
                </td>
                <td className="border border-slate-300 p-1 text-center">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleAddRow}
                    className="inline-flex w-full items-center justify-center gap-0.5 rounded bg-emerald-700 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </td>
              </tr>
            </tbody>

            {/* Excel TOTAL Summary Row */}
            <tfoot>
              <tr className="bg-slate-200/80 font-bold text-slate-900 tabular-nums">
                <td className="border border-slate-300 px-1.5 py-2 text-center">Σ</td>
                <td className="border border-slate-300 px-2 py-2">TOTAL</td>
                <td className="border border-slate-300 px-2 py-2 text-center">
                  {totals.total_trips || 0}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-[11px] font-medium text-slate-600">
                  {trips.length} row{trips.length === 1 ? '' : 's'}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-right">
                  {formatINR(totals.total_bhada || 0)}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-right">
                  {formatINR(totals.total_tel_amount || 0)}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-right">
                  {formatNum(totals.total_tel_liters || 0)}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-right">
                  {formatNum(totals.total_km || 0)}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-right">
                  {totals.average_mileage !== null && totals.average_mileage !== undefined
                    ? formatNum(totals.average_mileage)
                    : '—'}
                </td>
                <td
                  className={`border border-slate-300 px-2 py-2 text-right ${
                    (totals.trip_bachat || 0) >= 0 ? 'text-emerald-800' : 'text-rose-700'
                  }`}
                >
                  {formatINR(totals.trip_bachat || 0)}
                </td>
                <td className="border border-slate-300 px-2 py-2 text-right">
                  {formatINR(totals.total_maal_price || 0)}
                </td>
                <td colSpan={2} className="border border-slate-300 px-2 py-2 text-[11px] font-normal text-slate-600">
                  * estimated liters from ₹{truck?.default_diesel_rate ?? 95}/L
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
