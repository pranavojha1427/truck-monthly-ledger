import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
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
} from './calculations.js';
import {
  buildMonthlyWorkbook,
  buildTripsCsv,
  parseTripsImport,
} from './excel.js';

function getTruckOrThrow(db, truckId) {
  const truck = db.prepare('SELECT * FROM trucks WHERE id = ?').get(truckId);
  if (!truck) {
    const err = new Error('Truck not found');
    err.status = 404;
    throw err;
  }
  return truck;
}

function getMonthRawInputs(db, truckId, monthKey) {
  const trips = db
    .prepare(
      `SELECT * FROM trips
       WHERE truck_id = ? AND month_key = ?
       ORDER BY trip_date ASC, id ASC`,
    )
    .all(truckId, monthKey);

  const driverConfig = db
    .prepare(
      `SELECT * FROM driver_monthly_configs
       WHERE truck_id = ? AND month_key = ?`,
    )
    .get(truckId, monthKey);

  const driverPayments = db
    .prepare(
      `SELECT * FROM driver_payments
       WHERE truck_id = ? AND month_key = ?
       ORDER BY payment_date ASC, id ASC`,
    )
    .all(truckId, monthKey);

  const expenses = db
    .prepare(
      `SELECT * FROM expenses
       WHERE truck_id = ? AND month_key = ?
       ORDER BY expense_date ASC, id ASC`,
    )
    .all(truckId, monthKey);

  const hissabs = db
    .prepare(
      `SELECT * FROM hissabs
       WHERE truck_id = ? AND month_key = ?
       ORDER BY hissab_date ASC, id ASC`,
    )
    .all(truckId, monthKey);

  const driverCollections = db
    .prepare(
      `SELECT * FROM driver_collections
       WHERE truck_id = ? AND month_key = ?
       ORDER BY collection_date ASC, id ASC`,
    )
    .all(truckId, monthKey);

  return {
    trips,
    driverConfig,
    driverPayments,
    expenses,
    hissabs,
    driverCollections,
  };
}

function listAvailableMonths(db, truckId) {
  const rows = db
    .prepare(
      `SELECT month_key FROM trips WHERE truck_id = ?
       UNION
       SELECT month_key FROM expenses WHERE truck_id = ?
       UNION
       SELECT month_key FROM driver_monthly_configs WHERE truck_id = ?
       UNION
       SELECT month_key FROM driver_payments WHERE truck_id = ?
       UNION
       SELECT month_key FROM hissabs WHERE truck_id = ?
       UNION
       SELECT month_key FROM driver_collections WHERE truck_id = ?
       UNION
       SELECT month_key FROM saved_reports WHERE truck_id = ?
       ORDER BY month_key DESC`,
    )
    .all(truckId, truckId, truckId, truckId, truckId, truckId, truckId);

  const truck = db.prepare('SELECT opening_baki_amount, opening_baki_month FROM trucks WHERE id = ?').get(truckId);
  const months = new Set(rows.map((r) => r.month_key));
  if (
    truck &&
    round2(toNumber(truck.opening_baki_amount, 0)) !== 0 &&
    /^\d{4}-\d{2}$/.test(String(truck.opening_baki_month || '').trim())
  ) {
    months.add(String(truck.opening_baki_month).trim());
  }
  return Array.from(months).sort((a, b) => (a < b ? 1 : -1));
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

function listKnownPlaces(db, truckId) {
  const rows = db
    .prepare(
      `SELECT DISTINCT place FROM trips
       WHERE truck_id = ? AND TRIM(place) != ''
       ORDER BY place ASC`,
    )
    .all(truckId);
  return rows.map((r) => r.place);
}

function buildHissabPreview(db, truckId, monthKey, fromDate, toDate) {
  const truck = getTruckOrThrow(db, truckId);
  const dieselRate = toNumber(truck.default_diesel_rate, DEFAULT_DIESEL_RATE);
  const openingBaki = computeOpeningBakiBeforeMonth(db, truck, monthKey);
  const monthRaw = getMonthRawInputs(db, truckId, monthKey);

  // Unsettled trips, driver-paid expenses, and dated driver collections inside the requested date window
  const unsettledTrips = db
    .prepare(
      `SELECT * FROM trips
       WHERE truck_id = ? AND hissab_id IS NULL AND trip_date >= ? AND trip_date <= ?
       ORDER BY trip_date ASC, id ASC`,
    )
    .all(truckId, fromDate, toDate)
    .map((t) => ({ ...t, ...computeTripMetrics(t, dieselRate) }));

  const unsettledExpenses = db
    .prepare(
      `SELECT * FROM expenses
       WHERE truck_id = ? AND hissab_id IS NULL AND paid_by = 'driver'
         AND expense_date >= ? AND expense_date <= ?
       ORDER BY expense_date ASC, id ASC`,
    )
    .all(truckId, fromDate, toDate);

  const unsettledCollections = db
    .prepare(
      `SELECT * FROM driver_collections
       WHERE truck_id = ? AND hissab_id IS NULL
         AND collection_date >= ? AND collection_date <= ?
       ORDER BY collection_date ASC, id ASC`,
    )
    .all(truckId, fromDate, toDate);

  const excludedCollectionIds = new Set(unsettledCollections.map((c) => c.id));

  // Settled trips & driver-paid expenses already closed in earlier hissabs this month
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
    if (!excludedCollectionIds.has(c.id)) {
      receivedOutsideThisHissab += toNumber(c.amount, 0);
    }
  }

  const previousUnpaidBaki = round2(
    openingBaki +
      settledNetInMonth -
      hissabWagesAlreadyDeducted -
      receivedOutsideThisHissab,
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

function getRangeReportData(db, truckId, fromMonth, toMonth) {
  const truck = getTruckOrThrow(db, truckId);
  const start = fromMonth <= toMonth ? fromMonth : toMonth;
  const end = fromMonth <= toMonth ? toMonth : fromMonth;

  const monthRows = listAvailableMonths(db, truckId)
    .filter((m) => m >= start && m <= end)
    .sort();

  const monthlyBreakdown = monthRows.map((m) => {
    const s = getMonthlyData(db, truckId, m);
    return {
      month_key: m,
      ...s.totals,
    };
  });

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

async function sendWorkbookResponse(res, summary, suffix = 'report') {
  const workbook = await buildMonthlyWorkbook(summary);
  const safeName = (summary.truck?.name || 'truck').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const filename = `${safeName}_${summary.month_key}_${suffix}.xlsx`;

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  await workbook.xlsx.write(res);
  res.end();
}

function sendCsvResponse(res, summary, suffix = 'report') {
  const csv = buildTripsCsv(summary);
  const safeName = (summary.truck?.name || 'truck').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const filename = `${safeName}_${summary.month_key}_${suffix}.csv`;

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}

function resolvePendingFlag(bhada, explicitPending) {
  if (bhada > 0) return 0;
  if (explicitPending === false || explicitPending === 0) return 0;
  return 1;
}

/**
 * Create the Express app backed by a SQLite DatabaseSync instance.
 */
export function createApp(db, options = {}) {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      categories: EXPENSE_CATEGORIES,
      payment_modes: PAYMENT_MODES,
      storage_mode: 'sqlite',
    });
  });

  // Full JSON Backup & Restore
  app.get('/api/backup', (_req, res) => {
    const backup = {
      version: 1,
      exported_at: new Date().toISOString(),
      trucks: db.prepare('SELECT * FROM trucks ORDER BY id ASC').all(),
      trips: db.prepare('SELECT * FROM trips ORDER BY id ASC').all(),
      driver_monthly_configs: db
        .prepare('SELECT * FROM driver_monthly_configs ORDER BY id ASC')
        .all(),
      driver_payments: db.prepare('SELECT * FROM driver_payments ORDER BY id ASC').all(),
      expenses: db.prepare('SELECT * FROM expenses ORDER BY id ASC').all(),
      hissabs: db.prepare('SELECT * FROM hissabs ORDER BY id ASC').all(),
      driver_collections: db
        .prepare('SELECT * FROM driver_collections ORDER BY id ASC')
        .all(),
      saved_reports: db.prepare('SELECT * FROM saved_reports ORDER BY id ASC').all(),
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="truck_ledger_backup_${new Date().toISOString().slice(0, 10)}.json"`,
    );
    res.send(JSON.stringify(backup, null, 2));
  });

  app.post('/api/backup', (req, res) => {
    const payload = req.body;
    if (!payload || !Array.isArray(payload.trucks) || payload.trucks.length === 0) {
      return res.status(400).json({ error: 'Invalid backup JSON: trucks array is required.' });
    }

    const tables = [
      'saved_reports',
      'driver_collections',
      'hissabs',
      'expenses',
      'driver_payments',
      'driver_monthly_configs',
      'trips',
      'trucks',
    ];

    db.exec('BEGIN');
    try {
      for (const tbl of tables) {
        db.exec(`DELETE FROM ${tbl}`);
      }

      const insertTruck = db.prepare(
        `INSERT INTO trucks (id, name, registration_no, default_driver_name, default_diesel_rate, default_maal_price, default_daily_khoraki, opening_baki_amount, opening_baki_month, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const t of payload.trucks || []) {
        insertTruck.run(
          t.id,
          t.name,
          t.registration_no || '',
          t.default_driver_name || '',
          toNumber(t.default_diesel_rate, DEFAULT_DIESEL_RATE),
          toNumber(t.default_maal_price, 0),
          toNumber(t.default_daily_khoraki, 0),
          round2(toNumber(t.opening_baki_amount, 0)),
          String(t.opening_baki_month || '').trim(),
          t.created_at || new Date().toISOString(),
        );
      }

      const insertTrip = db.prepare(
        `INSERT INTO trips (id, truck_id, trip_date, month_key, trip_count, place, bhada, bhada_pending, tel_amount, tel_liters, km, maal_price, hissab_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const r of payload.trips || []) {
        insertTrip.run(
          r.id,
          r.truck_id,
          r.trip_date,
          r.month_key || toMonthKey(r.trip_date),
          toNumber(r.trip_count, 1),
          r.place,
          toNumber(r.bhada, 0),
          r.bhada_pending ? 1 : 0,
          toNumber(r.tel_amount, 0),
          toNumber(r.tel_liters, 0),
          toNumber(r.km, 0),
          toNumber(r.maal_price, 0),
          r.hissab_id ?? null,
          r.notes || '',
          r.created_at || new Date().toISOString(),
        );
      }

      const insertCfg = db.prepare(
        `INSERT INTO driver_monthly_configs (id, truck_id, month_key, driver_name, base_salary, daily_khoraki, khoraki_days, per_trip_bata, commission_pct, notes, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const c of payload.driver_monthly_configs || []) {
        insertCfg.run(
          c.id,
          c.truck_id,
          c.month_key,
          c.driver_name || '',
          toNumber(c.base_salary, 0),
          toNumber(c.daily_khoraki, 0),
          toNumber(c.khoraki_days, 0),
          toNumber(c.per_trip_bata, 0),
          toNumber(c.commission_pct, 0),
          c.notes || '',
          c.updated_at || new Date().toISOString(),
        );
      }

      const insertPay = db.prepare(
        `INSERT INTO driver_payments (id, truck_id, month_key, payment_date, amount, payment_mode, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const p of payload.driver_payments || []) {
        insertPay.run(
          p.id,
          p.truck_id,
          p.month_key,
          p.payment_date,
          toNumber(p.amount, 0),
          p.payment_mode || 'Cash',
          p.note || '',
          p.created_at || new Date().toISOString(),
        );
      }

      const insertExp = db.prepare(
        `INSERT INTO expenses (id, truck_id, expense_date, month_key, category, description, amount, payment_mode, paid_by, hissab_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const e of payload.expenses || []) {
        insertExp.run(
          e.id,
          e.truck_id,
          e.expense_date,
          e.month_key,
          e.category,
          e.description || '',
          toNumber(e.amount, 0),
          e.payment_mode || 'Cash',
          e.paid_by === 'owner' ? 'owner' : 'driver',
          e.hissab_id ?? null,
          e.created_at || new Date().toISOString(),
        );
      }

      const insertHissab = db.prepare(
        `INSERT INTO hissabs (id, truck_id, month_key, hissab_date, from_date, to_date, opening_baki, bhada_total, tel_total, maal_total, kharcha_total, pre_paid_total, bachat_subtotal, driver_wage_deducted, net_profit_due, paid_cash, paid_upi, closing_baki, items_json, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const h of payload.hissabs || []) {
        insertHissab.run(
          h.id,
          h.truck_id,
          h.month_key,
          h.hissab_date,
          h.from_date,
          h.to_date,
          toNumber(h.opening_baki, 0),
          toNumber(h.bhada_total, 0),
          toNumber(h.tel_total, 0),
          toNumber(h.maal_total, 0),
          toNumber(h.kharcha_total, 0),
          toNumber(h.pre_paid_total, 0),
          toNumber(h.bachat_subtotal, 0),
          toNumber(h.driver_wage_deducted, 0),
          toNumber(h.net_profit_due, 0),
          toNumber(h.paid_cash, 0),
          toNumber(h.paid_upi, 0),
          toNumber(h.closing_baki, 0),
          typeof h.items_json === 'string' ? h.items_json : JSON.stringify(h.items_json || []),
          h.notes || '',
          h.created_at || new Date().toISOString(),
        );
      }

      const insertCol = db.prepare(
        `INSERT INTO driver_collections (id, truck_id, month_key, collection_date, amount, payment_mode, hissab_id, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const col of payload.driver_collections || []) {
        insertCol.run(
          col.id,
          col.truck_id,
          col.month_key,
          col.collection_date,
          toNumber(col.amount, 0),
          col.payment_mode || 'UPI',
          col.hissab_id ?? null,
          col.note || '',
          col.created_at || new Date().toISOString(),
        );
      }

      const insertRep = db.prepare(
        `INSERT INTO saved_reports (id, truck_id, month_key, title, report_type, from_month, to_month, notes, net_profit, total_bhada, total_trips, snapshot_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const sr of payload.saved_reports || []) {
        insertRep.run(
          sr.id,
          sr.truck_id,
          sr.month_key,
          sr.title,
          sr.report_type || 'monthly',
          sr.from_month || '',
          sr.to_month || '',
          sr.notes || '',
          toNumber(sr.net_profit, 0),
          toNumber(sr.total_bhada, 0),
          toNumber(sr.total_trips, 0),
          typeof sr.snapshot_json === 'string'
            ? sr.snapshot_json
            : JSON.stringify(sr.snapshot_json || {}),
          sr.created_at || new Date().toISOString(),
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ restored: true });
  });

  // Trucks CRUD
  app.get('/api/trucks', (_req, res) => {
    const trucks = db.prepare('SELECT * FROM trucks ORDER BY id ASC').all();
    res.json({ trucks });
  });

  app.post('/api/trucks', (req, res) => {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Truck name is required.' });
    }
    const registrationNo = String(req.body?.registration_no || '').trim();
    const driverName = String(req.body?.default_driver_name || '').trim();
    const dieselRate = Math.max(
      0,
      round2(toNumber(req.body?.default_diesel_rate, DEFAULT_DIESEL_RATE)),
    );
    const defaultMaalPrice = Math.max(
      0,
      round2(toNumber(req.body?.default_maal_price, 0)),
    );
    const defaultDailyKhoraki = Math.max(
      0,
      round2(toNumber(req.body?.default_daily_khoraki, 0)),
    );
    const openingBakiAmount = round2(toNumber(req.body?.opening_baki_amount, 0));
    const rawOpeningMonth = String(req.body?.opening_baki_month || '').trim();
    const openingBakiMonth = /^\d{4}-\d{2}$/.test(rawOpeningMonth) ? rawOpeningMonth : '';

    const result = db
      .prepare(
        `INSERT INTO trucks (name, registration_no, default_driver_name, default_diesel_rate, default_maal_price, default_daily_khoraki, opening_baki_amount, opening_baki_month)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        name,
        registrationNo,
        driverName,
        dieselRate,
        defaultMaalPrice,
        defaultDailyKhoraki,
        openingBakiAmount,
        openingBakiMonth,
      );

    const truck = db
      .prepare('SELECT * FROM trucks WHERE id = ?')
      .get(result.lastInsertRowid);
    res.status(201).json({ truck });
  });

  app.put('/api/trucks/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = getTruckOrThrow(db, id);

    const name = String(req.body?.name ?? existing.name).trim();
    if (!name) {
      return res.status(400).json({ error: 'Truck name cannot be empty.' });
    }
    const registrationNo = String(
      req.body?.registration_no ?? existing.registration_no,
    ).trim();
    const driverName = String(
      req.body?.default_driver_name ?? existing.default_driver_name,
    ).trim();
    const dieselRate = Math.max(
      0,
      round2(toNumber(req.body?.default_diesel_rate, existing.default_diesel_rate)),
    );
    const defaultMaalPrice = Math.max(
      0,
      round2(toNumber(req.body?.default_maal_price, existing.default_maal_price)),
    );
    const defaultDailyKhoraki = Math.max(
      0,
      round2(toNumber(req.body?.default_daily_khoraki, existing.default_daily_khoraki || 0)),
    );
    const openingBakiAmount =
      req.body?.opening_baki_amount !== undefined
        ? round2(toNumber(req.body.opening_baki_amount, 0))
        : round2(toNumber(existing.opening_baki_amount, 0));
    const rawOpeningMonth =
      req.body?.opening_baki_month !== undefined
        ? String(req.body.opening_baki_month || '').trim()
        : String(existing.opening_baki_month || '').trim();
    const openingBakiMonth = /^\d{4}-\d{2}$/.test(rawOpeningMonth) ? rawOpeningMonth : '';

    db.prepare(
      `UPDATE trucks
       SET name = ?, registration_no = ?, default_driver_name = ?,
           default_diesel_rate = ?, default_maal_price = ?, default_daily_khoraki = ?,
           opening_baki_amount = ?, opening_baki_month = ?
       WHERE id = ?`,
    ).run(
      name,
      registrationNo,
      driverName,
      dieselRate,
      defaultMaalPrice,
      defaultDailyKhoraki,
      openingBakiAmount,
      openingBakiMonth,
      id,
    );

    const truck = db.prepare('SELECT * FROM trucks WHERE id = ?').get(id);
    res.json({ truck });
  });

  app.delete('/api/trucks/:id', (req, res) => {
    const id = Number(req.params.id);
    getTruckOrThrow(db, id);

    const total = db.prepare('SELECT COUNT(*) AS cnt FROM trucks').get().cnt;
    if (total <= 1) {
      return res
        .status(400)
        .json({ error: 'At least one truck must remain configured.' });
    }

    db.prepare('DELETE FROM trucks WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // Monthly Summary
  app.get('/api/summary', (req, res) => {
    const truckId = Number(req.query.truckId);
    const monthKey = toMonthKey(String(req.query.month || ''));
    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }

    const summary = getMonthlyData(db, truckId, monthKey);
    res.json({
      ...summary,
      available_months: listAvailableMonths(db, truckId),
      known_places: listKnownPlaces(db, truckId),
    });
  });

  // Hissab Preview & Settlement
  app.get('/api/hissabs/preview', (req, res) => {
    const truckId = Number(req.query.truckId);
    const monthKey = toMonthKey(String(req.query.month || ''));
    const fromDate = String(req.query.from || `${monthKey}-01`).trim();
    const toDate = String(req.query.to || `${monthKey}-31`).trim();

    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      return res.status(400).json({ error: 'Valid from and to dates (YYYY-MM-DD) are required.' });
    }

    const preview = buildHissabPreview(db, truckId, monthKey, fromDate, toDate);
    res.json(preview);
  });

  app.post('/api/hissabs', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);

    const hissabDate = String(req.body?.hissab_date || '').trim();
    const fromDate = String(req.body?.from_date || '').trim();
    const toDate = String(req.body?.to_date || '').trim();
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(hissabDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(fromDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(toDate)
    ) {
      return res.status(400).json({ error: 'Valid hissab_date, from_date, and to_date are required.' });
    }

    const monthKey = toMonthKey(String(req.body?.month_key || hissabDate));
    const driverWageDeducted = Math.max(
      0,
      round2(toNumber(req.body?.driver_wage_deducted, 0)),
    );
    const paidCash = Math.max(0, round2(toNumber(req.body?.paid_cash, 0)));
    const paidUpi = Math.max(0, round2(toNumber(req.body?.paid_upi, 0)));
    const notes = String(req.body?.notes || '').trim();

    const preview = buildHissabPreview(db, truckId, monthKey, fromDate, toDate);
    const netProfitDue = round2(preview.period_before_wage - driverWageDeducted);
    const bachatSubtotal = preview.bachat_before_khoraki;
    const closingBaki = round2(bachatSubtotal - driverWageDeducted - paidCash - paidUpi);

    if (
      preview.unsettled_trips.length === 0 &&
      preview.unsettled_expenses.length === 0 &&
      preview.unsettled_collections.length === 0 &&
      paidCash === 0 &&
      paidUpi === 0 &&
      driverWageDeducted === 0
    ) {
      return res.status(400).json({
        error: 'Nothing to settle in this date range (no unsettled trips, expenses, or payment).',
      });
    }

    const khorakiDays = Math.max(0, round2(toNumber(req.body?.khoraki_days, 0)));
    const khorakiRate = Math.max(0, round2(toNumber(req.body?.khoraki_rate, 0)));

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

    let createdHissab;
    db.exec('BEGIN');
    try {
      const insertRes = db
        .prepare(
          `INSERT INTO hissabs (
             truck_id, month_key, hissab_date, from_date, to_date,
             opening_baki, bhada_total, tel_total, maal_total, kharcha_total,
             pre_paid_total, bachat_subtotal, driver_wage_deducted, net_profit_due,
             paid_cash, paid_upi, closing_baki, items_json, notes
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          truckId,
          monthKey,
          hissabDate,
          fromDate,
          toDate,
          preview.previous_unpaid_baki,
          preview.bhada_total,
          preview.tel_total,
          preview.maal_total,
          preview.kharcha_total,
          preview.collections_total,
          bachatSubtotal,
          driverWageDeducted,
          netProfitDue,
          paidCash,
          paidUpi,
          closingBaki,
          JSON.stringify(itemsSnapshot),
          notes,
        );

      const hissabId = insertRes.lastInsertRowid;

      db.prepare(
        `UPDATE trips
         SET hissab_id = ?
         WHERE truck_id = ? AND hissab_id IS NULL AND trip_date >= ? AND trip_date <= ?`,
      ).run(hissabId, truckId, fromDate, toDate);

      db.prepare(
        `UPDATE expenses
         SET hissab_id = ?
         WHERE truck_id = ? AND hissab_id IS NULL AND paid_by = 'driver'
           AND expense_date >= ? AND expense_date <= ?`,
      ).run(hissabId, truckId, fromDate, toDate);

      db.prepare(
        `UPDATE driver_collections
         SET hissab_id = ?
         WHERE truck_id = ? AND hissab_id IS NULL
           AND collection_date >= ? AND collection_date <= ?`,
      ).run(hissabId, truckId, fromDate, toDate);

      createdHissab = db.prepare('SELECT * FROM hissabs WHERE id = ?').get(hissabId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json({ hissab: createdHissab });
  });

  app.delete('/api/hissabs/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM hissabs WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Hissab record not found.' });
    }

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE trips SET hissab_id = NULL WHERE hissab_id = ?').run(id);
      db.prepare('UPDATE expenses SET hissab_id = NULL WHERE hissab_id = ?').run(id);
      db.prepare('UPDATE driver_collections SET hissab_id = NULL WHERE hissab_id = ?').run(id);
      db.prepare('DELETE FROM hissabs WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json({ deleted: true });
  });

  // Direct Cash / UPI Collection from Driver (e.g., settling leftover Baki from previous month)
  app.post('/api/driver-collections', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);

    const collectionDate = String(req.body?.collection_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(collectionDate)) {
      return res.status(400).json({ error: 'Valid collection_date (YYYY-MM-DD) is required.' });
    }
    const amount = round2(toNumber(req.body?.amount, 0));
    if (amount <= 0) {
      return res.status(400).json({ error: 'Collection amount must be greater than 0.' });
    }
    const monthKey = toMonthKey(String(req.body?.month_key || collectionDate));
    const paymentMode = String(req.body?.payment_mode || 'UPI').trim();
    const note = String(req.body?.note || '').trim();

    const result = db
      .prepare(
        `INSERT INTO driver_collections (truck_id, month_key, collection_date, amount, payment_mode, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(truckId, monthKey, collectionDate, amount, paymentMode, note);

    const collection = db
      .prepare('SELECT * FROM driver_collections WHERE id = ?')
      .get(result.lastInsertRowid);
    res.status(201).json({ collection });
  });

  app.delete('/api/driver-collections/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM driver_collections WHERE id = ?')
      .get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Driver collection record not found.' });
    }
    db.prepare('DELETE FROM driver_collections WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // All Monthly Ledgers List (Auto-saved history across months)
  app.get('/api/reports/months', (req, res) => {
    const truckId = Number(req.query.truckId);
    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }
    getTruckOrThrow(db, truckId);

    const months = listAvailableMonths(db, truckId);
    const snapshotCountStmt = db.prepare(
      'SELECT COUNT(*) AS cnt FROM saved_reports WHERE truck_id = ? AND month_key = ?',
    );

    const items = months.map((monthKey) => {
      const s = getMonthlyData(db, truckId, monthKey);
      const savedSnapshotsCount = snapshotCountStmt.get(truckId, monthKey)?.cnt || 0;
      return {
        month_key: monthKey,
        ...s.totals,
        driver_name: s.driver.driver_name,
        saved_snapshots_count: savedSnapshotsCount,
      };
    });

    res.json({ months: items });
  });

  // Multi-month / Range Report
  app.get('/api/reports/range', (req, res) => {
    const truckId = Number(req.query.truckId);
    const fromMonth = toMonthKey(String(req.query.from || ''));
    const toMonth = toMonthKey(String(req.query.to || ''));
    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }

    const rangeReport = getRangeReportData(db, truckId, fromMonth, toMonth);
    res.json(rangeReport);
  });

  // Saved Report Snapshots
  app.get('/api/saved-reports', (req, res) => {
    const truckId = Number(req.query.truckId);
    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }
    getTruckOrThrow(db, truckId);

    const reports = db
      .prepare(
        `SELECT id, truck_id, month_key, title, report_type, from_month, to_month,
                notes, net_profit, total_bhada, total_trips, created_at
         FROM saved_reports
         WHERE truck_id = ?
         ORDER BY created_at DESC, id DESC`,
      )
      .all(truckId);

    res.json({ reports });
  });

  app.get('/api/saved-reports/:id', (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM saved_reports WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Saved report not found.' });
    }

    const { snapshot_json, ...meta } = row;
    res.json({
      report: {
        ...meta,
        snapshot: JSON.parse(snapshot_json),
      },
    });
  });

  app.post('/api/saved-reports', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);
    const reportType = req.body?.report_type === 'range' ? 'range' : 'monthly';
    const monthKey = toMonthKey(String(req.body?.month_key || ''));
    const fromMonth = reportType === 'range' ? toMonthKey(String(req.body?.from_month || monthKey)) : '';
    const toMonth = reportType === 'range' ? toMonthKey(String(req.body?.to_month || monthKey)) : '';
    const notes = String(req.body?.notes || '').trim();

    let snapshot;
    let netProfit = 0;
    let totalBhada = 0;
    let totalTrips = 0;
    let defaultTitle;

    if (reportType === 'range') {
      snapshot = getRangeReportData(db, truckId, fromMonth, toMonth);
      netProfit = snapshot.grand_totals.net_profit;
      totalBhada = snapshot.grand_totals.total_bhada;
      totalTrips = snapshot.grand_totals.total_trips;
      defaultTitle = `Range Report (${snapshot.from_month} to ${snapshot.to_month})`;
    } else {
      snapshot = getMonthlyData(db, truckId, monthKey);
      netProfit = snapshot.totals.net_profit;
      totalBhada = snapshot.totals.total_bhada;
      totalTrips = snapshot.totals.total_trips;
      defaultTitle = `Monthly Report (${monthKey})`;
    }

    const title = String(req.body?.title || '').trim() || defaultTitle;
    const result = db
      .prepare(
        `INSERT INTO saved_reports (
           truck_id, month_key, title, report_type, from_month, to_month,
           notes, net_profit, total_bhada, total_trips, snapshot_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        truckId,
        reportType === 'range' ? snapshot.to_month : monthKey,
        title,
        reportType,
        fromMonth,
        toMonth,
        notes,
        netProfit,
        totalBhada,
        totalTrips,
        JSON.stringify(snapshot),
      );

    const saved = db
      .prepare(
        `SELECT id, truck_id, month_key, title, report_type, from_month, to_month,
                notes, net_profit, total_bhada, total_trips, created_at
         FROM saved_reports WHERE id = ?`,
      )
      .get(result.lastInsertRowid);

    res.status(201).json({ report: saved });
  });

  app.delete('/api/saved-reports/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM saved_reports WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Saved report not found.' });
    }
    db.prepare('DELETE FROM saved_reports WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  app.get('/api/saved-reports/:id/export/xlsx', async (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM saved_reports WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Saved report not found.' });
    }
    if (row.report_type !== 'monthly') {
      return res
        .status(400)
        .json({ error: 'Excel export is available for monthly report snapshots.' });
    }
    const snapshot = JSON.parse(row.snapshot_json);
    await sendWorkbookResponse(res, snapshot, `saved_${row.id}`);
  });

  app.get('/api/saved-reports/:id/export/csv', (req, res) => {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM saved_reports WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Saved report not found.' });
    }
    if (row.report_type !== 'monthly') {
      return res
        .status(400)
        .json({ error: 'CSV export is available for monthly report snapshots.' });
    }
    const snapshot = JSON.parse(row.snapshot_json);
    sendCsvResponse(res, snapshot, `saved_${row.id}`);
  });

  // Trips CRUD
  app.post('/api/trips', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);

    const tripDate = String(req.body?.trip_date || '').trim();
    const place = String(req.body?.place || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tripDate)) {
      return res.status(400).json({ error: 'Valid trip_date (YYYY-MM-DD) is required.' });
    }
    if (!place) {
      return res.status(400).json({ error: 'Place is required.' });
    }

    const monthKey = toMonthKey(tripDate);
    const tripCount = Math.max(1, Math.round(toNumber(req.body?.trip_count, 1)));
    const bhada = Math.max(0, round2(toNumber(req.body?.bhada, 0)));
    const bhadaPending = resolvePendingFlag(bhada, req.body?.bhada_pending);
    const telAmount = Math.max(0, round2(toNumber(req.body?.tel_amount, 0)));
    const telLiters = Math.max(0, round2(toNumber(req.body?.tel_liters, 0)));
    const km = Math.max(0, round2(toNumber(req.body?.km, 0)));
    const maalPrice = Math.max(0, round2(toNumber(req.body?.maal_price, 0)));
    const notes = String(req.body?.notes || '').trim();

    const result = db
      .prepare(
        `INSERT INTO trips (
           truck_id, trip_date, month_key, trip_count, place,
           bhada, bhada_pending, tel_amount, tel_liters, km, maal_price, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        truckId,
        tripDate,
        monthKey,
        tripCount,
        place,
        bhada,
        bhadaPending,
        telAmount,
        telLiters,
        km,
        maalPrice,
        notes,
      );

    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ trip });
  });

  app.put('/api/trips/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Trip not found.' });
    }

    const tripDate = String(req.body?.trip_date ?? existing.trip_date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tripDate)) {
      return res.status(400).json({ error: 'Valid trip_date (YYYY-MM-DD) is required.' });
    }
    const place = String(req.body?.place ?? existing.place).trim();
    if (!place) {
      return res.status(400).json({ error: 'Place cannot be empty.' });
    }

    const monthKey = toMonthKey(tripDate);
    const tripCount = Math.max(
      1,
      Math.round(toNumber(req.body?.trip_count, existing.trip_count)),
    );
    const bhada = Math.max(0, round2(toNumber(req.body?.bhada, existing.bhada)));
    const bhadaPending = resolvePendingFlag(
      bhada,
      req.body?.bhada_pending !== undefined ? req.body.bhada_pending : existing.bhada_pending,
    );
    const telAmount = Math.max(
      0,
      round2(toNumber(req.body?.tel_amount, existing.tel_amount)),
    );
    const telLiters = Math.max(
      0,
      round2(toNumber(req.body?.tel_liters, existing.tel_liters)),
    );
    const km = Math.max(0, round2(toNumber(req.body?.km, existing.km)));
    const maalPrice = Math.max(
      0,
      round2(toNumber(req.body?.maal_price, existing.maal_price)),
    );
    const notes = String(req.body?.notes ?? existing.notes).trim();

    db.prepare(
      `UPDATE trips
       SET trip_date = ?, month_key = ?, trip_count = ?, place = ?,
           bhada = ?, bhada_pending = ?, tel_amount = ?, tel_liters = ?, km = ?, maal_price = ?, notes = ?
       WHERE id = ?`,
    ).run(
      tripDate,
      monthKey,
      tripCount,
      place,
      bhada,
      bhadaPending,
      telAmount,
      telLiters,
      km,
      maalPrice,
      notes,
      id,
    );

    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(id);
    res.json({ trip });
  });

  app.delete('/api/trips/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM trips WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Trip not found.' });
    }
    db.prepare('DELETE FROM trips WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // Import CSV / XLSX trips
  app.post('/api/trips/import', async (req, res) => {
    const truckId = Number(req.body?.truck_id);
    const truck = getTruckOrThrow(db, truckId);
    const monthKey = toMonthKey(String(req.body?.month_key || ''));
    const filename = String(req.body?.filename || 'import.xlsx');
    const contentBase64 = String(req.body?.content_base64 || '');

    if (!contentBase64) {
      return res.status(400).json({ error: 'File content is required.' });
    }

    const buffer = Buffer.from(contentBase64, 'base64');
    const rows = await parseTripsImport({
      buffer,
      filename,
      defaultMonthKey: monthKey,
      defaultMaalPrice: truck.default_maal_price,
    });

    if (rows.length === 0) {
      return res.status(400).json({ error: 'No valid trip rows found in the file.' });
    }

    const insertStmt = db.prepare(
      `INSERT INTO trips (
         truck_id, trip_date, month_key, trip_count, place,
         bhada, bhada_pending, tel_amount, tel_liters, km, maal_price, notes
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    db.exec('BEGIN');
    try {
      for (const r of rows) {
        insertStmt.run(
          truckId,
          r.trip_date,
          r.month_key,
          r.trip_count,
          r.place,
          r.bhada,
          r.bhada_pending ?? (r.bhada <= 0 ? 1 : 0),
          r.tel_amount,
          r.tel_liters,
          r.km,
          r.maal_price,
          r.notes,
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json({ imported_count: rows.length });
  });

  // Driver Monthly Config & Payments
  app.put('/api/driver-config', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);
    const monthKey = toMonthKey(String(req.body?.month_key || ''));

    const driverName = String(req.body?.driver_name || '').trim();
    const baseSalary = Math.max(0, round2(toNumber(req.body?.base_salary, 0)));
    const dailyKhoraki = Math.max(0, round2(toNumber(req.body?.daily_khoraki, 0)));
    const khorakiDays = Math.max(0, round2(toNumber(req.body?.khoraki_days, 0)));
    const perTripBata = Math.max(0, round2(toNumber(req.body?.per_trip_bata, 0)));
    const commissionPct = Math.max(
      0,
      Math.min(100, round2(toNumber(req.body?.commission_pct, 0))),
    );
    const notes = String(req.body?.notes || '').trim();

    db.prepare(
      `INSERT INTO driver_monthly_configs (
         truck_id, month_key, driver_name, base_salary, daily_khoraki, khoraki_days,
         per_trip_bata, commission_pct, notes, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(truck_id, month_key) DO UPDATE SET
         driver_name = excluded.driver_name,
         base_salary = excluded.base_salary,
         daily_khoraki = excluded.daily_khoraki,
         khoraki_days = excluded.khoraki_days,
         per_trip_bata = excluded.per_trip_bata,
         commission_pct = excluded.commission_pct,
         notes = excluded.notes,
         updated_at = datetime('now')`,
    ).run(
      truckId,
      monthKey,
      driverName,
      baseSalary,
      dailyKhoraki,
      khorakiDays,
      perTripBata,
      commissionPct,
      notes,
    );

    const config = db
      .prepare(
        'SELECT * FROM driver_monthly_configs WHERE truck_id = ? AND month_key = ?',
      )
      .get(truckId, monthKey);
    res.json({ config });
  });

  app.post('/api/driver-payments', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);

    const paymentDate = String(req.body?.payment_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      return res
        .status(400)
        .json({ error: 'Valid payment_date (YYYY-MM-DD) is required.' });
    }
    const amount = round2(toNumber(req.body?.amount, 0));
    if (amount <= 0) {
      return res.status(400).json({ error: 'Payment amount must be greater than 0.' });
    }

    const monthKey = toMonthKey(String(req.body?.month_key || paymentDate));
    const paymentMode = String(req.body?.payment_mode || 'Cash').trim();
    const note = String(req.body?.note || '').trim();

    const result = db
      .prepare(
        `INSERT INTO driver_payments (truck_id, month_key, payment_date, amount, payment_mode, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(truckId, monthKey, paymentDate, amount, paymentMode, note);

    const payment = db
      .prepare('SELECT * FROM driver_payments WHERE id = ?')
      .get(result.lastInsertRowid);
    res.status(201).json({ payment });
  });

  app.delete('/api/driver-payments/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM driver_payments WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Driver payment not found.' });
    }
    db.prepare('DELETE FROM driver_payments WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // Monthly Kharcha (Expenses)
  app.post('/api/expenses', (req, res) => {
    const truckId = Number(req.body?.truck_id);
    getTruckOrThrow(db, truckId);

    const expenseDate = String(req.body?.expense_date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      return res
        .status(400)
        .json({ error: 'Valid expense_date (YYYY-MM-DD) is required.' });
    }
    const category = String(req.body?.category || 'Other Kharcha').trim();
    const amount = round2(toNumber(req.body?.amount, 0));
    if (amount <= 0) {
      return res.status(400).json({ error: 'Expense amount must be greater than 0.' });
    }

    const monthKey = toMonthKey(String(req.body?.month_key || expenseDate));
    const description = String(req.body?.description || '').trim();
    const paymentMode = String(req.body?.payment_mode || 'Cash').trim();
    const paidBy = req.body?.paid_by === 'owner' ? 'owner' : 'driver';

    const result = db
      .prepare(
        `INSERT INTO expenses (truck_id, expense_date, month_key, category, description, amount, payment_mode, paid_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(truckId, expenseDate, monthKey, category, description, amount, paymentMode, paidBy);

    const expense = db
      .prepare('SELECT * FROM expenses WHERE id = ?')
      .get(result.lastInsertRowid);
    res.status(201).json({ expense });
  });

  app.put('/api/expenses/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found.' });
    }

    const expenseDate = String(req.body?.expense_date ?? existing.expense_date).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) {
      return res
        .status(400)
        .json({ error: 'Valid expense_date (YYYY-MM-DD) is required.' });
    }
    const amount = round2(toNumber(req.body?.amount, existing.amount));
    if (amount <= 0) {
      return res.status(400).json({ error: 'Expense amount must be greater than 0.' });
    }
    const monthKey = toMonthKey(String(req.body?.month_key || expenseDate));
    const category = String(req.body?.category ?? existing.category).trim();
    const description = String(req.body?.description ?? existing.description).trim();
    const paymentMode = String(req.body?.payment_mode ?? existing.payment_mode).trim();
    const paidBy =
      req.body?.paid_by !== undefined
        ? req.body.paid_by === 'owner'
          ? 'owner'
          : 'driver'
        : existing.paid_by || 'driver';

    db.prepare(
      `UPDATE expenses
       SET expense_date = ?, month_key = ?, category = ?, description = ?, amount = ?, payment_mode = ?, paid_by = ?
       WHERE id = ?`,
    ).run(expenseDate, monthKey, category, description, amount, paymentMode, paidBy, id);

    const expense = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    res.json({ expense });
  });

  app.delete('/api/expenses/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id FROM expenses WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found.' });
    }
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    res.json({ deleted: true });
  });

  // Export Excel & CSV
  app.get('/api/export/xlsx', async (req, res) => {
    const truckId = Number(req.query.truckId);
    const monthKey = toMonthKey(String(req.query.month || ''));
    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }

    const summary = getMonthlyData(db, truckId, monthKey);
    await sendWorkbookResponse(res, summary, 'report');
  });

  app.get('/api/export/csv', (req, res) => {
    const truckId = Number(req.query.truckId);
    const monthKey = toMonthKey(String(req.query.month || ''));
    if (!truckId) {
      return res.status(400).json({ error: 'truckId query parameter is required.' });
    }

    const summary = getMonthlyData(db, truckId, monthKey);
    sendCsvResponse(res, summary, 'report');
  });

  // Serve built client static files in production
  if (options.distDir && fs.existsSync(options.distDir)) {
    app.use(express.static(options.distDir));
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(options.distDir, 'index.html'));
    });
  }

  // Global error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Internal server error' });
  });

  return app;
}
