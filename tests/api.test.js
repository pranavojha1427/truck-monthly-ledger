import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { initDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';

async function startTestServer() {
  const db = initDatabase(':memory:');
  const app = createApp(db);
  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => {
          db.close();
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

async function apiJson(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('Full truck monthly workflow: trips, driver wages, kharcha, range report, and Excel/CSV export/import', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  // 1. Starter truck exists and cannot delete the last truck
  const trucksRes = await apiJson(srv.baseUrl, '/api/trucks');
  assert.equal(trucksRes.status, 200);
  assert.equal(trucksRes.data.trucks.length, 1);
  const truck1 = trucksRes.data.trucks[0];

  const deleteLastRes = await apiJson(srv.baseUrl, `/api/trucks/${truck1.id}`, {
    method: 'DELETE',
  });
  assert.equal(deleteLastRes.status, 400);

  // Create and update second truck
  const createTruckRes = await apiJson(srv.baseUrl, '/api/trucks', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Truck WB-41',
      registration_no: 'WB-41-K-4321',
      default_driver_name: 'Ramesh',
      default_diesel_rate: 95,
      default_maal_price: 1000,
    }),
  });
  assert.equal(createTruckRes.status, 201);
  const truck2 = createTruckRes.data.truck;

  // 2. Import CSV matching the user's screenshot (same-date blank rows + DD-Dec dates)
  const sampleCsv = [
    'Date,Trip,Place,Bhada,Tel,KM,Mileage,Bachat,Maal ka price',
    '02-Dec,1,Mankar,5000,1900,102,#DIV/0!,-1000,1000',
    ',1,Shyamsundarpur,4000,,0,#DIV/0!,-1000,1000',
    '03-Dec,1,Tildanga,0,0,38,#DIV/0!,-1000,1000',
  ].join('\n');

  const importRes = await apiJson(srv.baseUrl, '/api/trips/import', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      month_key: '2026-12',
      filename: 'december.csv',
      content_base64: Buffer.from(sampleCsv, 'utf8').toString('base64'),
    }),
  });
  assert.equal(importRes.status, 201);
  assert.equal(importRes.data.imported_count, 3);

  // 3. Configure driver wages + record advance
  const driverCfgRes = await apiJson(srv.baseUrl, '/api/driver-config', {
    method: 'PUT',
    body: JSON.stringify({
      truck_id: truck2.id,
      month_key: '2026-12',
      driver_name: 'Ramesh',
      base_salary: 12000,
      per_trip_bata: 100,
      commission_pct: 0,
      notes: 'Monthly fixed + bata',
    }),
  });
  assert.equal(driverCfgRes.status, 200);

  const paymentRes = await apiJson(srv.baseUrl, '/api/driver-payments', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      month_key: '2026-12',
      payment_date: '2026-12-10',
      amount: 4000,
      payment_mode: 'UPI',
      note: 'Mid-month advance',
    }),
  });
  assert.equal(paymentRes.status, 201);

  // 4. Add & edit monthly kharcha
  const exp1Res = await apiJson(srv.baseUrl, '/api/expenses', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      month_key: '2026-12',
      expense_date: '2026-12-06',
      category: 'Maintenance & Repairs',
      description: 'Filter & oil check',
      amount: 1200,
      payment_mode: 'Cash',
    }),
  });
  assert.equal(exp1Res.status, 201);

  const exp2Res = await apiJson(srv.baseUrl, '/api/expenses', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      month_key: '2026-12',
      expense_date: '2026-12-09',
      category: 'Toll / Challan / RTO',
      description: 'Highway toll',
      amount: 300,
      payment_mode: 'UPI',
    }),
  });
  assert.equal(exp2Res.status, 201);

  // 5. Verify monthly summary calculations
  // Trips: Bhada = 5000 + 4000 + 0 = 9000; Tel = 1900 (20L); Maal = 3000; Trip Bachat = 4100
  // Driver wages = 12000 + 3*100 = 12300; Advances = 4000 => Balance payable = 8300
  // Kharcha = 1200 + 300 = 1500
  // Net profit = 4100 - 12300 - 1500 = -9700
  const sumRes = await apiJson(
    srv.baseUrl,
    `/api/summary?truckId=${truck2.id}&month=2026-12`,
  );
  assert.equal(sumRes.status, 200);
  const { totals, trips } = sumRes.data;

  assert.equal(trips.length, 3);
  assert.equal(trips[1].trip_date, '2026-12-02'); // carried forward from 02-Dec
  assert.equal(trips[1].place, 'Shyamsundarpur');
  assert.equal(trips[2].mileage, null); // no #DIV/0!
  assert.equal(totals.total_trips, 3);
  assert.equal(totals.total_km, 140);
  assert.equal(totals.average_mileage, 7); // 140 km / 20 L
  assert.equal(totals.total_bhada, 9000);
  assert.equal(totals.total_tel_amount, 1900);
  assert.equal(totals.total_maal_price, 3000);
  assert.equal(totals.trip_bachat, 4100);
  assert.equal(totals.driver_wages, 12300);
  assert.equal(totals.driver_advances_paid, 4000);
  assert.equal(totals.driver_balance_payable, 8300);
  assert.equal(totals.total_kharcha, 1500);
  assert.equal(totals.net_profit, -9700);

  // 6. Verify XLSX export is a valid 4-sheet workbook
  const xlsxRes = await fetch(
    `${srv.baseUrl}/api/export/xlsx?truckId=${truck2.id}&month=2026-12`,
  );
  assert.equal(xlsxRes.status, 200);
  const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsxBuf);
  assert.deepEqual(
    wb.worksheets.map((ws) => ws.name),
    ['Monthly Summary', 'Daily Trips', 'Driver Wages', 'Monthly Kharcha', 'Hissab & Collections'],
  );
  assert.equal(wb.getWorksheet('Daily Trips').getCell('C2').value, 'Mankar');

  // 7. Verify CSV export
  const csvRes = await fetch(
    `${srv.baseUrl}/api/export/csv?truckId=${truck2.id}&month=2026-12`,
  );
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /Shyamsundarpur/);
  assert.match(csvText, /Net Monthly Profit,-9700/);

  // 8. Verify multi-month range report across Nov & Dec
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      trip_date: '2026-11-15',
      trip_count: 1,
      place: 'Panagarh',
      bhada: 20000,
      tel_amount: 3800,
      km: 200,
      maal_price: 1000,
    }),
  });
  const rangeRes = await apiJson(
    srv.baseUrl,
    `/api/reports/range?truckId=${truck2.id}&from=2026-11&to=2026-12`,
  );
  assert.equal(rangeRes.status, 200);
  assert.equal(rangeRes.data.months_count, 2);
  assert.equal(rangeRes.data.grand_totals.total_bhada, 29000);
  assert.equal(rangeRes.data.grand_totals.net_profit, 5500); // 15200 (Nov) + (-9700) (Dec)

  // 9. Pending Bhada workflow: create trip with Place only, add Bhada days later
  const pendingTripRes = await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      trip_date: '2026-12-18',
      place: 'Golgram',
      maal_price: 1000,
    }),
  });
  assert.equal(pendingTripRes.status, 201);
  const pendingTrip = pendingTripRes.data.trip;
  assert.equal(pendingTrip.bhada_pending, 1);

  const afterPendingSum = await apiJson(
    srv.baseUrl,
    `/api/summary?truckId=${truck2.id}&month=2026-12`,
  );
  // Tildanga (bhada 0 from CSV) + Golgram (bhada 0) => 2 pending
  assert.equal(afterPendingSum.data.totals.pending_bhada_count, 2);

  // Fill in Bhada for Golgram later via partial PUT
  const fillBhadaRes = await apiJson(srv.baseUrl, `/api/trips/${pendingTrip.id}`, {
    method: 'PUT',
    body: JSON.stringify({ bhada: 6500 }),
  });
  assert.equal(fillBhadaRes.status, 200);
  assert.equal(fillBhadaRes.data.trip.bhada_pending, 0);
  assert.equal(fillBhadaRes.data.trip.bhada, 6500);

  // 10. Save Report Snapshot & verify Monthly History + Snapshot isolation
  const saveSnapRes = await apiJson(srv.baseUrl, '/api/saved-reports', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truck2.id,
      month_key: '2026-12',
      title: 'December 2026 Final Copy',
      notes: 'Settled after Golgram billing',
    }),
  });
  assert.equal(saveSnapRes.status, 201);
  const snapMeta = saveSnapRes.data.report;

  // Edit Golgram bhada afterwards — snapshot must stay frozen!
  await apiJson(srv.baseUrl, `/api/trips/${pendingTrip.id}`, {
    method: 'PUT',
    body: JSON.stringify({ bhada: 7000 }),
  });

  const snapDetailRes = await apiJson(srv.baseUrl, `/api/saved-reports/${snapMeta.id}`);
  assert.equal(snapDetailRes.status, 200);
  assert.equal(snapDetailRes.data.report.snapshot.totals.total_bhada, 15500);

  const monthsListRes = await apiJson(
    srv.baseUrl,
    `/api/reports/months?truckId=${truck2.id}`,
  );
  assert.equal(monthsListRes.status, 200);
  assert.equal(monthsListRes.data.months.length, 2);
  assert.equal(monthsListRes.data.months[0].month_key, '2026-12');
  assert.equal(monthsListRes.data.months[0].total_bhada, 16000);
  assert.equal(monthsListRes.data.months[0].saved_snapshots_count, 1);

  const snapXlsxRes = await fetch(
    `${srv.baseUrl}/api/saved-reports/${snapMeta.id}/export/xlsx`,
  );
  assert.equal(snapXlsxRes.status, 200);

  const delSnapRes = await apiJson(srv.baseUrl, `/api/saved-reports/${snapMeta.id}`, {
    method: 'DELETE',
  });
  assert.equal(delSnapRes.status, 200);
});

test('10-day Hissab, Cash/UPI split, Owner vs Driver kharcha, and next-month carry-forward Baki', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const trucksRes = await apiJson(srv.baseUrl, '/api/trucks');
  const truckId = trucksRes.data.trucks[0].id;

  // Trips in Dec 1-10: Bhada = 20000, Tel = 5000, Maal = 2000 => Trip Bachat = 13000
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      trip_date: '2026-12-03',
      place: 'Mankar',
      bhada: 12000,
      tel_amount: 3000,
      km: 150,
      maal_price: 1000,
    }),
  });
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      trip_date: '2026-12-08',
      place: 'Panagarh',
      bhada: 8000,
      tel_amount: 2000,
      km: 100,
      maal_price: 1000,
    }),
  });

  // 1 Driver-paid kharcha (1000) + 1 Owner-paid EMI (5000)
  await apiJson(srv.baseUrl, '/api/expenses', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      expense_date: '2026-12-05',
      category: 'Toll / Challan / RTO',
      description: 'Toll paid by driver',
      amount: 1000,
      paid_by: 'driver',
    }),
  });
  await apiJson(srv.baseUrl, '/api/expenses', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      expense_date: '2026-12-07',
      category: 'EMI / Loan',
      description: 'Bank EMI paid by owner',
      amount: 5000,
      paid_by: 'owner',
    }),
  });

  // Preview 10-day Hissab (01-Dec to 10-Dec)
  const previewRes = await apiJson(
    srv.baseUrl,
    `/api/hissabs/preview?truckId=${truckId}&month=2026-12&from=2026-12-01&to=2026-12-10`,
  );
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.data.bhada_total, 20000);
  assert.equal(previewRes.data.tel_total, 5000);
  assert.equal(previewRes.data.maal_total, 2000);
  assert.equal(previewRes.data.kharcha_total, 1000); // Owner EMI excluded from driver Hissab
  assert.equal(previewRes.data.period_before_wage, 12000);

  // Settle Hissab: deduct 4000 driver wage => 8000 due; driver pays 3000 Cash + 2000 UPI => 3000 left!
  const hissabRes = await apiJson(srv.baseUrl, '/api/hissabs', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      month_key: '2026-12',
      hissab_date: '2026-12-10',
      from_date: '2026-12-01',
      to_date: '2026-12-10',
      driver_wage_deducted: 4000,
      paid_cash: 3000,
      paid_upi: 2000,
      notes: '10-day hissab',
    }),
  });
  assert.equal(hissabRes.status, 201);
  assert.equal(hissabRes.data.hissab.net_profit_due, 8000);
  assert.equal(hissabRes.data.hissab.closing_baki, 3000);

  // Check Dec summary: Truck Net Profit = 13000 - 4000 (wage) - 6000 (total kharcha) = 3000
  // Driver closing_baki = 3000 carried forward!
  const decSum = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-12`);
  assert.equal(decSum.data.totals.net_profit, 3000);
  assert.equal(decSum.data.totals.driver_wages, 4000);
  assert.equal(decSum.data.totals.closing_baki, 3000);
  assert.equal(decSum.data.totals.unsettled_trips_count, 0);

  // Check Jan 2027 carries forward 3000 opening_baki automatically
  const janBefore = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2027-01`);
  assert.equal(janBefore.data.totals.opening_baki, 3000);
  assert.equal(janBefore.data.totals.closing_baki, 3000);

  // Driver pays remaining 3000 via UPI on 2027-01-03 => closing_baki becomes 0
  const colRes = await apiJson(srv.baseUrl, '/api/driver-collections', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      collection_date: '2027-01-03',
      amount: 3000,
      payment_mode: 'UPI',
      note: 'Cleared Dec leftover profit',
    }),
  });
  assert.equal(colRes.status, 201);

  const janAfter = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2027-01`);
  assert.equal(janAfter.data.totals.opening_baki, 3000);
  assert.equal(janAfter.data.totals.received_upi, 3000);
  assert.equal(janAfter.data.totals.closing_baki, 0);

  // Undo Dec Hissab releases trips back to unsettled
  const delHissab = await apiJson(srv.baseUrl, `/api/hissabs/${hissabRes.data.hissab.id}`, {
    method: 'DELETE',
  });
  assert.equal(delHissab.status, 200);
  const decAfterUndo = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-12`);
  assert.equal(decAfterUndo.data.totals.unsettled_trips_count, 2);
});

test('Itemized Hissab matching user sheet: Total hua, itemized expenses, dated UPIs, bachat, Khoraki, and left', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const truckRes = await apiJson(srv.baseUrl, '/api/trucks', {
    method: 'POST',
    body: JSON.stringify({ name: 'Truck Hissab Sheet' }),
  });
  assert.equal(truckRes.status, 201);
  const truckId = truckRes.data.truck.id;

  // Trips totaling Total hua = 46100 (27000 + 19100)
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      trip_date: '2026-11-19',
      trip_count: 1,
      place: 'Mankar',
      bhada: 30000,
      tel_amount: 2000,
      maal_price: 1000,
    }),
  });
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      trip_date: '2026-11-24',
      trip_count: 1,
      place: 'Panagarh',
      bhada: 22100,
      tel_amount: 2000,
      maal_price: 1000,
    }),
  });

  // Individual expenses: 500 diesel, 200 Diesel, 250 mistri, 150 grease = 1100
  const expItems = [
    { date: '2026-11-19', amount: 500, category: 'Extra Diesel', description: 'diesel' },
    { date: '2026-11-21', amount: 200, category: 'Extra Diesel', description: 'Diesel' },
    { date: '2026-11-23', amount: 250, category: 'Maintenance & Repairs', description: 'mistri' },
    { date: '2026-11-25', amount: 150, category: 'Maintenance & Repairs', description: 'grease' },
  ];
  for (const item of expItems) {
    const expRes = await apiJson(srv.baseUrl, '/api/expenses', {
      method: 'POST',
      body: JSON.stringify({
        truck_id: truckId,
        month_key: '2026-11',
        expense_date: item.date,
        category: item.category,
        description: item.description,
        amount: item.amount,
        payment_mode: 'Cash',
        paid_by: 'driver',
      }),
    });
    assert.equal(expRes.status, 201);
  }

  // Dated UPI payments from driver: 8000 (19-Nov), 4000 (22-Nov), 5000 (27-Nov) = 17000
  const upiItems = [
    { date: '2026-11-19', amount: 8000 },
    { date: '2026-11-22', amount: 4000 },
    { date: '2026-11-27', amount: 5000 },
  ];
  for (const upi of upiItems) {
    const colRes = await apiJson(srv.baseUrl, '/api/driver-collections', {
      method: 'POST',
      body: JSON.stringify({
        truck_id: truckId,
        month_key: '2026-11',
        collection_date: upi.date,
        amount: upi.amount,
        payment_mode: 'UPI',
        note: 'Dated payment',
      }),
    });
    assert.equal(colRes.status, 201);
  }

  const previewRes = await apiJson(
    srv.baseUrl,
    `/api/hissabs/preview?truckId=${truckId}&month=2026-11&from=2026-11-18&to=2026-11-30`,
  );
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.data.previous_unpaid_baki, 0);
  assert.equal(previewRes.data.total_hua, 46100);
  assert.equal(previewRes.data.kharcha_total, 1100);
  assert.equal(previewRes.data.collections_total, 17000);
  assert.equal(previewRes.data.bachat_before_khoraki, 28000);
  assert.equal(previewRes.data.unsettled_expenses.length, 4);
  assert.equal(previewRes.data.unsettled_collections.length, 3);

  // Deduct 9000 Khoraki => 19000 left
  const saveRes = await apiJson(srv.baseUrl, '/api/hissabs', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      month_key: '2026-11',
      hissab_date: '2026-11-30',
      from_date: '2026-11-18',
      to_date: '2026-11-30',
      driver_wage_deducted: 9000,
      paid_cash: 0,
      paid_upi: 0,
      notes: 'Nov end Hissab',
    }),
  });
  assert.equal(saveRes.status, 201);
  const hissab = saveRes.data.hissab;
  assert.equal(hissab.pre_paid_total, 17000);
  assert.equal(hissab.bachat_subtotal, 28000);
  assert.equal(hissab.driver_wage_deducted, 9000);
  assert.equal(hissab.closing_baki, 19000);

  const snapshot = JSON.parse(hissab.items_json);
  assert.equal(snapshot.expenses.length, 4);
  assert.equal(snapshot.collections.length, 3);

  // Carry-forward 19000 into Dec opening_baki
  const decSummary = await apiJson(
    srv.baseUrl,
    `/api/summary?truckId=${truckId}&month=2026-12`,
  );
  assert.equal(decSummary.status, 200);
  assert.equal(decSummary.data.totals.opening_baki, 19000);

  // Verify Excel export Hissab & Collections sheet
  const excelRes = await fetch(
    `${srv.baseUrl}/api/export/xlsx?truckId=${truckId}&month=2026-11`,
  );
  assert.equal(excelRes.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await excelRes.arrayBuffer()));
  const hSheet = wb.getWorksheet('Hissab & Collections');
  assert.ok(hSheet);
  assert.equal(hSheet.getCell('D10').value, 46100);
  assert.equal(hSheet.getCell('E10').value, 1100);
  assert.equal(hSheet.getCell('F10').value, 17000);
  assert.equal(hSheet.getCell('G10').value, 28000);
  assert.equal(hSheet.getCell('H10').value, 9000);
  assert.equal(hSheet.getCell('J10').value, 19000);

  // Undo Hissab releases trips, expenses, and dated UPI payments back to unsettled
  const undoRes = await apiJson(srv.baseUrl, `/api/hissabs/${hissab.id}`, {
    method: 'DELETE',
  });
  assert.equal(undoRes.status, 200);

  const previewAfterUndo = await apiJson(
    srv.baseUrl,
    `/api/hissabs/preview?truckId=${truckId}&month=2026-11&from=2026-11-18&to=2026-11-30`,
  );
  assert.equal(previewAfterUndo.data.bachat_before_khoraki, 28000);
  assert.equal(previewAfterUndo.data.unsettled_collections.length, 3);
  assert.equal(previewAfterUndo.data.unsettled_expenses.length, 4);
  assert.equal(previewAfterUndo.data.unsettled_trips.length, 2);
});

test('Daily Khoraki config, truck default_daily_khoraki, active_trip_days, and Hissab daily snapshot', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const truckRes = await apiJson(srv.baseUrl, '/api/trucks', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Truck Daily Khoraki',
      default_daily_khoraki: 300,
    }),
  });
  assert.equal(truckRes.status, 201);
  assert.equal(truckRes.data.truck.default_daily_khoraki, 300);
  const truckId = truckRes.data.truck.id;

  // Two trips on the same date + one trip on another date => 3 trips across 2 active_trip_days
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({ truck_id: truckId, trip_date: '2026-12-01', place: 'Mankar', bhada: 10000 }),
  });
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({ truck_id: truckId, trip_date: '2026-12-01', place: 'Sonai', bhada: 8000 }),
  });
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({ truck_id: truckId, trip_date: '2026-12-05', place: 'Panagarh', bhada: 12000 }),
  });

  // Set daily Khoraki on Salary tab: 300/day * 10 days = 3000 (not 3 trips)
  const cfgRes = await apiJson(srv.baseUrl, '/api/driver-config', {
    method: 'PUT',
    body: JSON.stringify({
      truck_id: truckId,
      month_key: '2026-12',
      driver_name: 'Ramesh',
      base_salary: 0,
      daily_khoraki: 300,
      khoraki_days: 10,
      commission_pct: 0,
    }),
  });
  assert.equal(cfgRes.status, 200);
  assert.equal(cfgRes.data.config.daily_khoraki, 300);
  assert.equal(cfgRes.data.config.khoraki_days, 10);

  const summaryRes = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-12`);
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.data.totals.total_trips, 3);
  assert.equal(summaryRes.data.totals.active_trip_days, 2);
  assert.equal(summaryRes.data.driver.daily_khoraki_total, 3000);
  assert.equal(summaryRes.data.totals.driver_wages, 3000);
  assert.equal(summaryRes.data.totals.net_profit, 27000);

  // Hissab also records daily Khoraki breakdown (10d * ₹300/d) when entered via days x rate
  const hissabRes = await apiJson(srv.baseUrl, '/api/hissabs', {
    method: 'POST',
    body: JSON.stringify({
      truck_id: truckId,
      month_key: '2026-12',
      hissab_date: '2026-12-10',
      from_date: '2026-12-01',
      to_date: '2026-12-10',
      driver_wage_deducted: 3000,
      khoraki_days: 10,
      khoraki_rate: 300,
    }),
  });
  assert.equal(hissabRes.status, 201);
  const parsed = JSON.parse(hissabRes.data.hissab.items_json);
  assert.deepEqual(parsed.khoraki, { days: 10, rate: 300, amount: 3000 });
});

test('Manual starting leftover Baki applies at opening_baki_month and carries forward cleanly', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.close());

  const truckRes = await apiJson(srv.baseUrl, '/api/trucks', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Truck Starting Baki',
      opening_baki_amount: 19000,
      opening_baki_month: '2026-11',
    }),
  });
  assert.equal(truckRes.status, 201);
  const truckId = truckRes.data.truck.id;

  // Before opening_baki_month (Oct) => 0
  const octSummary = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-10`);
  assert.equal(octSummary.data.totals.opening_baki, 0);

  // Starting month (Nov) => 19000 opening Baki
  const novSummary = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-11`);
  assert.equal(novSummary.data.totals.opening_baki, 19000);
  assert.equal(novSummary.data.totals.closing_baki, 19000);

  // Add Nov trip (bhada 10000) & Nov payment (5000) => Dec opening should be 19000 + 10000 - 5000 = 24000
  await apiJson(srv.baseUrl, '/api/trips', {
    method: 'POST',
    body: JSON.stringify({ truck_id: truckId, trip_date: '2026-11-15', place: 'Mankar', bhada: 10000 }),
  });
  await apiJson(srv.baseUrl, '/api/driver-collections', {
    method: 'POST',
    body: JSON.stringify({ truck_id: truckId, collection_date: '2026-11-20', amount: 5000, payment_mode: 'UPI' }),
  });

  const decPreview = await apiJson(
    srv.baseUrl,
    `/api/hissabs/preview?truckId=${truckId}&month=2026-12&from=2026-12-01&to=2026-12-10`,
  );
  assert.equal(decPreview.status, 200);
  assert.equal(decPreview.data.opening_baki_month, 24000);
  assert.equal(decPreview.data.previous_unpaid_baki, 24000);

  // Move starting leftover Baki directly to Dec (e.g. if user had untouched Nov in Excel)
  const updRes = await apiJson(srv.baseUrl, `/api/trucks/${truckId}`, {
    method: 'PUT',
    body: JSON.stringify({ opening_baki_amount: 19000, opening_baki_month: '2026-12' }),
  });
  assert.equal(updRes.status, 200);

  const novAfterMove = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-11`);
  assert.equal(novAfterMove.data.totals.opening_baki, 0);
  assert.equal(novAfterMove.data.totals.closing_baki, 5000);

  // Dec gets Nov closing (5000) + manual Dec starting Baki (19000) = 24000 once
  const decSummaryAfterMove = await apiJson(srv.baseUrl, `/api/summary?truckId=${truckId}&month=2026-12`);
  assert.equal(decSummaryAfterMove.data.totals.opening_baki, 24000);
});
