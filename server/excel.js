import ExcelJS from 'exceljs';
import {
  DEFAULT_DIESEL_RATE,
  round2,
  toMonthKey,
  toNumber,
} from './calculations.js';

const MONTH_ABBR = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function styleHeaderRow(row, fillColor = 'FF1E293B') {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: fillColor },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
}

function formatCurrencyCells(row, columns) {
  for (const col of columns) {
    const cell = row.getCell(col);
    cell.numFmt = '₹#,##0.00;[Red]-₹#,##0.00;"-"';
  }
}

/**
 * Build a multi-sheet Excel (.xlsx) workbook for a truck's monthly report.
 */
export async function buildMonthlyWorkbook(summary) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Truck Monthly Ledger';
  workbook.created = new Date();

  const { truck, month_key: monthKey, totals, trips, driver, expenses, kharcha_by_category } =
    summary;
  const dieselRate = toNumber(truck?.default_diesel_rate, DEFAULT_DIESEL_RATE);

  // Sheet 1: Monthly Summary
  const summarySheet = workbook.addWorksheet('Monthly Summary');
  summarySheet.columns = [
    { width: 32 },
    { width: 22 },
    { width: 18 },
    { width: 22 },
  ];

  const titleRow = summarySheet.addRow([
    `Monthly Truck Report — ${truck?.name || 'Truck'} (${monthKey})`,
  ]);
  titleRow.font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  summarySheet.mergeCells('A1:D1');

  summarySheet.addRow([
    'Registration No',
    truck?.registration_no || '-',
    'Driver Name',
    driver.driver_name || '-',
  ]);
  summarySheet.addRow([
    'Default Diesel Rate (₹/L)',
    dieselRate,
    'Default Maal Price (₹)',
    toNumber(truck?.default_maal_price, 0),
  ]);
  summarySheet.addRow([]);

  const finHeader = summarySheet.addRow(['Financial Summary', 'Amount (₹)', 'Operational Stats', 'Value']);
  styleHeaderRow(finHeader, 'FF0F766E');

  const summaryRows = [
    ['Total Bhada (Gross Revenue)', totals.total_bhada, 'Total Trips', totals.total_trips],
    ['Less: Total Tel (Fuel Cost)', -totals.total_tel_amount, 'Total Distance (KM)', totals.total_km],
    ['Less: Total Maal ka Price', -totals.total_maal_price, 'Total Fuel (Liters)', totals.total_tel_liters],
    ['Trip Bachat (Before Wages & Kharcha)', totals.trip_bachat, 'Avg Mileage (KM/L)', totals.average_mileage ?? 0],
    ['Less: Driver Wages', -totals.driver_wages, 'Driver Advances Paid', totals.driver_advances_paid],
    ['Less: Monthly Kharcha', -totals.total_kharcha, 'Driver Balance Payable', totals.driver_balance_payable],
    ['NET MONTHLY PROFIT (FINAL BACHAT)', totals.net_profit, 'Cash After Paid Advances', totals.net_cash_after_advances],
  ];

  for (let i = 0; i < summaryRows.length; i += 1) {
    const row = summarySheet.addRow(summaryRows[i]);
    formatCurrencyCells(row, [2]);
    if (i === 3 || i === 6) {
      row.font = { bold: true };
    }
    if (i === 6) {
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: totals.net_profit >= 0 ? 'FFD1FAE5' : 'FFFEE2E2' },
      };
    }
  }

  summarySheet.addRow([]);
  const catHeader = summarySheet.addRow(['Kharcha Category', 'Amount (₹)', 'Entries', 'Share (%)']);
  styleHeaderRow(catHeader, 'FF334155');
  for (const cat of kharcha_by_category) {
    const share = totals.total_kharcha > 0 ? round2((cat.amount / totals.total_kharcha) * 100) : 0;
    const row = summarySheet.addRow([cat.category, cat.amount, cat.count, `${share}%`]);
    formatCurrencyCells(row, [2]);
  }

  // Sheet 2: Daily Trips (matching user's spreadsheet columns + safe IFERROR formulas)
  const tripsSheet = workbook.addWorksheet('Daily Trips');
  tripsSheet.columns = [
    { key: 'date', width: 14 },
    { key: 'trip', width: 8 },
    { key: 'place', width: 22 },
    { key: 'bhada', width: 14 },
    { key: 'tel_amount', width: 14 },
    { key: 'tel_liters', width: 13 },
    { key: 'km', width: 11 },
    { key: 'mileage', width: 14 },
    { key: 'bachat', width: 15 },
    { key: 'maal_price', width: 15 },
    { key: 'notes', width: 26 },
  ];

  const tripHeader = tripsSheet.addRow([
    'Date',
    'Trip',
    'Place',
    'Bhada',
    'Tel (₹)',
    'Tel (L)',
    'KM',
    'Mileage',
    'Bachat',
    'Maal ka price',
    'Notes',
  ]);
  styleHeaderRow(tripHeader);

  for (let idx = 0; idx < trips.length; idx += 1) {
    const t = trips[idx];
    const r = idx + 2;
    const row = tripsSheet.addRow([
      t.trip_date,
      t.trip_count,
      t.place,
      t.bhada,
      t.effective_tel_amount,
      t.effective_tel_liters,
      t.km,
      { formula: `IFERROR(IF(F${r}>0,G${r}/F${r},""),"")`, result: t.mileage ?? '' },
      { formula: `D${r}-E${r}-J${r}`, result: t.bachat },
      t.maal_price,
      t.notes || '',
    ]);
    formatCurrencyCells(row, [4, 5, 9, 10]);
    row.getCell(6).numFmt = '0.00';
    row.getCell(8).numFmt = '0.00';
  }

  if (trips.length > 0) {
    const lastRow = trips.length + 1;
    const totalRowIdx = lastRow + 1;
    const totalRow = tripsSheet.addRow([
      'TOTAL',
      { formula: `SUM(B2:B${lastRow})`, result: totals.total_trips },
      `${trips.length} entries`,
      { formula: `SUM(D2:D${lastRow})`, result: totals.total_bhada },
      { formula: `SUM(E2:E${lastRow})`, result: totals.total_tel_amount },
      { formula: `SUM(F2:F${lastRow})`, result: totals.total_tel_liters },
      { formula: `SUM(G2:G${lastRow})`, result: totals.total_km },
      { formula: `IFERROR(G${totalRowIdx}/F${totalRowIdx},"")`, result: totals.average_mileage ?? '' },
      { formula: `SUM(I2:I${lastRow})`, result: totals.trip_bachat },
      { formula: `SUM(J2:J${lastRow})`, result: totals.total_maal_price },
      '',
    ]);
    totalRow.font = { bold: true };
    formatCurrencyCells(totalRow, [4, 5, 9, 10]);
    totalRow.getCell(6).numFmt = '0.00';
    totalRow.getCell(8).numFmt = '0.00';
  }

  // Sheet 3: Driver Wages
  const driverSheet = workbook.addWorksheet('Driver Wages');
  driverSheet.columns = [
    { width: 24 },
    { width: 18 },
    { width: 18 },
    { width: 32 },
  ];
  const dHeader = driverSheet.addRow(['Driver Wage Component', 'Amount / Rate', 'Info', 'Notes']);
  styleHeaderRow(dHeader, 'FF1D4ED8');
  driverSheet.addRow(['Driver Name', driver.driver_name || '-', '', driver.notes || '']);
  const dRows = [
    ['Base Monthly Salary', driver.base_salary, 'Fixed'],
    [
      `Daily Khoraki (${driver.khoraki_days || 0} days × ₹${driver.daily_khoraki || 0}/day)`,
      driver.daily_khoraki_total || 0,
      'Daily basis',
    ],
    ...(driver.bata_total > 0
      ? [[`Per-Trip Bata (${totals.total_trips} trips × ₹${driver.per_trip_bata})`, driver.bata_total, 'Legacy']]
      : []),
    [`Commission (${driver.commission_pct}% of Bhada)`, driver.commission_total, 'Variable'],
    ['Deducted in 10-Day Hissabs (Khoraki)', driver.hissab_wages_total || 0, 'Hissab'],
    ['Total Driver Wages', driver.total_wages, 'Deducted from Monthly Profit'],
    ['Total Advances Paid', driver.total_advances_paid, 'Paid during month'],
    ['Remaining Balance Payable', driver.balance_payable, 'Net due'],
  ];
  for (let i = 0; i < dRows.length; i += 1) {
    const row = driverSheet.addRow(dRows[i]);
    formatCurrencyCells(row, [2]);
    if (i >= dRows.length - 3) row.font = { bold: true };
  }

  driverSheet.addRow([]);
  const pHeader = driverSheet.addRow(['Payment Date', 'Amount (₹)', 'Mode', 'Note']);
  styleHeaderRow(pHeader, 'FF334155');
  for (const p of driver.payments) {
    const row = driverSheet.addRow([p.payment_date, p.amount, p.payment_mode, p.note || '']);
    formatCurrencyCells(row, [2]);
  }

  // Sheet 4: Monthly Kharcha
  const kharchaSheet = workbook.addWorksheet('Monthly Kharcha');
  kharchaSheet.columns = [
    { width: 14 },
    { width: 26 },
    { width: 32 },
    { width: 14 },
    { width: 14 },
    { width: 16 },
  ];
  const kHeader = kharchaSheet.addRow(['Date', 'Category', 'Description', 'Paid By', 'Mode', 'Amount (₹)']);
  styleHeaderRow(kHeader, 'FFB45309');
  for (const exp of expenses) {
    const row = kharchaSheet.addRow([
      exp.expense_date,
      exp.category,
      exp.description || '',
      (exp.paid_by || 'driver') === 'owner' ? 'Owner' : 'Driver',
      exp.payment_mode,
      exp.amount,
    ]);
    formatCurrencyCells(row, [6]);
  }
  if (expenses.length > 0) {
    const lastK = expenses.length + 1;
    const totK = kharchaSheet.addRow([
      'TOTAL',
      '',
      `${expenses.length} expense(s)`,
      '',
      '',
      { formula: `SUM(F2:F${lastK})`, result: totals.total_kharcha },
    ]);
    totK.font = { bold: true };
    formatCurrencyCells(totK, [6]);
  }

  // Sheet 5: Hissab & Collections
  const hissabSheet = workbook.addWorksheet('Hissab & Collections');
  hissabSheet.columns = [
    { width: 14 },
    { width: 24 },
    { width: 15 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 15 },
    { width: 14 },
    { width: 14 },
    { width: 15 },
    { width: 24 },
  ];
  const hSummaryTitle = hissabSheet.addRow(['Driver Hissab & Carry-Forward Baki Summary']);
  hSummaryTitle.font = { bold: true, size: 12 };
  const hRows = [
    ['Previous Month Opening Baki', totals.opening_baki ?? 0],
    ['This Month Driver Net Collection', totals.current_month_driver_net ?? 0],
    ['Total Due from Driver', totals.total_due_from_driver ?? 0],
    ['Received Cash', totals.received_cash ?? 0],
    ['Received UPI / Bank', totals.received_upi ?? 0],
    ['Closing Baki (Carry Forward)', totals.closing_baki ?? 0],
  ];
  for (const hr of hRows) {
    const r = hissabSheet.addRow(hr);
    formatCurrencyCells(r, [2]);
    if (hr[0].includes('Closing') || hr[0].includes('Total Due')) r.font = { bold: true };
  }
  hissabSheet.addRow([]);

  const hHeader = hissabSheet.addRow([
    'Hissab Date',
    'Period',
    'Prev Baki',
    'Total hua',
    'Extra Kharcha',
    'Dated UPI/Cash',
    'Total hua bachat',
    'Khoraki',
    'Paid on Hissab',
    'Left (Baki)',
    'Notes',
  ]);
  styleHeaderRow(hHeader, 'FF0F766E');
  for (const h of summary.hissabs || []) {
    const totalHua = round2(toNumber(h.bhada_total, 0) - toNumber(h.tel_total, 0) - toNumber(h.maal_total, 0));
    const bachatSub =
      h.bachat_subtotal !== undefined && h.bachat_subtotal !== null && h.bachat_subtotal !== 0
        ? toNumber(h.bachat_subtotal, 0)
        : round2(totalHua + toNumber(h.opening_baki, 0) - toNumber(h.kharcha_total, 0) - toNumber(h.pre_paid_total, 0));
    const row = hissabSheet.addRow([
      h.hissab_date,
      `${h.from_date} to ${h.to_date}`,
      h.opening_baki,
      totalHua,
      h.kharcha_total,
      h.pre_paid_total || 0,
      bachatSub,
      h.driver_wage_deducted,
      round2(toNumber(h.paid_cash, 0) + toNumber(h.paid_upi, 0)),
      h.closing_baki,
      h.notes || '',
    ]);
    formatCurrencyCells(row, [3, 4, 5, 6, 7, 8, 9, 10]);
  }

  const collections = summary.driver_collections || [];
  if (collections.length > 0) {
    hissabSheet.addRow([]);
    const cHeader = hissabSheet.addRow(['Collection Date', 'Mode', 'Amount (₹)', 'Note']);
    styleHeaderRow(cHeader, 'FF1D4ED8');
    for (const c of collections) {
      const row = hissabSheet.addRow([c.collection_date, c.payment_mode, c.amount, c.note || '']);
      formatCurrencyCells(row, [3]);
    }
  }

  return workbook;
}

function escapeCsvCell(val) {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Build a CSV string containing the monthly trips and financial summary footer.
 */
export function buildTripsCsv(summary) {
  const lines = [];
  lines.push(
    ['Date', 'Trip', 'Place', 'Bhada', 'Tel (₹)', 'Tel (Liters)', 'KM', 'Mileage', 'Bachat', 'Maal ka price', 'Notes']
      .map(escapeCsvCell)
      .join(','),
  );

  for (const t of summary.trips) {
    lines.push(
      [
        t.trip_date,
        t.trip_count,
        t.place,
        t.bhada,
        t.effective_tel_amount,
        t.effective_tel_liters,
        t.km,
        t.mileage ?? '',
        t.bachat,
        t.maal_price,
        t.notes || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  const { totals } = summary;
  lines.push('');
  lines.push(['SUMMARY', summary.truck?.name || '', summary.month_key].map(escapeCsvCell).join(','));
  lines.push(['Total Trips', totals.total_trips].map(escapeCsvCell).join(','));
  lines.push(['Total KM', totals.total_km].map(escapeCsvCell).join(','));
  lines.push(['Average Mileage (KM/L)', totals.average_mileage ?? ''].map(escapeCsvCell).join(','));
  lines.push(['Total Bhada', totals.total_bhada].map(escapeCsvCell).join(','));
  lines.push(['Total Tel', totals.total_tel_amount].map(escapeCsvCell).join(','));
  lines.push(['Total Maal ka Price', totals.total_maal_price].map(escapeCsvCell).join(','));
  lines.push(['Trip Bachat', totals.trip_bachat].map(escapeCsvCell).join(','));
  lines.push(['Driver Wages', totals.driver_wages].map(escapeCsvCell).join(','));
  lines.push(['Monthly Kharcha', totals.total_kharcha].map(escapeCsvCell).join(','));
  lines.push(['Net Monthly Profit', totals.net_profit].map(escapeCsvCell).join(','));

  return lines.join('\r\n');
}

function parseCellDate(rawValue, defaultMonthKey) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return null;
  }

  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    const y = rawValue.getUTCFullYear();
    const m = String(rawValue.getUTCMonth() + 1).padStart(2, '0');
    const d = String(rawValue.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  const str = String(rawValue).trim();
  if (!str) return null;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }

  // DD-MMM or DD-MMM-YYYY (e.g. 02-Dec)
  const dMon = str.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})(?:[-\s](\d{2,4}))?$/);
  if (dMon) {
    const day = dMon[1].padStart(2, '0');
    const monthNum = MONTH_ABBR[dMon[2].slice(0, 3).toLowerCase()];
    if (monthNum) {
      const defaultYear = toMonthKey(defaultMonthKey).slice(0, 4);
      const year = dMon[3]
        ? dMon[3].length === 2
          ? `20${dMon[3]}`
          : dMon[3]
        : defaultYear;
      return `${year}-${monthNum}-${day}`;
    }
  }

  return null;
}

function parseCsvLines(text) {
  const rows = [];
  let row = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(current.trim());
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }
  if (current !== '' || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
  }
  return rows;
}

function resolveColumnMap(headers) {
  const map = {};
  headers.forEach((raw, idx) => {
    const norm = String(raw || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    if (!norm) return;
    if (norm === 'date' || norm === 'tripdate') map.date = idx;
    else if (norm === 'trip' || norm === 'trips' || norm === 'tripcount') map.trip = idx;
    else if (norm === 'place' || norm === 'destination' || norm === 'route') map.place = idx;
    else if (norm === 'bhada' || norm === 'fare' || norm === 'freight') map.bhada = idx;
    else if (norm === 'tell' || norm === 'telliters' || norm === 'liters' || norm === 'litre' || norm === 'dieselliters') {
      map.tel_liters = idx;
    } else if (norm === 'tel' || norm === 'telrs' || norm === 'fuel' || norm === 'diesel') {
      if (map.tel_amount === undefined) map.tel_amount = idx;
    } else if (norm === 'km' || norm === 'kms' || norm === 'distance') map.km = idx;
    else if (norm.includes('maal')) map.maal_price = idx;
    else if (norm === 'notes' || norm === 'note' || norm === 'remarks') map.notes = idx;
  });
  return map;
}

function unwrapExcelValue(val) {
  if (val && typeof val === 'object' && !(val instanceof Date)) {
    if ('result' in val) return val.result;
    if ('text' in val) return val.text;
  }
  return val;
}

/**
 * Parse uploaded .xlsx or .csv buffer into normalized trip rows.
 * Carries forward blank dates for multi-trip days (matching user's Excel sheet).
 */
export async function parseTripsImport({
  buffer,
  filename = '',
  defaultMonthKey,
  defaultMaalPrice = 0,
}) {
  let rawRows = [];
  const lower = filename.toLowerCase();

  if (lower.endsWith('.csv')) {
    const csvText =
      typeof buffer === 'string' ? buffer : new TextDecoder('utf-8').decode(buffer);
    rawRows = parseCsvLines(csvText);
  } else {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet =
      workbook.getWorksheet('Daily Trips') || workbook.worksheets[0];
    if (!sheet) {
      return [];
    }
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values.slice(1).map(unwrapExcelValue);
      if (values.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) {
        rawRows.push(values);
      }
    });
  }

  if (rawRows.length === 0) return [];

  const headerIdx = rawRows.findIndex((r) =>
    r.some((cell) => String(cell || '').toLowerCase().includes('place')),
  );
  if (headerIdx === -1) {
    throw new Error('Could not find a header row containing a "Place" column.');
  }

  const colMap = resolveColumnMap(rawRows[headerIdx]);
  if (colMap.place === undefined) {
    throw new Error('A "Place" column is required to import trips.');
  }

  const fallbackMonth = toMonthKey(defaultMonthKey);
  let lastDate = `${fallbackMonth}-01`;
  const parsed = [];

  for (let i = headerIdx + 1; i < rawRows.length; i += 1) {
    const row = rawRows[i];
    const firstCell = String(row[0] ?? '').trim().toLowerCase();
    if (firstCell === 'total' || firstCell === 'summary') break;

    const place = String(row[colMap.place] ?? '').trim();
    if (!place) continue;

    const rowDate =
      colMap.date !== undefined
        ? parseCellDate(row[colMap.date], fallbackMonth)
        : null;
    if (rowDate) {
      lastDate = rowDate;
    }

    const tripCount =
      colMap.trip !== undefined
        ? Math.max(1, Math.round(toNumber(row[colMap.trip], 1)))
        : 1;
    const bhada = colMap.bhada !== undefined ? Math.max(0, round2(toNumber(row[colMap.bhada], 0))) : 0;
    const telAmount =
      colMap.tel_amount !== undefined ? Math.max(0, round2(toNumber(row[colMap.tel_amount], 0))) : 0;
    const telLiters =
      colMap.tel_liters !== undefined ? Math.max(0, round2(toNumber(row[colMap.tel_liters], 0))) : 0;
    const km = colMap.km !== undefined ? Math.max(0, round2(toNumber(row[colMap.km], 0))) : 0;
    const maalPrice =
      colMap.maal_price !== undefined
        ? Math.max(0, round2(toNumber(row[colMap.maal_price], 0)))
        : Math.max(0, round2(toNumber(defaultMaalPrice, 0)));
    const notes = colMap.notes !== undefined ? String(row[colMap.notes] ?? '').trim() : '';

    parsed.push({
      trip_date: lastDate,
      month_key: toMonthKey(lastDate),
      trip_count: tripCount,
      place,
      bhada,
      bhada_pending: bhada <= 0 ? 1 : 0,
      tel_amount: telAmount,
      tel_liters: telLiters,
      km,
      maal_price: maalPrice,
      notes,
    });
  }

  return parsed;
}
