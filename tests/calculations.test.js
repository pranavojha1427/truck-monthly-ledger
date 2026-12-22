import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTripMetrics,
  computeDriverSummary,
  computeMonthlySummary,
} from '../server/calculations.js';

test('computeTripMetrics avoids division by zero when Tel or KM is 0', () => {
  const row = computeTripMetrics(
    { trip_count: 1, place: 'Mankar', bhada: 0, tel_amount: 0, tel_liters: 0, km: 102, maal_price: 1000 },
    95,
  );
  assert.equal(row.mileage, null);
  assert.equal(row.mileage_basis, null);
  assert.equal(row.bachat, -1000);
});

test('computeTripMetrics computes mileage from exact liters when entered', () => {
  const row = computeTripMetrics(
    { trip_count: 1, place: 'Panagarh', bhada: 5000, tel_amount: 1900, tel_liters: 20, km: 100, maal_price: 1000 },
    95,
  );
  assert.equal(row.mileage, 5);
  assert.equal(row.mileage_basis, 'liters');
  assert.equal(row.bachat, 2100);
});

test('computeTripMetrics estimates liters from tel_amount using diesel rate when liters omitted', () => {
  const row = computeTripMetrics(
    { trip_count: 1, place: 'Bud bud', bhada: 6000, tel_amount: 1900, tel_liters: 0, km: 90, maal_price: 1000 },
    95,
  );
  assert.equal(row.effective_tel_liters, 20);
  assert.equal(row.mileage, 4.5);
  assert.equal(row.mileage_basis, 'estimated_liters');
  assert.equal(row.bachat, 3100);
});

test('computeDriverSummary combines base salary, bata, commission, and subtracts advances', () => {
  const summary = computeDriverSummary({
    config: {
      driver_name: 'Ramesh',
      base_salary: 12000,
      per_trip_bata: 100,
      commission_pct: 5,
    },
    payments: [{ amount: 3000 }, { amount: 2500 }],
    totalTrips: 10,
    totalBhada: 40000,
  });
  // 12000 + (10 * 100) + (40000 * 0.05) = 12000 + 1000 + 2000 = 15000
  assert.equal(summary.bata_total, 1000);
  assert.equal(summary.commission_total, 2000);
  assert.equal(summary.total_wages, 15000);
  assert.equal(summary.total_advances_paid, 5500);
  assert.equal(summary.balance_payable, 9500);
});

test('computeMonthlySummary aggregates trips, driver wages, kharcha, and net profit', () => {
  const summary = computeMonthlySummary({
    truck: { id: 1, name: 'Truck 1', default_diesel_rate: 95 },
    monthKey: '2026-12',
    trips: [
      { trip_date: '2026-12-02', trip_count: 1, place: 'Mankar', bhada: 4500, tel_amount: 1900, tel_liters: 20, km: 102, maal_price: 1000 },
      { trip_date: '2026-12-02', trip_count: 1, place: 'Shyamsundarpur', bhada: 3500, tel_amount: 950, tel_liters: 10, km: 0, maal_price: 1000 },
    ],
    driverConfig: { driver_name: 'Suresh', base_salary: 1000, per_trip_bata: 100, commission_pct: 0 },
    driverPayments: [{ payment_date: '2026-12-05', amount: 500 }],
    expenses: [
      { expense_date: '2026-12-04', category: 'Toll / Challan / RTO', amount: 300 },
      { expense_date: '2026-12-08', category: 'Maintenance & Repairs', amount: 700 },
    ],
  });

  // Total Bhada = 8000, Total Tel = 2850 (30L), Total Maal = 2000 => Trip Bachat = 3150
  // Driver wages = 1000 + 200 = 1200; Kharcha = 1000
  // Net profit = 3150 - 1200 - 1000 = 950
  assert.equal(summary.totals.total_trips, 2);
  assert.equal(summary.totals.total_km, 102);
  assert.equal(summary.totals.average_mileage, 3.4);
  assert.equal(summary.totals.trip_bachat, 3150);
  assert.equal(summary.totals.driver_wages, 1200);
  assert.equal(summary.totals.total_kharcha, 1000);
  assert.equal(summary.totals.net_profit, 950);
  assert.equal(summary.totals.net_cash_after_advances, 1650);
  assert.equal(summary.kharcha_by_category[0].category, 'Maintenance & Repairs');
});

test('computeDriverSummary calculates Khoraki on daily basis (daily_khoraki * khoraki_days)', () => {
  const summary = computeDriverSummary({
    config: {
      driver_name: 'Ramesh',
      base_salary: 0,
      daily_khoraki: 300,
      khoraki_days: 30,
      per_trip_bata: 0,
      commission_pct: 0,
    },
    payments: [{ amount: 2000 }],
    totalTrips: 14,
    totalBhada: 50000,
  });

  // Daily Khoraki = 300 * 30 = 9000 (independent of 14 trips)
  assert.equal(summary.daily_khoraki, 300);
  assert.equal(summary.khoraki_days, 30);
  assert.equal(summary.daily_khoraki_total, 9000);
  assert.equal(summary.total_wages, 9000);
  assert.equal(summary.balance_payable, 7000);
});
