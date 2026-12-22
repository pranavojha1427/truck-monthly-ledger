import {
  DEFAULT_DIESEL_RATE,
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  computeMonthlySummary,
  computeOpeningBaki,
  computeTripMetrics,
  round2,
  toMonthKey,
  toNumber,
} from '../../../server/calculations.js';

export const LEDGER_TABLES = [
  'trucks',
  'trips',
  'driver_monthly_configs',
  'driver_payments',
  'expenses',
  'hissabs',
  'driver_collections',
  'saved_reports',
];

export function maxIdOf(arr) {
  return (arr || []).reduce((m, item) => Math.max(m, Number(item.id) || 0), 0);
}

export function createEmptyLedgerData(options = {}) {
  const starterId = options.starterId || 1;
  return {
    version: 1,
    nextIds: {
      trucks: starterId + 1,
      trips: 1,
      driver_monthly_configs: 1,
      driver_payments: 1,
      expenses: 1,
      hissabs: 1,
      driver_collections: 1,
      saved_reports: 1,
    },
    trucks: [
      {
        id: starterId,
        name: 'My Truck',
        registration_no: '',
        default_driver_name: '',
        default_diesel_rate: DEFAULT_DIESEL_RATE,
        default_maal_price: 0,
        default_daily_khoraki: 0,
        opening_baki_amount: 0,
        opening_baki_month: '',
        created_at: new Date().toISOString(),
      },
    ],
    trips: [],
    driver_monthly_configs: [],
    driver_payments: [],
    expenses: [],
    hissabs: [],
    driver_collections: [],
    saved_reports: [],
  };
}

export function normalizeLedgerSnapshot(data) {
  if (!data || !Array.isArray(data.trucks) || data.trucks.length === 0) {
    throw new Error('Invalid backup JSON: at least one truck is required.');
  }
  const normalized = {
    version: 1,
    trucks: data.trucks.map((t) => ({ ...t, id: Number(t.id) })),
    trips: (data.trips || []).map((r) => ({ ...r, id: Number(r.id), truck_id: Number(r.truck_id) })),
    driver_monthly_configs: (data.driver_monthly_configs || []).map((c) => ({
      ...c,
      id: Number(c.id),
      truck_id: Number(c.truck_id),
    })),
    driver_payments: (data.driver_payments || []).map((p) => ({
      ...p,
      id: Number(p.id),
      truck_id: Number(p.truck_id),
    })),
    expenses: (data.expenses || []).map((e) => ({
      ...e,
      id: Number(e.id),
      truck_id: Number(e.truck_id),
    })),
    hissabs: (data.hissabs || []).map((h) => ({
      ...h,
      id: Number(h.id),
      truck_id: Number(h.truck_id),
    })),
    driver_collections: (data.driver_collections || []).map((c) => ({
      ...c,
      id: Number(c.id),
      truck_id: Number(c.truck_id),
    })),
    saved_reports: (data.saved_reports || []).map((s) => ({
      ...s,
      id: Number(s.id),
      truck_id: Number(s.truck_id),
    })),
  };
  normalized.nextIds = {
    trucks: maxIdOf(normalized.trucks) + 1,
    trips: maxIdOf(normalized.trips) + 1,
    driver_monthly_configs: maxIdOf(normalized.driver_monthly_configs) + 1,
    driver_payments: maxIdOf(normalized.driver_payments) + 1,
    expenses: maxIdOf(normalized.expenses) + 1,
    hissabs: maxIdOf(normalized.hissabs) + 1,
    driver_collections: maxIdOf(normalized.driver_collections) + 1,
    saved_reports: maxIdOf(normalized.saved_reports) + 1,
  };
  return normalized;
}

export function hasMeaningfulLedgerData(db) {
  if (!db) return false;
  return Boolean(
    (db.trips && db.trips.length > 0) ||
      (db.expenses && db.expenses.length > 0) ||
      (db.hissabs && db.hissabs.length > 0) ||
      (db.driver_collections && db.driver_collections.length > 0) ||
      (db.driver_payments && db.driver_payments.length > 0) ||
      (db.driver_monthly_configs && db.driver_monthly_configs.length > 0) ||
      (db.saved_reports && db.saved_reports.length > 0) ||
      (db.trucks && db.trucks.length > 1) ||
      (db.trucks &&
        db.trucks.length === 1 &&
        (db.trucks[0].name !== 'My Truck' ||
          Boolean(db.trucks[0].registration_no) ||
          Number(db.trucks[0].default_daily_khoraki) > 0 ||
          Number(db.trucks[0].opening_baki_amount) !== 0)),
  );
}

function getTruckOrThrow(db, truckId) {
  const truck = (db.trucks || []).find((t) => Number(t.id) === Number(truckId));
  if (!truck) throw new Error('Truck not found');
  return truck;
}

function listAvailableMonths(db, truckId) {
  const id = Number(truckId);
  const set = new Set();
  for (const t of db.trips) if (Number(t.truck_id) === id) set.add(t.month_key);
  for (const e of db.expenses) if (Number(e.truck_id) === id) set.add(e.month_key);
  for (const c of db.driver_monthly_configs) if (Number(c.truck_id) === id) set.add(c.month_key);
  for (const p of db.driver_payments) if (Number(p.truck_id) === id) set.add(p.month_key);
  for (const h of db.hissabs) if (Number(h.truck_id) === id) set.add(h.month_key);
  for (const dc of db.driver_collections) if (Number(dc.truck_id) === id) set.add(dc.month_key);
  for (const sr of db.saved_reports) if (Number(sr.truck_id) === id) set.add(sr.month_key);
  const truck = (db.trucks || []).find((t) => Number(t.id) === id);
  if (
    truck &&
    round2(toNumber(truck.opening_baki_amount, 0)) !== 0 &&
    /^\d{4}-\d{2}$/.test(String(truck.opening_baki_month || '').trim())
  ) {
    set.add(String(truck.opening_baki_month).trim());
  }
  return Array.from(set).sort((a, b) => (a < b ? 1 : -1));
}

function getMonthRawInputs(db, truckId, monthKey) {
  const id = Number(truckId);
  return {
    trips: db.trips
      .filter((t) => Number(t.truck_id) === id && t.month_key === monthKey)
      .sort((a, b) => (a.trip_date === b.trip_date ? a.id - b.id : a.trip_date < b.trip_date ? -1 : 1)),
    driverConfig:
      db.driver_monthly_configs.find((c) => Number(c.truck_id) === id && c.month_key === monthKey) || null,
    driverPayments: db.driver_payments
      .filter((p) => Number(p.truck_id) === id && p.month_key === monthKey)
      .sort((a, b) =>
        a.payment_date === b.payment_date ? a.id - b.id : a.payment_date < b.payment_date ? -1 : 1,
      ),
    expenses: db.expenses
      .filter((e) => Number(e.truck_id) === id && e.month_key === monthKey)
      .sort((a, b) =>
        a.expense_date === b.expense_date ? a.id - b.id : a.expense_date < b.expense_date ? -1 : 1,
      ),
    hissabs: db.hissabs
      .filter((h) => Number(h.truck_id) === id && h.month_key === monthKey)
      .sort((a, b) =>
        a.hissab_date === b.hissab_date ? a.id - b.id : a.hissab_date < b.hissab_date ? -1 : 1,
      ),
    driverCollections: db.driver_collections
      .filter((c) => Number(c.truck_id) === id && c.month_key === monthKey)
      .sort((a, b) =>
        a.collection_date === b.collection_date ? a.id - b.id : a.collection_date < b.collection_date ? -1 : 1,
      ),
  };
}

function computeOpeningBakiBeforeMonth(db, truck, targetMonthKey) {
  return computeOpeningBaki({
    truck,
    targetMonthKey,
    priorMonths: listAvailableMonths(db, truck.id),
    getMonthRaw: (m) => getMonthRawInputs(db, truck.id, m),
  });
}

function getMonthlyData(db, truckId, monthKey) {
  const truck = getTruckOrThrow(db, truckId);
  const openingBaki = computeOpeningBakiBeforeMonth(db, truck, monthKey);
  const raw = getMonthRawInputs(db, truckId, monthKey);
  return computeMonthlySummary({
    truck,
    monthKey,
    ...raw,
    openingBaki,
  });
}

function buildHissabPreviewData(db, truckId, monthKey, fromDate, toDate) {
  const truck = getTruckOrThrow(db, truckId);
  const dieselRate = toNumber(truck.default_diesel_rate, DEFAULT_DIESEL_RATE);
  const openingBaki = computeOpeningBakiBeforeMonth(db, truck, monthKey);
  const monthRaw = getMonthRawInputs(db, truckId, monthKey);

  const id = Number(truckId);
  const unsettledTrips = db.trips
    .filter(
      (t) =>
        Number(t.truck_id) === id &&
        !t.hissab_id &&
        t.trip_date >= fromDate &&
        t.trip_date <= toDate,
    )
    .sort((a, b) => (a.trip_date === b.trip_date ? a.id - b.id : a.trip_date < b.trip_date ? -1 : 1))
    .map((t) => ({ ...t, ...computeTripMetrics(t, dieselRate) }));

  const unsettledExpenses = db.expenses
    .filter(
      (e) =>
        Number(e.truck_id) === id &&
        !e.hissab_id &&
        (e.paid_by || 'driver') === 'driver' &&
        e.expense_date >= fromDate &&
        e.expense_date <= toDate,
    )
    .sort((a, b) => (a.expense_date === b.expense_date ? a.id - b.id : a.expense_date < b.expense_date ? -1 : 1));

  const unsettledCollections = db.driver_collections
    .filter(
      (c) =>
        Number(c.truck_id) === id &&
        !c.hissab_id &&
        c.collection_date >= fromDate &&
        c.collection_date <= toDate,
    )
    .sort((a, b) => (a.collection_date === b.collection_date ? a.id - b.id : a.collection_date < b.collection_date ? -1 : 1));

  const excludedCollectionIds = new Set(unsettledCollections.map((c) => Number(c.id)));

  let settledNetInMonth = 0;
  for (const t of monthRaw.trips) {
    if (t.hissab_id) {
      settledNetInMonth += computeTripMetrics(t, dieselRate).bachat;
    }
  }
  for (const exp of monthRaw.expenses) {
    if (exp.hissab_id && (exp.paid_by || 'driver') === 'driver') {
      settledNetInMonth -= toNumber(exp.amount, 0);
    }
  }
  let hissabWagesAlreadyDeducted = 0;
  let receivedOutsideThisHissab = 0;
  for (const h of monthRaw.hissabs) {
    hissabWagesAlreadyDeducted += toNumber(h.driver_wage_deducted, 0);
    receivedOutsideThisHissab += toNumber(h.paid_cash, 0) + toNumber(h.paid_upi, 0);
  }
  for (const c of monthRaw.driverCollections) {
    if (!excludedCollectionIds.has(Number(c.id))) {
      receivedOutsideThisHissab += toNumber(c.amount, 0);
    }
  }

  const previousUnpaidBaki = round2(
    openingBaki + settledNetInMonth - hissabWagesAlreadyDeducted - receivedOutsideThisHissab,
  );

  let bhadaTotal = 0;
  let telTotal = 0;
  let maalTotal = 0;
  let pendingBhadaCount = 0;
  for (const t of unsettledTrips) {
    bhadaTotal += t.bhada;
    telTotal += t.effective_tel_amount;
    maalTotal += t.maal_price;
    if (t.bhada_pending) pendingBhadaCount += 1;
  }

  let kharchaTotal = 0;
  for (const exp of unsettledExpenses) {
    kharchaTotal += toNumber(exp.amount, 0);
  }

  let collectionsTotal = 0;
  for (const col of unsettledCollections) {
    collectionsTotal += toNumber(col.amount, 0);
  }

  bhadaTotal = round2(bhadaTotal);
  telTotal = round2(telTotal);
  maalTotal = round2(maalTotal);
  kharchaTotal = round2(kharchaTotal);
  collectionsTotal = round2(collectionsTotal);

  const totalHua = round2(bhadaTotal - telTotal - maalTotal);
  const bachatBeforeKhoraki = round2(
    previousUnpaidBaki + totalHua - kharchaTotal - collectionsTotal,
  );

  return {
    truck,
    month_key: monthKey,
    from_date: fromDate,
    to_date: toDate,
    opening_baki_month: openingBaki,
    previous_unpaid_baki: previousUnpaidBaki,
    unsettled_trips: unsettledTrips,
    unsettled_expenses: unsettledExpenses,
    unsettled_collections: unsettledCollections,
    pending_bhada_count: pendingBhadaCount,
    bhada_total: bhadaTotal,
    tel_total: telTotal,
    maal_total: maalTotal,
    total_hua: totalHua,
    kharcha_total: kharchaTotal,
    collections_total: collectionsTotal,
    bachat_before_khoraki: bachatBeforeKhoraki,
    period_before_wage: round2(totalHua - kharchaTotal),
  };
}

function getRangeData(db, truckId, fromMonth, toMonth) {
  const truck = getTruckOrThrow(db, truckId);
  const start = fromMonth <= toMonth ? fromMonth : toMonth;
  const end = fromMonth <= toMonth ? toMonth : fromMonth;
  const monthRows = listAvailableMonths(db, truckId)
    .filter((m) => m >= start && m <= end)
    .sort();

  const monthlyBreakdown = monthRows.map((m) => ({
    month_key: m,
    ...getMonthlyData(db, truckId, m).totals,
  }));

  const grandTotals = {
    total_trips: 0,
    total_km: 0,
    total_bhada: 0,
    total_tel_amount: 0,
    total_tel_liters: 0,
    total_maal_price: 0,
    trip_bachat: 0,
    driver_wages: 0,
    driver_advances_paid: 0,
    total_kharcha: 0,
    net_profit: 0,
    received_cash: 0,
    received_upi: 0,
    received_total: 0,
  };

  for (const m of monthlyBreakdown) {
    grandTotals.total_trips += m.total_trips;
    grandTotals.total_km = round2(grandTotals.total_km + m.total_km);
    grandTotals.total_bhada = round2(grandTotals.total_bhada + m.total_bhada);
    grandTotals.total_tel_amount = round2(grandTotals.total_tel_amount + m.total_tel_amount);
    grandTotals.total_tel_liters = round2(grandTotals.total_tel_liters + m.total_tel_liters);
    grandTotals.total_maal_price = round2(grandTotals.total_maal_price + m.total_maal_price);
    grandTotals.trip_bachat = round2(grandTotals.trip_bachat + m.trip_bachat);
    grandTotals.driver_wages = round2(grandTotals.driver_wages + m.driver_wages);
    grandTotals.driver_advances_paid = round2(
      grandTotals.driver_advances_paid + m.driver_advances_paid,
    );
    grandTotals.total_kharcha = round2(grandTotals.total_kharcha + m.total_kharcha);
    grandTotals.net_profit = round2(grandTotals.net_profit + m.net_profit);
    grandTotals.received_cash = round2(grandTotals.received_cash + m.received_cash);
    grandTotals.received_upi = round2(grandTotals.received_upi + m.received_upi);
    grandTotals.received_total = round2(grandTotals.received_total + m.received_total);
  }

  grandTotals.average_mileage =
    grandTotals.total_km > 0 && grandTotals.total_tel_liters > 0
      ? round2(grandTotals.total_km / grandTotals.total_tel_liters)
      : null;

  return {
    truck,
    from_month: start,
    to_month: end,
    months_count: monthlyBreakdown.length,
    grand_totals: grandTotals,
    monthly_breakdown: monthlyBreakdown,
  };
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function base64ToUint8Array(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function createJsonLedgerStore({
  getDb,
  saveChanges,
  allocateId,
  storageMode = 'browser',
}) {
  function defaultAllocateId(db, table) {
    const current = db.nextIds?.[table] || maxIdOf(db[table] || []) + 1;
    db.nextIds = { ...(db.nextIds || {}), [table]: current + 1 };
    return current;
  }

  const nextRecordId = allocateId || defaultAllocateId;

  return {
    async getMeta() {
      return {
        categories: EXPENSE_CATEGORIES,
        payment_modes: PAYMENT_MODES,
        storage_mode: storageMode,
      };
    },

    async exportSnapshot() {
      return getDb();
    },

    async getTrucks() {
      const db = getDb();
      const sorted = [...(db.trucks || [])].sort((a, b) => Number(a.id) - Number(b.id));
      return { trucks: sorted };
    },

    async createTruck(payload) {
      const db = getDb();
      const name = String(payload?.name || '').trim();
      if (!name) throw new Error('Truck name is required.');
      const truck = {
        id: nextRecordId(db, 'trucks'),
        name,
        registration_no: String(payload?.registration_no || '').trim(),
        default_driver_name: String(payload?.default_driver_name || '').trim(),
        default_diesel_rate: Math.max(
          0,
          round2(toNumber(payload?.default_diesel_rate, DEFAULT_DIESEL_RATE)),
        ),
        default_maal_price: Math.max(0, round2(toNumber(payload?.default_maal_price, 0))),
        default_daily_khoraki: Math.max(0, round2(toNumber(payload?.default_daily_khoraki, 0))),
        opening_baki_amount: round2(toNumber(payload?.opening_baki_amount, 0)),
        opening_baki_month: /^\d{4}-\d{2}$/.test(String(payload?.opening_baki_month || '').trim())
          ? String(payload.opening_baki_month).trim()
          : '',
        created_at: new Date().toISOString(),
      };
      db.trucks.push(truck);
      await saveChanges(db, { upserts: [{ table: 'trucks', record: truck }] });
      return { truck };
    },

    async updateTruck(id, payload) {
      const db = getDb();
      const truck = getTruckOrThrow(db, id);
      const name = String(payload?.name ?? truck.name).trim();
      if (!name) throw new Error('Truck name cannot be empty.');
      truck.name = name;
      truck.registration_no = String(payload?.registration_no ?? truck.registration_no).trim();
      truck.default_driver_name = String(
        payload?.default_driver_name ?? truck.default_driver_name,
      ).trim();
      truck.default_diesel_rate = Math.max(
        0,
        round2(toNumber(payload?.default_diesel_rate, truck.default_diesel_rate)),
      );
      truck.default_maal_price = Math.max(
        0,
        round2(toNumber(payload?.default_maal_price, truck.default_maal_price)),
      );
      truck.default_daily_khoraki = Math.max(
        0,
        round2(toNumber(payload?.default_daily_khoraki, truck.default_daily_khoraki || 0)),
      );
      if (payload?.opening_baki_amount !== undefined) {
        truck.opening_baki_amount = round2(toNumber(payload.opening_baki_amount, 0));
      }
      if (payload?.opening_baki_month !== undefined) {
        const mStr = String(payload.opening_baki_month || '').trim();
        truck.opening_baki_month = /^\d{4}-\d{2}$/.test(mStr) ? mStr : '';
      }
      await saveChanges(db, { upserts: [{ table: 'trucks', record: truck }] });
      return { truck };
    },

    async deleteTruck(id) {
      const db = getDb();
      getTruckOrThrow(db, id);
      if (db.trucks.length <= 1) {
        throw new Error('At least one truck must remain configured.');
      }
      const tid = Number(id);
      const deletes = [];
      for (const table of [
        'trips',
        'driver_monthly_configs',
        'driver_payments',
        'expenses',
        'hissabs',
        'driver_collections',
        'saved_reports',
      ]) {
        const remaining = [];
        for (const item of db[table] || []) {
          if (Number(item.truck_id) === tid) {
            deletes.push({ table, id: item.id });
          } else {
            remaining.push(item);
          }
        }
        db[table] = remaining;
      }
      db.trucks = db.trucks.filter((t) => Number(t.id) !== tid);
      deletes.push({ table: 'trucks', id: tid });
      await saveChanges(db, { deletes });
      return { deleted: true };
    },

    async getSummary(truckId, monthKey) {
      const db = getDb();
      const tid = Number(truckId);
      const mKey = toMonthKey(monthKey);
      const summary = getMonthlyData(db, tid, mKey);
      const knownPlaces = Array.from(
        new Set(
          db.trips
            .filter((t) => Number(t.truck_id) === tid && String(t.place || '').trim() !== '')
            .map((t) => t.place),
        ),
      ).sort();
      return {
        ...summary,
        available_months: listAvailableMonths(db, tid),
        known_places: knownPlaces,
      };
    },

    async previewHissab(truckId, monthKey, fromDate, toDate) {
      const db = getDb();
      return buildHissabPreviewData(db, Number(truckId), toMonthKey(monthKey), fromDate, toDate);
    },

    async createHissab(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const hissabDate = String(payload?.hissab_date || '').trim();
      const fromDate = String(payload?.from_date || '').trim();
      const toDate = String(payload?.to_date || '').trim();
      const monthKey = toMonthKey(String(payload?.month_key || hissabDate));
      const driverWageDeducted = Math.max(0, round2(toNumber(payload?.driver_wage_deducted, 0)));
      const paidCash = Math.max(0, round2(toNumber(payload?.paid_cash, 0)));
      const paidUpi = Math.max(0, round2(toNumber(payload?.paid_upi, 0)));
      const notes = String(payload?.notes || '').trim();

      const preview = buildHissabPreviewData(db, truckId, monthKey, fromDate, toDate);
      if (
        preview.unsettled_trips.length === 0 &&
        preview.unsettled_expenses.length === 0 &&
        preview.unsettled_collections.length === 0 &&
        paidCash === 0 &&
        paidUpi === 0 &&
        driverWageDeducted === 0
      ) {
        throw new Error(
          'Nothing to settle in this date range (no unsettled trips, expenses, or payment).',
        );
      }

      const netProfitDue = round2(preview.period_before_wage - driverWageDeducted);
      const bachatSubtotal = preview.bachat_before_khoraki;
      const closingBaki = round2(bachatSubtotal - driverWageDeducted - paidCash - paidUpi);

      const khorakiDays = Math.max(0, round2(toNumber(payload?.khoraki_days, 0)));
      const khorakiRate = Math.max(0, round2(toNumber(payload?.khoraki_rate, 0)));

      const itemsSnapshot = {
        ...(khorakiDays > 0 && khorakiRate > 0
          ? {
              khoraki: {
                days: khorakiDays,
                rate: khorakiRate,
                amount: driverWageDeducted,
              },
            }
          : {}),
        expenses: preview.unsettled_expenses.map((e) => ({
          date: e.expense_date,
          label: e.description || e.category,
          amount: e.amount,
        })),
        collections: preview.unsettled_collections.map((c) => ({
          date: c.collection_date,
          mode: c.payment_mode,
          note: c.note || '',
          amount: c.amount,
        })),
      };

      const hissab = {
        id: nextRecordId(db, 'hissabs'),
        truck_id: truckId,
        month_key: monthKey,
        hissab_date: hissabDate,
        from_date: fromDate,
        to_date: toDate,
        opening_baki: preview.previous_unpaid_baki,
        bhada_total: preview.bhada_total,
        tel_total: preview.tel_total,
        maal_total: preview.maal_total,
        kharcha_total: preview.kharcha_total,
        pre_paid_total: preview.collections_total,
        bachat_subtotal: bachatSubtotal,
        driver_wage_deducted: driverWageDeducted,
        net_profit_due: netProfitDue,
        paid_cash: paidCash,
        paid_upi: paidUpi,
        closing_baki: closingBaki,
        items_json: JSON.stringify(itemsSnapshot),
        notes,
        created_at: new Date().toISOString(),
      };
      db.hissabs.push(hissab);

      const upserts = [{ table: 'hissabs', record: hissab }];

      for (const t of db.trips) {
        if (
          Number(t.truck_id) === truckId &&
          !t.hissab_id &&
          t.trip_date >= fromDate &&
          t.trip_date <= toDate
        ) {
          t.hissab_id = hissab.id;
          upserts.push({ table: 'trips', record: t });
        }
      }
      for (const e of db.expenses) {
        if (
          Number(e.truck_id) === truckId &&
          !e.hissab_id &&
          (e.paid_by || 'driver') === 'driver' &&
          e.expense_date >= fromDate &&
          e.expense_date <= toDate
        ) {
          e.hissab_id = hissab.id;
          upserts.push({ table: 'expenses', record: e });
        }
      }
      for (const c of db.driver_collections) {
        if (
          Number(c.truck_id) === truckId &&
          !c.hissab_id &&
          c.collection_date >= fromDate &&
          c.collection_date <= toDate
        ) {
          c.hissab_id = hissab.id;
          upserts.push({ table: 'driver_collections', record: c });
        }
      }

      await saveChanges(db, { upserts });
      return { hissab };
    },

    async deleteHissab(id) {
      const db = getDb();
      const hid = Number(id);
      if (!db.hissabs.some((h) => Number(h.id) === hid)) {
        throw new Error('Hissab record not found.');
      }
      db.hissabs = db.hissabs.filter((h) => Number(h.id) !== hid);
      const upserts = [];
      for (const t of db.trips) {
        if (Number(t.hissab_id) === hid) {
          t.hissab_id = null;
          upserts.push({ table: 'trips', record: t });
        }
      }
      for (const e of db.expenses) {
        if (Number(e.hissab_id) === hid) {
          e.hissab_id = null;
          upserts.push({ table: 'expenses', record: e });
        }
      }
      for (const c of db.driver_collections) {
        if (Number(c.hissab_id) === hid) {
          c.hissab_id = null;
          upserts.push({ table: 'driver_collections', record: c });
        }
      }
      await saveChanges(db, {
        upserts,
        deletes: [{ table: 'hissabs', id: hid }],
      });
      return { deleted: true };
    },

    async addDriverCollection(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const collectionDate = String(payload?.collection_date || '').trim();
      const amount = round2(toNumber(payload?.amount, 0));
      if (amount <= 0) throw new Error('Collection amount must be greater than 0.');
      const collection = {
        id: nextRecordId(db, 'driver_collections'),
        truck_id: truckId,
        month_key: toMonthKey(String(payload?.month_key || collectionDate)),
        collection_date: collectionDate,
        amount,
        payment_mode: String(payload?.payment_mode || 'UPI').trim(),
        hissab_id: null,
        note: String(payload?.note || '').trim(),
        created_at: new Date().toISOString(),
      };
      db.driver_collections.push(collection);
      await saveChanges(db, { upserts: [{ table: 'driver_collections', record: collection }] });
      return { collection };
    },

    async deleteDriverCollection(id) {
      const db = getDb();
      const cid = Number(id);
      db.driver_collections = db.driver_collections.filter((c) => Number(c.id) !== cid);
      await saveChanges(db, { deletes: [{ table: 'driver_collections', id: cid }] });
      return { deleted: true };
    },

    async getMonthlyReportsList(truckId) {
      const db = getDb();
      const tid = Number(truckId);
      getTruckOrThrow(db, tid);
      const months = listAvailableMonths(db, tid).map((monthKey) => {
        const s = getMonthlyData(db, tid, monthKey);
        const savedCount = db.saved_reports.filter(
          (r) => Number(r.truck_id) === tid && r.month_key === monthKey,
        ).length;
        return {
          month_key: monthKey,
          ...s.totals,
          driver_name: s.driver.driver_name,
          saved_snapshots_count: savedCount,
        };
      });
      return { months };
    },

    async getRangeReport(truckId, fromMonth, toMonth) {
      const db = getDb();
      return getRangeData(db, Number(truckId), toMonthKey(fromMonth), toMonthKey(toMonth));
    },

    async getSavedReports(truckId) {
      const db = getDb();
      const tid = Number(truckId);
      const reports = db.saved_reports
        .filter((r) => Number(r.truck_id) === tid)
        .sort((a, b) =>
          a.created_at === b.created_at ? b.id - a.id : a.created_at < b.created_at ? 1 : -1,
        )
        .map(({ snapshot_json, ...meta }) => meta);
      return { reports };
    },

    async getSavedReport(id) {
      const db = getDb();
      const row = db.saved_reports.find((r) => Number(r.id) === Number(id));
      if (!row) throw new Error('Saved report not found.');
      const { snapshot_json, ...meta } = row;
      return {
        report: {
          ...meta,
          snapshot: typeof snapshot_json === 'string' ? JSON.parse(snapshot_json) : snapshot_json,
        },
      };
    },

    async saveReportSnapshot(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const reportType = payload?.report_type === 'range' ? 'range' : 'monthly';
      const monthKey = toMonthKey(String(payload?.month_key || ''));
      const fromMonth =
        reportType === 'range' ? toMonthKey(String(payload?.from_month || monthKey)) : '';
      const toMonth =
        reportType === 'range' ? toMonthKey(String(payload?.to_month || monthKey)) : '';

      const snapshot =
        reportType === 'range'
          ? getRangeData(db, truckId, fromMonth, toMonth)
          : getMonthlyData(db, truckId, monthKey);

      const netProfit =
        reportType === 'range' ? snapshot.grand_totals.net_profit : snapshot.totals.net_profit;
      const totalBhada =
        reportType === 'range' ? snapshot.grand_totals.total_bhada : snapshot.totals.total_bhada;
      const totalTrips =
        reportType === 'range' ? snapshot.grand_totals.total_trips : snapshot.totals.total_trips;

      const report = {
        id: nextRecordId(db, 'saved_reports'),
        truck_id: truckId,
        month_key: reportType === 'range' ? snapshot.to_month : monthKey,
        title: String(payload?.title || '').trim() || `Report (${monthKey})`,
        report_type: reportType,
        from_month: fromMonth,
        to_month: toMonth,
        notes: String(payload?.notes || '').trim(),
        net_profit: netProfit,
        total_bhada: totalBhada,
        total_trips: totalTrips,
        snapshot_json: JSON.stringify(snapshot),
        created_at: new Date().toISOString(),
      };
      db.saved_reports.push(report);
      await saveChanges(db, { upserts: [{ table: 'saved_reports', record: report }] });
      const { snapshot_json, ...meta } = report;
      return { report: meta };
    },

    async deleteSavedReport(id) {
      const db = getDb();
      const rid = Number(id);
      db.saved_reports = db.saved_reports.filter((r) => Number(r.id) !== rid);
      await saveChanges(db, { deletes: [{ table: 'saved_reports', id: rid }] });
      return { deleted: true };
    },

    async createTrip(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const tripDate = String(payload?.trip_date || '').trim();
      const place = String(payload?.place || '').trim();
      if (!place) throw new Error('Place is required.');
      const bhada = Math.max(0, round2(toNumber(payload?.bhada, 0)));
      const bhadaPending =
        bhada > 0 ? 0 : payload?.bhada_pending === false || payload?.bhada_pending === 0 ? 0 : 1;

      const trip = {
        id: nextRecordId(db, 'trips'),
        truck_id: truckId,
        trip_date: tripDate,
        month_key: toMonthKey(tripDate),
        trip_count: Math.max(1, Math.round(toNumber(payload?.trip_count, 1))),
        place,
        bhada,
        bhada_pending: bhadaPending,
        tel_amount: Math.max(0, round2(toNumber(payload?.tel_amount, 0))),
        tel_liters: Math.max(0, round2(toNumber(payload?.tel_liters, 0))),
        km: Math.max(0, round2(toNumber(payload?.km, 0))),
        maal_price: Math.max(0, round2(toNumber(payload?.maal_price, 0))),
        hissab_id: null,
        notes: String(payload?.notes || '').trim(),
        created_at: new Date().toISOString(),
      };
      db.trips.push(trip);
      await saveChanges(db, { upserts: [{ table: 'trips', record: trip }] });
      return { trip };
    },

    async updateTrip(id, payload) {
      const db = getDb();
      const trip = db.trips.find((t) => Number(t.id) === Number(id));
      if (!trip) throw new Error('Trip not found.');
      const tripDate = String(payload?.trip_date ?? trip.trip_date).trim();
      const place = String(payload?.place ?? trip.place).trim();
      if (!place) throw new Error('Place cannot be empty.');
      const bhada = Math.max(0, round2(toNumber(payload?.bhada, trip.bhada)));
      const explicitPending =
        payload?.bhada_pending !== undefined ? payload.bhada_pending : trip.bhada_pending;
      trip.trip_date = tripDate;
      trip.month_key = toMonthKey(tripDate);
      trip.trip_count = Math.max(1, Math.round(toNumber(payload?.trip_count, trip.trip_count)));
      trip.place = place;
      trip.bhada = bhada;
      trip.bhada_pending = bhada > 0 ? 0 : explicitPending === false || explicitPending === 0 ? 0 : 1;
      trip.tel_amount = Math.max(0, round2(toNumber(payload?.tel_amount, trip.tel_amount)));
      trip.tel_liters = Math.max(0, round2(toNumber(payload?.tel_liters, trip.tel_liters)));
      trip.km = Math.max(0, round2(toNumber(payload?.km, trip.km)));
      trip.maal_price = Math.max(0, round2(toNumber(payload?.maal_price, trip.maal_price)));
      trip.notes = String(payload?.notes ?? trip.notes).trim();
      await saveChanges(db, { upserts: [{ table: 'trips', record: trip }] });
      return { trip };
    },

    async deleteTrip(id) {
      const db = getDb();
      const tid = Number(id);
      db.trips = db.trips.filter((t) => Number(t.id) !== tid);
      await saveChanges(db, { deletes: [{ table: 'trips', id: tid }] });
      return { deleted: true };
    },

    async importTrips(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      const truck = getTruckOrThrow(db, truckId);
      const monthKey = toMonthKey(String(payload?.month_key || ''));
      const filename = String(payload?.filename || 'import.xlsx');
      const bytes = base64ToUint8Array(String(payload?.content_base64 || ''));
      const { parseTripsImport } = await import('../../../server/excel.js');
      const rows = await parseTripsImport({
        buffer: bytes,
        filename,
        defaultMonthKey: monthKey,
        defaultMaalPrice: truck.default_maal_price,
      });
      if (rows.length === 0) throw new Error('No valid trip rows found in the file.');
      const upserts = [];
      for (const r of rows) {
        const trip = {
          id: nextRecordId(db, 'trips'),
          truck_id: truckId,
          ...r,
          hissab_id: null,
          created_at: new Date().toISOString(),
        };
        db.trips.push(trip);
        upserts.push({ table: 'trips', record: trip });
      }
      await saveChanges(db, { upserts });
      return { imported_count: rows.length };
    },

    async saveDriverConfig(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const monthKey = toMonthKey(String(payload?.month_key || ''));
      let cfg = db.driver_monthly_configs.find(
        (c) => Number(c.truck_id) === truckId && c.month_key === monthKey,
      );
      if (!cfg) {
        cfg = {
          id: nextRecordId(db, 'driver_monthly_configs'),
          truck_id: truckId,
          month_key: monthKey,
        };
        db.driver_monthly_configs.push(cfg);
      }
      cfg.driver_name = String(payload?.driver_name || '').trim();
      cfg.base_salary = Math.max(0, round2(toNumber(payload?.base_salary, 0)));
      cfg.daily_khoraki = Math.max(0, round2(toNumber(payload?.daily_khoraki, 0)));
      cfg.khoraki_days = Math.max(0, round2(toNumber(payload?.khoraki_days, 0)));
      cfg.per_trip_bata = Math.max(0, round2(toNumber(payload?.per_trip_bata, 0)));
      cfg.commission_pct = Math.max(0, Math.min(100, round2(toNumber(payload?.commission_pct, 0))));
      cfg.notes = String(payload?.notes || '').trim();
      cfg.updated_at = new Date().toISOString();
      await saveChanges(db, { upserts: [{ table: 'driver_monthly_configs', record: cfg }] });
      return { config: cfg };
    },

    async addDriverPayment(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const paymentDate = String(payload?.payment_date || '').trim();
      const amount = round2(toNumber(payload?.amount, 0));
      if (amount <= 0) throw new Error('Payment amount must be greater than 0.');
      const payment = {
        id: nextRecordId(db, 'driver_payments'),
        truck_id: truckId,
        month_key: toMonthKey(String(payload?.month_key || paymentDate)),
        payment_date: paymentDate,
        amount,
        payment_mode: String(payload?.payment_mode || 'Cash').trim(),
        note: String(payload?.note || '').trim(),
        created_at: new Date().toISOString(),
      };
      db.driver_payments.push(payment);
      await saveChanges(db, { upserts: [{ table: 'driver_payments', record: payment }] });
      return { payment };
    },

    async deleteDriverPayment(id) {
      const db = getDb();
      const pid = Number(id);
      db.driver_payments = db.driver_payments.filter((p) => Number(p.id) !== pid);
      await saveChanges(db, { deletes: [{ table: 'driver_payments', id: pid }] });
      return { deleted: true };
    },

    async addExpense(payload) {
      const db = getDb();
      const truckId = Number(payload?.truck_id);
      getTruckOrThrow(db, truckId);
      const expenseDate = String(payload?.expense_date || '').trim();
      const amount = round2(toNumber(payload?.amount, 0));
      if (amount <= 0) throw new Error('Expense amount must be greater than 0.');
      const expense = {
        id: nextRecordId(db, 'expenses'),
        truck_id: truckId,
        expense_date: expenseDate,
        month_key: toMonthKey(String(payload?.month_key || expenseDate)),
        category: String(payload?.category || 'Other Kharcha').trim(),
        description: String(payload?.description || '').trim(),
        amount,
        payment_mode: String(payload?.payment_mode || 'Cash').trim(),
        paid_by: payload?.paid_by === 'owner' ? 'owner' : 'driver',
        hissab_id: null,
        created_at: new Date().toISOString(),
      };
      db.expenses.push(expense);
      await saveChanges(db, { upserts: [{ table: 'expenses', record: expense }] });
      return { expense };
    },

    async updateExpense(id, payload) {
      const db = getDb();
      const exp = db.expenses.find((e) => Number(e.id) === Number(id));
      if (!exp) throw new Error('Expense not found.');
      const expenseDate = String(payload?.expense_date ?? exp.expense_date).trim();
      const amount = round2(toNumber(payload?.amount, exp.amount));
      if (amount <= 0) throw new Error('Expense amount must be greater than 0.');
      exp.expense_date = expenseDate;
      exp.month_key = toMonthKey(String(payload?.month_key || expenseDate));
      exp.category = String(payload?.category ?? exp.category).trim();
      exp.description = String(payload?.description ?? exp.description).trim();
      exp.amount = amount;
      exp.payment_mode = String(payload?.payment_mode ?? exp.payment_mode).trim();
      exp.paid_by =
        payload?.paid_by !== undefined
          ? payload.paid_by === 'owner'
            ? 'owner'
            : 'driver'
          : exp.paid_by || 'driver';
      await saveChanges(db, { upserts: [{ table: 'expenses', record: exp }] });
      return { expense: exp };
    },

    async deleteExpense(id) {
      const db = getDb();
      const eid = Number(id);
      db.expenses = db.expenses.filter((e) => Number(e.id) !== eid);
      await saveChanges(db, { deletes: [{ table: 'expenses', id: eid }] });
      return { deleted: true };
    },

    async downloadMonthlyXlsx(truckId, monthKey) {
      const db = getDb();
      const summary = getMonthlyData(db, Number(truckId), toMonthKey(monthKey));
      const { buildMonthlyWorkbook } = await import('../../../server/excel.js');
      const workbook = await buildMonthlyWorkbook(summary);
      const buf = await workbook.xlsx.writeBuffer();
      const safeName = (summary.truck?.name || 'truck').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(
        new Blob([buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `${safeName}_${summary.month_key}_report.xlsx`,
      );
    },

    async downloadMonthlyCsv(truckId, monthKey) {
      const db = getDb();
      const summary = getMonthlyData(db, Number(truckId), toMonthKey(monthKey));
      const { buildTripsCsv } = await import('../../../server/excel.js');
      const csv = buildTripsCsv(summary);
      const safeName = (summary.truck?.name || 'truck').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
        `${safeName}_${summary.month_key}_report.csv`,
      );
    },

    async downloadSavedReportXlsx(id) {
      const { report } = await this.getSavedReport(id);
      if (report.report_type !== 'monthly') {
        throw new Error('Excel export is available for monthly report snapshots.');
      }
      const { buildMonthlyWorkbook } = await import('../../../server/excel.js');
      const workbook = await buildMonthlyWorkbook(report.snapshot);
      const buf = await workbook.xlsx.writeBuffer();
      const safeName = (report.snapshot.truck?.name || 'truck').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(
        new Blob([buf], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        `${safeName}_${report.month_key}_saved_${report.id}.xlsx`,
      );
    },

    async downloadSavedReportCsv(id) {
      const { report } = await this.getSavedReport(id);
      if (report.report_type !== 'monthly') {
        throw new Error('CSV export is available for monthly report snapshots.');
      }
      const { buildTripsCsv } = await import('../../../server/excel.js');
      const csv = buildTripsCsv(report.snapshot);
      const safeName = (report.snapshot.truck?.name || 'truck').replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerBlobDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
        `${safeName}_${report.month_key}_saved_${report.id}.csv`,
      );
    },

    async downloadBackupJson() {
      const db = getDb();
      const payload = {
        ...db,
        exported_at: new Date().toISOString(),
      };
      triggerBlobDownload(
        new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
        `truck_ledger_backup_${new Date().toISOString().slice(0, 10)}.json`,
      );
    },

    async restoreBackupJson(data) {
      const restored = normalizeLedgerSnapshot(data);
      await saveChanges(restored, { replaceAll: restored });
      return { restored: true };
    },
  };
}
