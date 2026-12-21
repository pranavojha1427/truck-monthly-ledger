import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Columns3,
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
import {
  getAdjacentField,
  getArrowHorizontalDirection,
  shouldNavigateHorizontally,
} from '../utils/tripKeyboardNav';

const BASE_FIELDS = [
  'trip_date',
  'trip_count',
  'place',
  'bhada',
  'tel_amount',
  'km',
  'maal_price',
];

const ALL_FIELDS = [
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
  if (
    (field === 'bhada' ||
      field === 'tel_amount' ||
      field === 'tel_liters' ||
      field === 'km') &&
    Number(val) === 0
  ) {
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
  const [showExtraCols, setShowExtraCols] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [activeCell, setActiveCell] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const fileInputRef = useRef(null);
  const newRowFieldRefs = useRef({});
  const activeCellInputRef = useRef(null);
  const activeCellRef = useRef(null);
  activeCellRef.current = activeCell;
  const keyHandledCellRef = useRef(null);

  useEffect(() => {
    if (!activeCell || !activeCellInputRef.current) return;
    const el = activeCellInputRef.current;
    el.focus();
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (el.type !== 'date') {
      try {
        el.select();
      } catch {
        // ignore unsupported input types
      }
    }
  }, [activeCell?.id, activeCell?.field]);

  useEffect(() => {
    setDraft(buildInitialDraft(truck, monthKey, lastTripDate));
    setActiveCell(null);
    setConfirmDeleteId(null);
    setOnlyPendingBhada(false);
  }, [truck?.id, monthKey]);

  const draftPreview = useMemo(
    () => previewDraftMetrics(draft, truck?.default_diesel_rate),
    [draft, truck?.default_diesel_rate],
  );

  const pendingCount = totals.pending_bhada_count || 0;
  const editableFields = showExtraCols ? ALL_FIELDS : BASE_FIELDS;
  const newRowFields = [...editableFields, '__save__'];

  function focusNewRowField(fieldKey, { selectText = true, centerScroll = false } = {}) {
    const el = newRowFieldRefs.current[fieldKey];
    if (!el) return;
    el.focus();
    el.scrollIntoView({
      behavior: centerScroll ? 'smooth' : 'auto',
      block: centerScroll ? 'center' : 'nearest',
      inline: 'nearest',
    });
    if (selectText && el.tagName?.toLowerCase() === 'input' && el.type !== 'date') {
      try {
        el.select();
      } catch {
        // ignore unsupported input types
      }
    }
  }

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
      onNotify('Please type the Place name first.', 'error');
      focusNewRowField('place', { selectText: false });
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
          ? 'Trip saved! Tap "Add Bhada" in the sheet whenever you get the amount.'
          : 'Trip saved to sheet.',
        'success',
      );
      await onChanged();
      focusNewRowField('place', { selectText: false });
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleNewRowKeyDown(e, fieldKey) {
    if (e.key === 'Enter' && fieldKey !== '__save__') {
      e.preventDefault();
      handleAddRow();
      return;
    }

    const dir = getArrowHorizontalDirection(e);
    if (dir && shouldNavigateHorizontally(e)) {
      const nextField = getAdjacentField(newRowFields, fieldKey, dir);
      if (nextField) {
        e.preventDefault();
        focusNewRowField(nextField, { selectText: true });
      }
    }
  }

  function startCellEdit(trip, field) {
    const raw = getRawFieldValue(trip, field);
    setConfirmDeleteId(null);
    setActiveCell({ id: trip.id, field, value: raw, original: raw });
  }

  async function commitCell(cellToCommit = activeCell, { keepActive = false } = {}) {
    if (!cellToCommit) return;
    const { id, field, value, original } = cellToCommit;
    const trip = trips.find((t) => t.id === id);
    if (!trip) {
      if (!keepActive) setActiveCell(null);
      return;
    }

    if (String(value) === String(original)) {
      if (!keepActive) setActiveCell(null);
      return;
    }

    let payload = {};
    if (field === 'place') {
      if (!value.trim()) {
        onNotify('Place cannot be empty.', 'error');
        if (!keepActive) setActiveCell(null);
        return;
      }
      payload = { place: value.trim() };
    } else if (field === 'trip_date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        if (!keepActive) setActiveCell(null);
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
    const cellKey = `${trip.id}:${field}`;

    if (e.key === 'Escape') {
      e.preventDefault();
      keyHandledCellRef.current = cellKey;
      setActiveCell(null);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      keyHandledCellRef.current = cellKey;
      const snapshot = activeCellRef.current || activeCell;
      setActiveCell(null);
      await commitCell(snapshot);
      return;
    }

    const isTab = e.key === 'Tab';
    const arrowDir = !isTab ? getArrowHorizontalDirection(e) : 0;
    const moveDir = isTab ? (e.shiftKey ? -1 : 1) : arrowDir && shouldNavigateHorizontally(e) ? arrowDir : 0;

    if (moveDir !== 0) {
      const nextField = getAdjacentField(editableFields, field, moveDir);
      if (nextField) {
        e.preventDefault();
        keyHandledCellRef.current = cellKey;
        const snapshot = activeCellRef.current || activeCell;
        const refreshedTrip = trips.find((t) => t.id === trip.id) || trip;
        startCellEdit(refreshedTrip, nextField);
        if (snapshot && String(snapshot.value) !== String(snapshot.original)) {
          await commitCell(snapshot, { keepActive: true });
        }
      } else if (isTab) {
        e.preventDefault();
        keyHandledCellRef.current = cellKey;
        const snapshot = activeCellRef.current || activeCell;
        setActiveCell(null);
        await commitCell(snapshot);
      }
    }
  }

  async function handleCellBlur(id, field) {
    const cellKey = `${id}:${field}`;
    if (keyHandledCellRef.current === cellKey) {
      keyHandledCellRef.current = null;
      return;
    }
    const current = activeCellRef.current;
    if (!current || current.id !== id || current.field !== field) {
      return;
    }
    setActiveCell(null);
    await commitCell(current);
  }

  async function handleDelete(tripId) {
    setSaving(true);
    try {
      await api.deleteTrip(tripId);
      setConfirmDeleteId(null);
      onNotify('Trip removed.', 'success');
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
      onNotify(`Loaded ${res.imported_count} trip(s) from ${file.name}.`, 'success');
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
    focusNewRowField('place', { selectText: true, centerScroll: true });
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
        <td className={`border-2 border-emerald-700 bg-white p-0 ${tdClass}`}>
          <input
            ref={activeCellInputRef}
            type={type}
            inputMode={inputMode}
            step={type === 'number' ? 'any' : undefined}
            min={type === 'number' ? (field === 'trip_count' ? '1' : '0') : undefined}
            list={list}
            placeholder={placeholder}
            value={activeCell.value}
            onChange={(e) => setActiveCell({ ...activeCell, value: e.target.value })}
            onBlur={() => handleCellBlur(trip.id, field)}
            onKeyDown={(e) => handleCellKeyDown(e, trip, field)}
            className={`h-full min-h-[42px] w-full bg-white px-2.5 py-1.5 text-base font-medium text-slate-900 focus:outline-none sm:text-sm ${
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
        title="Tap or click to change"
        className={`cursor-pointer border border-slate-300 px-2.5 py-2.5 text-sm transition hover:bg-emerald-50/60 ${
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

      {/* Friendly Pending Bhada Reminder */}
      {pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
            <span>
              <strong>
                {pendingCount} trip{pendingCount === 1 ? '' : 's'}
              </strong>{' '}
              need Bhada amount. Tap any orange <strong>Add Bhada</strong> button in the sheet below.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOnlyPendingBhada((v) => !v)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              onlyPendingBhada
                ? 'bg-amber-700 text-white'
                : 'border border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
            }`}
          >
            {onlyPendingBhada ? 'Show All Trips' : `Show Only Pending (${pendingCount})`}
          </button>
        </div>
      )}

      {/* Clean Excel Sheet Container */}
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
        {/* Simple Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-300 bg-slate-50 px-3.5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-1.5 text-sm font-semibold text-white">
              <FileSpreadsheet className="h-4 w-4" />
              <span>Daily Trips ({filteredTrips.length})</span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search place..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-44 rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-sm focus:border-emerald-700 focus:outline-none sm:w-52"
              />
            </div>

            <span className="hidden text-xs text-slate-500 xl:inline">
              Tap any box to type · Use ← → arrow keys to move left/right
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastTripDate && (
              <button
                type="button"
                onClick={() => prefillSameDate(lastTripDate)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <CopyPlus className="h-4 w-4 text-emerald-700" />
                2nd Trip on {formatDateShort(lastTripDate)}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowExtraCols((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                showExtraCols
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Columns3 className="h-4 w-4" />
              {showExtraCols ? 'Hide Liters & Notes' : 'Show Liters & Notes'}
            </button>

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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {importing ? 'Loading...' : 'Load Excel'}
            </button>

            {truck && (
              <button
                type="button"
                onClick={() =>
                  api
                    .downloadMonthlyXlsx(truck.id, monthKey)
                    .catch((err) => onNotify(err.message, 'error'))
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Save Excel
              </button>
            )}
          </div>
        </div>

        {/* Clean 9-Column Excel Sheet (or 11 columns when Liters & Notes toggled on) */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className="bg-emerald-900 text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
                <th className="w-10 border border-emerald-800 px-2 py-3 text-center">#</th>
                <th className="w-28 border border-emerald-800 px-2.5 py-3">Date</th>
                <th className="w-14 border border-emerald-800 px-2 py-3 text-center">Trip</th>
                <th className="min-w-[160px] border border-emerald-800 px-2.5 py-3">Place</th>
                <th className="w-32 border border-emerald-800 px-2.5 py-3 text-right">
                  Bhada (₹)
                </th>
                <th className="w-28 border border-emerald-800 px-2.5 py-3 text-right">
                  Tel (₹)
                </th>
                {showExtraCols && (
                  <th className="w-24 border border-emerald-800 px-2.5 py-3 text-right">
                    Tel (L)
                  </th>
                )}
                <th className="w-24 border border-emerald-800 px-2.5 py-3 text-right">KM</th>
                <th className="w-24 border border-emerald-800 px-2.5 py-3 text-right">Mileage</th>
                <th className="w-32 border border-emerald-800 px-2.5 py-3 text-right">
                  Bachat (₹)
                </th>
                <th className="w-28 border border-emerald-800 px-2.5 py-3 text-right">
                  Maal Price
                </th>
                {showExtraCols && (
                  <th className="min-w-[140px] border border-emerald-800 px-2.5 py-3">Notes</th>
                )}
                <th className="w-24 border border-emerald-800 px-2 py-3 text-center">Action</th>
              </tr>
            </thead>

            <tbody>
              {filteredTrips.map((trip, index) => {
                const prevTrip = index > 0 ? filteredTrips[index - 1] : null;
                const sameDateAsPrev = prevTrip && prevTrip.trip_date === trip.trip_date;
                const isConfirmingDel = confirmDeleteId === trip.id;

                return (
                  <tr
                    key={trip.id}
                    className={index % 2 === 0 ? 'bg-white' : 'bg-slate-50/80'}
                  >
                    <td className="border border-slate-300 bg-slate-100 px-2 py-2.5 text-center text-xs font-semibold text-slate-500 tabular-nums select-none">
                      {index + 1}
                    </td>

                    {renderEditableCell(
                      trip,
                      'trip_date',
                      sameDateAsPrev ? (
                        <span className="text-slate-400">
                          ↳ {formatDateShort(trip.trip_date)}
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-900">
                          {formatDateShort(trip.trip_date)}
                        </span>
                      ),
                      { type: 'date', tdClass: 'whitespace-nowrap' },
                    )}

                    {renderEditableCell(
                      trip,
                      'trip_count',
                      <span className="font-medium text-slate-800">{trip.trip_count}</span>,
                      { type: 'number', inputMode: 'numeric', align: 'center' },
                    )}

                    {renderEditableCell(
                      trip,
                      'place',
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{trip.place}</span>
                        {trip.hissab_id ? (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                            Settled
                          </span>
                        ) : null}
                      </div>,
                      { list: 'known-places-list' },
                    )}

                    {renderEditableCell(
                      trip,
                      'bhada',
                      trip.bhada_pending ? (
                        <span className="inline-block rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                          Add Bhada
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-900">
                          {formatINR(trip.bhada)}
                        </span>
                      ),
                      {
                        type: 'number',
                        inputMode: 'decimal',
                        align: 'right',
                        placeholder: '0',
                        tdClass: trip.bhada_pending ? 'bg-amber-50/70' : '',
                      },
                    )}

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

                    {showExtraCols &&
                      renderEditableCell(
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

                    <td className="border border-slate-300 bg-slate-50/80 px-2.5 py-2.5 text-right text-sm font-medium text-slate-700 tabular-nums">
                      {trip.mileage !== null ? (
                        formatNum(trip.mileage)
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td
                      className={`border border-slate-300 bg-slate-50/80 px-2.5 py-2.5 text-right text-sm font-bold tabular-nums ${
                        trip.bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {formatINR(trip.bachat)}
                    </td>

                    {renderEditableCell(
                      trip,
                      'maal_price',
                      <span className="text-slate-800">{formatINR(trip.maal_price)}</span>,
                      { type: 'number', inputMode: 'decimal', align: 'right', placeholder: '0' },
                    )}

                    {showExtraCols &&
                      renderEditableCell(
                        trip,
                        'notes',
                        trip.notes ? (
                          <span className="text-slate-600">{trip.notes}</span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        ),
                        { placeholder: 'Note...' },
                      )}

                    <td className="border border-slate-300 px-1.5 py-1.5 text-center">
                      {isConfirmingDel ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(trip.id)}
                            className="rounded bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => prefillSameDate(trip.trip_date)}
                            title={`Add another trip on ${formatDateShort(trip.trip_date)}`}
                            className="rounded p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                          >
                            <CopyPlus className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(trip.id)}
                            title="Delete trip"
                            className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {/* Clear Green New-Trip Row (Easy for Parents to See & Type) */}
              <tr className="bg-emerald-50/70">
                <td className="border border-slate-300 bg-emerald-100 px-2 py-2 text-center text-sm font-bold text-emerald-900">
                  +
                </td>
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.trip_date = el;
                    }}
                    aria-label="New row date"
                    type="date"
                    value={draft.trip_date}
                    onChange={(e) => setDraft({ ...draft, trip_date: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'trip_date')}
                    className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-base text-slate-900 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.trip_count = el;
                    }}
                    aria-label="New row trip count"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    value={draft.trip_count}
                    onChange={(e) => setDraft({ ...draft, trip_count: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'trip_count')}
                    className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-1.5 py-1 text-center text-base tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.place = el;
                    }}
                    aria-label="New row place"
                    type="text"
                    list="known-places-list"
                    placeholder="Type Place..."
                    value={draft.place}
                    onChange={(e) => setDraft({ ...draft, place: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'place')}
                    className="min-h-[38px] w-full rounded border border-emerald-400 bg-white px-2.5 py-1 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.bhada = el;
                    }}
                    aria-label="New row bhada"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="Add later"
                    value={draft.bhada}
                    onChange={(e) => setDraft({ ...draft, bhada: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'bhada')}
                    className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.tel_amount = el;
                    }}
                    aria-label="New row tel rupees"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={draft.tel_amount}
                    onChange={(e) => setDraft({ ...draft, tel_amount: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'tel_amount')}
                    className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                {showExtraCols && (
                  <td className="border border-slate-300 p-1">
                    <input
                      ref={(el) => {
                        newRowFieldRefs.current.tel_liters = el;
                      }}
                      aria-label="New row tel liters"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="any"
                      placeholder="Opt."
                      value={draft.tel_liters}
                      onChange={(e) => setDraft({ ...draft, tel_liters: e.target.value })}
                      onKeyDown={(e) => handleNewRowKeyDown(e, 'tel_liters')}
                      className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none sm:text-sm"
                    />
                  </td>
                )}
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.km = el;
                    }}
                    aria-label="New row km"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={draft.km}
                    onChange={(e) => setDraft({ ...draft, km: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'km')}
                    className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-right text-base tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                <td className="border border-slate-300 bg-slate-50/70 px-2.5 py-2 text-right text-sm text-slate-500 tabular-nums">
                  {draftPreview.mileage !== null ? formatNum(draftPreview.mileage) : '—'}
                </td>
                <td
                  className={`border border-slate-300 bg-slate-50/70 px-2.5 py-2 text-right text-sm font-semibold tabular-nums ${
                    draftPreview.bachat >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {draft.place || draft.bhada || draft.tel_amount
                    ? formatINR(draftPreview.bachat)
                    : '—'}
                </td>
                <td className="border border-slate-300 p-1">
                  <input
                    ref={(el) => {
                      newRowFieldRefs.current.maal_price = el;
                    }}
                    aria-label="New row maal price"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    placeholder="0"
                    value={draft.maal_price}
                    onChange={(e) => setDraft({ ...draft, maal_price: e.target.value })}
                    onKeyDown={(e) => handleNewRowKeyDown(e, 'maal_price')}
                    className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-right text-base tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none sm:text-sm"
                  />
                </td>
                {showExtraCols && (
                  <td className="border border-slate-300 p-1">
                    <input
                      ref={(el) => {
                        newRowFieldRefs.current.notes = el;
                      }}
                      aria-label="New row notes"
                      type="text"
                      placeholder="Note..."
                      value={draft.notes}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      onKeyDown={(e) => handleNewRowKeyDown(e, 'notes')}
                      className="min-h-[38px] w-full rounded border border-emerald-300 bg-white px-2 py-1 text-base text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none sm:text-sm"
                    />
                  </td>
                )}
                <td className="border border-slate-300 p-1 text-center">
                  <button
                    ref={(el) => {
                      newRowFieldRefs.current.__save__ = el;
                    }}
                    type="button"
                    disabled={saving}
                    onClick={handleAddRow}
                    onKeyDown={(e) => handleNewRowKeyDown(e, '__save__')}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-emerald-800 disabled:opacity-50 focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1 focus:outline-none"
                  >
                    <Plus className="h-4 w-4" />
                    Save
                  </button>
                </td>
              </tr>
            </tbody>

            {/* Clear TOTAL Row */}
            <tfoot>
              <tr className="bg-slate-200/90 text-sm font-bold text-slate-900 tabular-nums">
                <td className="border border-slate-300 px-2 py-2.5 text-center" />
                <td className="border border-slate-300 px-2.5 py-2.5">TOTAL</td>
                <td className="border border-slate-300 px-2 py-2.5 text-center">
                  {totals.total_trips || 0}
                </td>
                <td className="border border-slate-300 px-2.5 py-2.5 text-xs font-medium text-slate-600">
                  {trips.length} trip{trips.length === 1 ? '' : 's'}
                </td>
                <td className="border border-slate-300 px-2.5 py-2.5 text-right">
                  {formatINR(totals.total_bhada || 0)}
                </td>
                <td className="border border-slate-300 px-2.5 py-2.5 text-right">
                  {formatINR(totals.total_tel_amount || 0)}
                </td>
                {showExtraCols && (
                  <td className="border border-slate-300 px-2.5 py-2.5 text-right">
                    {formatNum(totals.total_tel_liters || 0)}
                  </td>
                )}
                <td className="border border-slate-300 px-2.5 py-2.5 text-right">
                  {formatNum(totals.total_km || 0)}
                </td>
                <td className="border border-slate-300 px-2.5 py-2.5 text-right">
                  {totals.average_mileage !== null && totals.average_mileage !== undefined
                    ? formatNum(totals.average_mileage)
                    : '—'}
                </td>
                <td
                  className={`border border-slate-300 px-2.5 py-2.5 text-right ${
                    (totals.trip_bachat || 0) >= 0 ? 'text-emerald-800' : 'text-rose-700'
                  }`}
                >
                  {formatINR(totals.trip_bachat || 0)}
                </td>
                <td className="border border-slate-300 px-2.5 py-2.5 text-right">
                  {formatINR(totals.total_maal_price || 0)}
                </td>
                {showExtraCols && <td className="border border-slate-300 px-2.5 py-2.5" />}
                <td className="border border-slate-300 px-2 py-2.5" />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
