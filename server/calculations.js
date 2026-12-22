export const DEFAULT_DIESEL_RATE = 95;

export const EXPENSE_CATEGORIES = [
  'Extra Diesel',
  'Maintenance & Repairs',
  'Tyre & Puncture',
  'Toll / Challan / RTO',
  'Insurance / Permit / Tax',
  'EMI / Loan',
  'Loading / Unloading',
  'Driver Khoraki / Food',
  'Other Kharcha',
];

export const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card'];

/**
 * Safely convert any input to a finite number, falling back when invalid.
 */
export function toNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Round a numeric value to 2 decimal places using epsilon correction.
 */
export function round2(value) {
  const num = toNumber(value, 0);
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

/**
 * Extract YYYY-MM month key from an ISO date string (YYYY-MM-DD).
 */
export function toMonthKey(dateStr) {
  if (typeof dateStr === 'string' && /^\d{4}-\d{2}/.test(dateStr)) {
    return dateStr.slice(0, 7);
  }
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${now.getFullYear()}-${month}`;
}

/**
 * Compute derived fuel, mileage, and bachat metrics for a single trip row.
 */
export function computeTripMetrics(trip, dieselRate = DEFAULT_DIESEL_RATE) {
  const tripCount = Math.max(1, Math.round(toNumber(trip.trip_count, 1)));
  const bhada = round2(toNumber(trip.bhada, 0));
  const rawTelAmount = round2(toNumber(trip.tel_amount, 0));
  const rawTelLiters = round2(toNumber(trip.tel_liters, 0));
  const km = round2(toNumber(trip.km, 0));
  const maalPrice = round2(toNumber(trip.maal_price, 0));
  const rate = toNumber(dieselRate, 0);

  let effectiveTelAmount = rawTelAmount;
  let telAmountEstimated = false;
  if (effectiveTelAmount <= 0 && rawTelLiters > 0 && rate > 0) {
    effectiveTelAmount = round2(rawTelLiters * rate);
    telAmountEstimated = true;
  }

  let effectiveTelLiters = rawTelLiters;
  let telLitersEstimated = false;
  if (effectiveTelLiters <= 0 && effectiveTelAmount > 0 && rate > 0) {
    effectiveTelLiters = round2(effectiveTelAmount / rate);
    telLitersEstimated = true;
  }

  let mileage = null;
  let mileageBasis = null;
  if (km > 0 && effectiveTelLiters > 0) {
    mileage = round2(km / effectiveTelLiters);
    mileageBasis = telLitersEstimated ? 'estimated_liters' : 'liters';
  }

  const bachat = round2(bhada - effectiveTelAmount - maalPrice);
  const bhadaPending =
    trip.bhada_pending !== undefined
      ? Boolean(trip.bhada_pending) && bhada <= 0
      : bhada <= 0;

  return {
    trip_count: tripCount,
    bhada,
    bhada_pending: bhadaPending,
    tel_amount: rawTelAmount,
    tel_liters: rawTelLiters,
    effective_tel_amount: effectiveTelAmount,
    effective_tel_liters: effectiveTelLiters,
    tel_amount_estimated: telAmountEstimated,
    tel_liters_estimated: telLitersEstimated,
    km,
    maal_price: maalPrice,
    mileage,
    mileage_basis: mileageBasis,
    bachat,
  };
}

/**
 * Compute monthly driver wage breakdown, including wages deducted inside Hissabs.
 */
export function computeDriverSummary({
  config,
  payments = [],
  totalTrips = 0,
  totalBhada = 0,
  hissabWagesTotal = 0,
}) {
  const baseSalary = round2(toNumber(config?.base_salary, 0));
  const dailyKhoraki = round2(toNumber(config?.daily_khoraki, 0));
  const khorakiDays = round2(toNumber(config?.khoraki_days, 0));
  const perTripBata = round2(toNumber(config?.per_trip_bata, 0));
  const commissionPct = round2(toNumber(config?.commission_pct, 0));
  const hissabWages = round2(toNumber(hissabWagesTotal, 0));

  const dailyKhorakiTotal = round2(dailyKhoraki * khorakiDays);
  const bataTotal = round2(perTripBata * toNumber(totalTrips, 0));
  const commissionTotal = round2((toNumber(totalBhada, 0) * commissionPct) / 100);
  const totalWages = round2(
    baseSalary + dailyKhorakiTotal + bataTotal + commissionTotal + hissabWages,
  );

  const totalAdvancesPaid = round2(
    payments.reduce((sum, p) => sum + toNumber(p.amount, 0), 0),
  );
  const balancePayable = round2(totalWages - totalAdvancesPaid);

  return {
    driver_name: config?.driver_name || '',
    base_salary: baseSalary,
    daily_khoraki: dailyKhoraki,
    khoraki_days: khorakiDays,
    daily_khoraki_total: dailyKhorakiTotal,
    per_trip_bata: perTripBata,
    commission_pct: commissionPct,
    bata_total: bataTotal,
    commission_total: commissionTotal,
    hissab_wages_total: hissabWages,
    total_wages: totalWages,
    total_advances_paid: totalAdvancesPaid,
    balance_payable: balancePayable,
    notes: config?.notes || '',
    payments,
  };
}

/**
 * Aggregate a full monthly truck summary across trips, driver wages, kharcha, hissabs, and carry-forward baki.
 */
export function computeMonthlySummary({
  truck,
  monthKey,
  trips = [],
  driverConfig = null,
  driverPayments = [],
  expenses = [],
  hissabs = [],
  driverCollections = [],
  openingBaki = 0,
}) {
  const dieselRate = toNumber(truck?.default_diesel_rate, DEFAULT_DIESEL_RATE);

  const enrichedTrips = trips.map((trip) => {
    const metrics = computeTripMetrics(trip, dieselRate);
    return {
      ...trip,
      ...metrics,
    };
  });

  let totalTrips = 0;
  let totalKm = 0;
  let totalBhada = 0;
  let totalTelAmount = 0;
  let totalTelLiters = 0;
  let totalMaalPrice = 0;
  let tripBachat = 0;
  let pendingBhadaCount = 0;
  let unsettledTripsCount = 0;
  let unsettledBhada = 0;
  const distinctTripDates = new Set();

  for (const trip of enrichedTrips) {
    if (trip.trip_date) distinctTripDates.add(trip.trip_date);
    totalTrips += trip.trip_count;
    totalKm += trip.km;
    totalBhada += trip.bhada;
    totalTelAmount += trip.effective_tel_amount;
    totalTelLiters += trip.effective_tel_liters;
    totalMaalPrice += trip.maal_price;
    tripBachat += trip.bachat;
    if (trip.bhada_pending) {
      pendingBhadaCount += 1;
    }
    if (!trip.hissab_id) {
      unsettledTripsCount += 1;
      unsettledBhada += trip.bhada;
    }
  }

  totalKm = round2(totalKm);
  totalBhada = round2(totalBhada);
  totalTelAmount = round2(totalTelAmount);
  totalTelLiters = round2(totalTelLiters);
  totalMaalPrice = round2(totalMaalPrice);
  tripBachat = round2(tripBachat);
  unsettledBhada = round2(unsettledBhada);

  const averageMileage =
    totalKm > 0 && totalTelLiters > 0 ? round2(totalKm / totalTelLiters) : null;

  let hissabWagesTotal = 0;
  let hissabCash = 0;
  let hissabUpi = 0;
  for (const h of hissabs) {
    hissabWagesTotal += toNumber(h.driver_wage_deducted, 0);
    hissabCash += toNumber(h.paid_cash, 0);
    hissabUpi += toNumber(h.paid_upi, 0);
  }
  hissabWagesTotal = round2(hissabWagesTotal);
  hissabCash = round2(hissabCash);
  hissabUpi = round2(hissabUpi);

  const driver = computeDriverSummary({
    config: driverConfig || { driver_name: truck?.default_driver_name || '' },
    payments: driverPayments,
    totalTrips,
    totalBhada,
    hissabWagesTotal,
  });

  const categoryTotals = new Map();
  let totalKharcha = 0;
  let driverPaidKharcha = 0;
  let ownerPaidKharcha = 0;
  let unsettledExpensesCount = 0;

  for (const exp of expenses) {
    const amt = round2(toNumber(exp.amount, 0));
    totalKharcha += amt;
    if ((exp.paid_by || 'driver') === 'owner') {
      ownerPaidKharcha += amt;
    } else {
      driverPaidKharcha += amt;
      if (!exp.hissab_id) {
        unsettledExpensesCount += 1;
      }
    }
    const cat = exp.category || 'Other Kharcha';
    const current = categoryTotals.get(cat) || { category: cat, amount: 0, count: 0 };
    current.amount = round2(current.amount + amt);
    current.count += 1;
    categoryTotals.set(cat, current);
  }
  totalKharcha = round2(totalKharcha);
  driverPaidKharcha = round2(driverPaidKharcha);
  ownerPaidKharcha = round2(ownerPaidKharcha);

  const kharchaByCategory = Array.from(categoryTotals.values()).sort(
    (a, b) => b.amount - a.amount,
  );

  // Truck monthly net profit (deducting all kharcha regardless of who paid + all driver wages)
  const netProfit = round2(tripBachat - driver.total_wages - totalKharcha);
  const netCashAfterAdvances = round2(
    tripBachat - driver.total_advances_paid - totalKharcha,
  );

  // Driver Hissab / Cashflow Ledger (driver holds Bhada, pays Tel/Maal/Driver-Kharcha/Driver Wages)
  let directCash = 0;
  let directUpi = 0;
  for (const col of driverCollections) {
    const amt = toNumber(col.amount, 0);
    if (String(col.payment_mode || '').toLowerCase() === 'cash') {
      directCash += amt;
    } else {
      directUpi += amt;
    }
  }
  const receivedCash = round2(hissabCash + directCash);
  const receivedUpi = round2(hissabUpi + directUpi);
  const receivedTotal = round2(receivedCash + receivedUpi);

  const openBaki = round2(openingBaki);
  const currentMonthDriverNet = round2(
    tripBachat - driverPaidKharcha - driver.total_wages,
  );
  const totalDueFromDriver = round2(openBaki + currentMonthDriverNet);
  const closingBaki = round2(totalDueFromDriver - receivedTotal);

  return {
    month_key: monthKey,
    truck,
    totals: {
      total_trips: totalTrips,
      trip_rows: enrichedTrips.length,
      active_trip_days: distinctTripDates.size,
      pending_bhada_count: pendingBhadaCount,
      total_km: totalKm,
      total_bhada: totalBhada,
      total_tel_amount: totalTelAmount,
      total_tel_liters: totalTelLiters,
      total_maal_price: totalMaalPrice,
      trip_bachat: tripBachat,
      average_mileage: averageMileage,
      driver_wages: driver.total_wages,
      driver_advances_paid: driver.total_advances_paid,
      driver_balance_payable: driver.balance_payable,
      total_kharcha: totalKharcha,
      driver_paid_kharcha: driverPaidKharcha,
      owner_paid_kharcha: ownerPaidKharcha,
      net_profit: netProfit,
      net_cash_after_advances: netCashAfterAdvances,
      opening_baki: openBaki,
      current_month_driver_net: currentMonthDriverNet,
      total_due_from_driver: totalDueFromDriver,
      received_cash: receivedCash,
      received_upi: receivedUpi,
      received_total: receivedTotal,
      closing_baki: closingBaki,
      unsettled_trips_count: unsettledTripsCount,
      unsettled_bhada: unsettledBhada,
      unsettled_expenses_count: unsettledExpensesCount,
    },
    trips: enrichedTrips,
    driver,
    expenses,
    kharcha_by_category: kharchaByCategory,
    hissabs,
    driver_collections: driverCollections,
  };
}

/**
 * Roll forward prior months' closing_baki into targetMonthKey, applying any manual
 * starting leftover Baki once at its configured opening_baki_month.
 */
export function computeOpeningBaki({
  truck,
  targetMonthKey,
  priorMonths = [],
  getMonthRaw,
}) {
  const startBaki = round2(toNumber(truck?.opening_baki_amount, 0));
  const rawStartMonth = String(truck?.opening_baki_month || '').trim();
  const startMonth = /^\d{4}-\d{2}$/.test(rawStartMonth) ? rawStartMonth : '';

  let runningBaki = 0;
  let appliedStart = false;

  const sortedPrior = [...priorMonths].filter((m) => m < targetMonthKey).sort();
  for (const m of sortedPrior) {
    if (!appliedStart && startBaki !== 0 && (!startMonth || m >= startMonth)) {
      runningBaki = round2(runningBaki + startBaki);
      appliedStart = true;
    }
    const raw = getMonthRaw(m);
    const summary = computeMonthlySummary({
      truck,
      monthKey: m,
      ...raw,
      openingBaki: runningBaki,
    });
    runningBaki = summary.totals.closing_baki;
  }

  if (!appliedStart && startBaki !== 0 && (!startMonth || targetMonthKey >= startMonth)) {
    runningBaki = round2(runningBaki + startBaki);
  }

  return round2(runningBaki);
}
