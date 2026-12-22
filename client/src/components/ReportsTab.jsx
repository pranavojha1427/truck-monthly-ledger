import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  BookmarkPlus,
  CalendarRange,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { api } from '../api/client';
import {
  formatDateShort,
  formatINR,
  formatMonthLabel,
  formatNum,
  parseUtcTimestamp,
} from '../utils/format';

function MonthlyReportSheet({ summary, monthKey, savedMeta }) {
  const { truck, totals, trips, driver, expenses, kharcha_by_category } = summary;
  const hissabs = summary.hissabs || [];
  const driverCollections = summary.driver_collections || [];
  const isProfit = totals.net_profit >= 0;

  return (
    <div className="print-sheet mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
      {/* Report Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-teal-700">
            {savedMeta ? `Saved Report Snapshot — ${savedMeta.title}` : 'Monthly Truck Statement & Profit Report'}
          </div>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {truck.name}
            {truck.registration_no ? ` (${truck.registration_no})` : ''}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Period: <strong>{formatMonthLabel(monthKey)}</strong> · Driver:{' '}
            <strong>{driver.driver_name || 'Not set'}</strong>
          </p>
          {savedMeta?.notes && (
            <p className="mt-1 text-xs text-slate-500">Note: {savedMeta.notes}</p>
          )}
        </div>
        <div className="text-right text-xs text-slate-500">
          <div>
            {savedMeta
              ? `Saved on ${parseUtcTimestamp(savedMeta.created_at).toLocaleString('en-IN')}`
              : `Generated on ${new Date().toLocaleDateString('en-IN')}`}
          </div>
          <div>Diesel Rate: ₹{truck.default_diesel_rate}/L</div>
          <div>Default Maal Price: {formatINR(truck.default_maal_price)}</div>
        </div>
      </div>

      {/* Financial Statement & Operational Stats */}
      <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 avoid-break">
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">
            Profit & Loss Summary
          </h3>
          <dl className="space-y-2 text-sm tabular-nums">
            <div className="flex justify-between">
              <dt className="text-slate-600">Total Bhada (Gross Revenue)</dt>
              <dd className="font-semibold text-slate-900">{formatINR(totals.total_bhada)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Less: Total Tel (Fuel)</dt>
              <dd className="text-rose-700">− {formatINR(totals.total_tel_amount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Less: Total Maal ka Price</dt>
              <dd className="text-rose-700">− {formatINR(totals.total_maal_price)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold">
              <dt className="text-slate-800">Trip Bachat (Before Wages & Kharcha)</dt>
              <dd>{formatINR(totals.trip_bachat)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Less: Driver Wages</dt>
              <dd className="text-rose-700">− {formatINR(totals.driver_wages)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Less: Monthly Kharcha</dt>
              <dd className="text-rose-700">− {formatINR(totals.total_kharcha)}</dd>
            </div>
            <div
              className={`flex justify-between rounded-md px-2.5 py-2 text-base font-bold ${
                isProfit ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'
              }`}
            >
              <dt>NET MONTHLY PROFIT</dt>
              <dd>{formatINR(totals.net_profit)}</dd>
            </div>
          </dl>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 p-4">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">
              Operations & Driver Settlement
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm tabular-nums">
              <div>
                <dt className="text-xs text-slate-500">Total Trips</dt>
                <dd className="font-semibold text-slate-900">{totals.total_trips}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Total KM Driven</dt>
                <dd className="font-semibold text-slate-900">
                  {formatNum(totals.total_km)} km
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Total Fuel</dt>
                <dd className="font-semibold text-slate-900">
                  {formatNum(totals.total_tel_liters)} L
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Average Mileage</dt>
                <dd className="font-semibold text-slate-900">
                  {totals.average_mileage !== null
                    ? `${formatNum(totals.average_mileage)} km/L`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Driver Advances Paid</dt>
                <dd className="font-semibold text-slate-900">
                  {formatINR(totals.driver_advances_paid)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Driver Balance Payable</dt>
                <dd className="font-semibold text-slate-900">
                  {formatINR(totals.driver_balance_payable)}
                </dd>
              </div>
            </dl>
          </div>

          {kharcha_by_category.length > 0 && (
            <div className="rounded-lg border border-slate-200 p-4">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                Kharcha by Category
              </h3>
              <div className="space-y-1 text-xs tabular-nums">
                {kharcha_by_category.map((c) => (
                  <div key={c.category} className="flex justify-between">
                    <span className="text-slate-700">
                      {c.category} ({c.count})
                    </span>
                    <span className="font-semibold text-slate-900">{formatINR(c.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Daily Trip Table */}
      <div className="mt-6">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
          Daily Trip Ledger ({trips.length} entries)
        </h3>
        <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse border border-slate-300 text-xs tabular-nums">
          <thead>
            <tr className="bg-slate-100 text-slate-700">
              <th className="border border-slate-300 px-2 py-1.5 text-left">Date</th>
              <th className="border border-slate-300 px-2 py-1.5 text-center">Trip</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">Place</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">Bhada</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">Tel (₹)</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">Tel (L)</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">KM</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">Mileage</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">Bachat</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">Maal Price</th>
            </tr>
          </thead>
          <tbody>
            {trips.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="border border-slate-300 px-3 py-4 text-center text-slate-500"
                >
                  No trips recorded in this month.
                </td>
              </tr>
            ) : (
              trips.map((t) => (
                <tr key={t.id}>
                  <td className="border border-slate-300 px-2 py-1">
                    {formatDateShort(t.trip_date)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-center">
                    {t.trip_count}
                  </td>
                  <td className="border border-slate-300 px-2 py-1">{t.place}</td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {t.bhada_pending ? 'Pending' : formatINR(t.bhada)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {formatINR(t.effective_tel_amount)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {t.effective_tel_liters > 0 ? formatNum(t.effective_tel_liters) : '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {t.km > 0 ? formatNum(t.km) : '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {t.mileage !== null ? formatNum(t.mileage) : '—'}
                  </td>
                  <td
                    className={`border border-slate-300 px-2 py-1 text-right font-semibold ${
                      t.bachat < 0 ? 'text-rose-700' : 'text-emerald-800'
                    }`}
                  >
                    {formatINR(t.bachat)}
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {formatINR(t.maal_price)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {trips.length > 0 && (
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td className="border border-slate-300 px-2 py-1.5">TOTAL</td>
                <td className="border border-slate-300 px-2 py-1.5 text-center">
                  {totals.total_trips}
                </td>
                <td className="border border-slate-300 px-2 py-1.5" />
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {formatINR(totals.total_bhada)}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {formatINR(totals.total_tel_amount)}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {formatNum(totals.total_tel_liters)}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {formatNum(totals.total_km)}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {totals.average_mileage !== null ? formatNum(totals.average_mileage) : '—'}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {formatINR(totals.trip_bachat)}
                </td>
                <td className="border border-slate-300 px-2 py-1.5 text-right">
                  {formatINR(totals.total_maal_price)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        </div>
      </div>

      {/* Driver Wages & Kharcha Detail Tables */}
      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 avoid-break">
        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
            Driver Wages & Advances
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-xs tabular-nums">
            <tbody>
              <tr>
                <td className="border border-slate-300 px-2 py-1">Base Monthly Salary</td>
                <td className="border border-slate-300 px-2 py-1 text-right">
                  {formatINR(driver.base_salary)}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-300 px-2 py-1">
                  Daily Khoraki ({driver.khoraki_days || 0}d × {formatINR(driver.daily_khoraki || 0)})
                </td>
                <td className="border border-slate-300 px-2 py-1 text-right">
                  {formatINR(driver.daily_khoraki_total || 0)}
                </td>
              </tr>
              {driver.bata_total > 0 && (
                <tr>
                  <td className="border border-slate-300 px-2 py-1">
                    Other Trip Bata ({totals.total_trips} × {formatINR(driver.per_trip_bata)})
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {formatINR(driver.bata_total)}
                  </td>
                </tr>
              )}
              {driver.hissab_wages_total > 0 && (
                <tr>
                  <td className="border border-slate-300 px-2 py-1">10-Day Hissab Khoraki</td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {formatINR(driver.hissab_wages_total)}
                  </td>
                </tr>
              )}
              <tr>
                <td className="border border-slate-300 px-2 py-1">
                  Commission ({driver.commission_pct}%)
                </td>
                <td className="border border-slate-300 px-2 py-1 text-right">
                  {formatINR(driver.commission_total)}
                </td>
              </tr>
              <tr className="bg-slate-100 font-bold">
                <td className="border border-slate-300 px-2 py-1">Total Driver Wages</td>
                <td className="border border-slate-300 px-2 py-1 text-right">
                  {formatINR(driver.total_wages)}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-300 px-2 py-1">Less: Advances Paid</td>
                <td className="border border-slate-300 px-2 py-1 text-right">
                  {formatINR(driver.total_advances_paid)}
                </td>
              </tr>
              <tr className="font-semibold">
                <td className="border border-slate-300 px-2 py-1">Balance Payable</td>
                <td className="border border-slate-300 px-2 py-1 text-right">
                  {formatINR(driver.balance_payable)}
                </td>
              </tr>
            </tbody>
          </table>
          {driver.payments?.length > 0 && (
            <div className="mt-2 text-[11px] text-slate-600">
              <strong>Payments:</strong>{' '}
              {driver.payments
                .map(
                  (p) =>
                    `${formatDateShort(p.payment_date)}: ${formatINR(p.amount)} (${p.payment_mode})`,
                )
                .join(' · ')}
            </div>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
            Monthly Kharcha Log ({expenses.length})
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-xs tabular-nums">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2 py-1 text-left">Date</th>
                <th className="border border-slate-300 px-2 py-1 text-left">Category / Note</th>
                <th className="border border-slate-300 px-2 py-1 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="border border-slate-300 px-2 py-3 text-center text-slate-500"
                  >
                    No kharcha entries.
                  </td>
                </tr>
              ) : (
                expenses.map((exp) => (
                  <tr key={exp.id}>
                    <td className="border border-slate-300 px-2 py-1">
                      {formatDateShort(exp.expense_date)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">
                      {exp.category}
                      {exp.description ? ` — ${exp.description}` : ''}
                    </td>
                    <td className="border border-slate-300 px-2 py-1 text-right">
                      {formatINR(exp.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {expenses.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 font-bold">
                  <td colSpan={2} className="border border-slate-300 px-2 py-1">
                    Total Kharcha
                  </td>
                  <td className="border border-slate-300 px-2 py-1 text-right">
                    {formatINR(totals.total_kharcha)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

          {/* Signature Footer */}
          <div className="mt-6 avoid-break">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
              Driver Hissab &amp; Carry-Forward Baki Statement
            </h3>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs tabular-nums sm:grid-cols-6">
              <div>
                <div className="text-slate-500">Prev Month Baki</div>
                <div className="font-semibold text-slate-900">{formatINR(totals.opening_baki)}</div>
              </div>
              <div>
                <div className="text-slate-500">Month Driver Net</div>
                <div className="font-semibold text-slate-900">
                  {formatINR(totals.current_month_driver_net)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Total Due</div>
                <div className="font-semibold text-slate-900">
                  {formatINR(totals.total_due_from_driver)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Cash Received</div>
                <div className="font-semibold text-emerald-700">
                  {formatINR(totals.received_cash)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">UPI Received</div>
                <div className="font-semibold text-indigo-700">
                  {formatINR(totals.received_upi)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Closing Baki (Next Month)</div>
                <div
                  className={`font-bold ${
                    totals.closing_baki > 0.01 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {formatINR(totals.closing_baki)}
                </div>
              </div>
            </div>

            {hissabs.length > 0 && (
              <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse border border-slate-300 text-xs tabular-nums">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 px-2 py-1 text-left">Hissab Date</th>
                    <th className="border border-slate-300 px-2 py-1 text-left">Period</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Total hua</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Kharcha + Paid</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Bachat</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Khoraki</th>
                    <th className="border border-slate-300 px-2 py-1 text-right">Left (Baki)</th>
                  </tr>
                </thead>
                <tbody>
                  {hissabs.map((h) => {
                    const totalHua = h.bhada_total - h.tel_total - h.maal_total;
                    const bachatSub =
                      h.bachat_subtotal ||
                      h.opening_baki + totalHua - h.kharcha_total - (h.pre_paid_total || 0);
                    return (
                      <tr key={h.id}>
                        <td className="border border-slate-300 px-2 py-1">
                          {formatDateShort(h.hissab_date)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1">
                          {formatDateShort(h.from_date)} – {formatDateShort(h.to_date)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right">
                          {formatINR(totalHua)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right">
                          {formatINR(h.kharcha_total + (h.pre_paid_total || 0))}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-medium">
                          {formatINR(bachatSub)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right">
                          {formatINR(h.driver_wage_deducted)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 text-right font-semibold">
                          {formatINR(h.closing_baki)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            )}

            {driverCollections.length > 0 && (
              <div className="mt-2 text-[11px] text-slate-600">
                <strong>Direct Collections:</strong>{' '}
                {driverCollections
                  .map(
                    (c) =>
                      `${formatDateShort(c.collection_date)}: ${formatINR(c.amount)} (${c.payment_mode})`,
                  )
                  .join(' · ')}
              </div>
            )}
          </div>

          <div className="mt-10 flex items-end justify-between border-t border-slate-200 pt-6 text-xs text-slate-500 avoid-break">
        <div>Truck Monthly Ledger — Verified Summary</div>
        <div className="flex gap-12">
          <div className="border-t border-slate-400 px-6 pt-1">Driver Signature</div>
          <div className="border-t border-slate-400 px-6 pt-1">Owner Signature</div>
        </div>
      </div>
    </div>
  );
}

function RangeReportSheet({ rangeData, fromMonth, toMonth }) {
  const { truck } = rangeData;
  return (
    <div className="print-sheet mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
      <div className="border-b-2 border-slate-900 pb-4">
        <div className="text-xs font-bold uppercase tracking-wider text-teal-700">
          Multi-Month Truck Performance Summary
        </div>
        <h2 className="mt-1 text-2xl font-bold text-slate-900">
          {truck.name}
          {truck.registration_no ? ` (${truck.registration_no})` : ''}
        </h2>
        <p className="mt-0.5 text-sm text-slate-600">
          Period: <strong>{formatMonthLabel(fromMonth)}</strong> to{' '}
          <strong>{formatMonthLabel(toMonth)}</strong>
        </p>
      </div>

      {rangeData.monthly_breakdown.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-500">
          No records found between {formatMonthLabel(fromMonth)} and{' '}
          {formatMonthLabel(toMonth)}.
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 tabular-nums">
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="text-xs text-slate-500">Total Bhada</div>
              <div className="text-lg font-bold text-slate-900">
                {formatINR(rangeData.grand_totals.total_bhada)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="text-xs text-slate-500">Total Tel + Maal</div>
              <div className="text-lg font-bold text-slate-900">
                {formatINR(
                  rangeData.grand_totals.total_tel_amount +
                    rangeData.grand_totals.total_maal_price,
                )}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="text-xs text-slate-500">Driver Wages</div>
              <div className="text-lg font-bold text-slate-900">
                {formatINR(rangeData.grand_totals.driver_wages)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="text-xs text-slate-500">Total Kharcha</div>
              <div className="text-lg font-bold text-slate-900">
                {formatINR(rangeData.grand_totals.total_kharcha)}
              </div>
            </div>
            <div
              className={`rounded-lg border p-3 ${
                rangeData.grand_totals.net_profit >= 0
                  ? 'border-emerald-200 bg-emerald-50'
                  : 'border-rose-200 bg-rose-50'
              }`}
            >
              <div className="text-xs text-slate-600">Net Profit</div>
              <div
                className={`text-lg font-bold ${
                  rangeData.grand_totals.net_profit >= 0
                    ? 'text-emerald-800'
                    : 'text-rose-800'
                }`}
              >
                {formatINR(rangeData.grand_totals.net_profit)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-xs tabular-nums">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border border-slate-300 px-2 py-2 text-left">Month</th>
                  <th className="border border-slate-300 px-2 py-2 text-center">Trips</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">KM</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Mileage</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Bhada</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Tel</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Maal</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Trip Bachat</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Driver</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Kharcha</th>
                  <th className="border border-slate-300 px-2 py-2 text-right">Net Profit</th>
                </tr>
              </thead>
              <tbody>
                {rangeData.monthly_breakdown.map((m) => (
                  <tr key={m.month_key}>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium">
                      {formatMonthLabel(m.month_key)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">
                      {m.total_trips}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatNum(m.total_km)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {m.average_mileage !== null ? formatNum(m.average_mileage) : '—'}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatINR(m.total_bhada)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatINR(m.total_tel_amount)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatINR(m.total_maal_price)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatINR(m.trip_bachat)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatINR(m.driver_wages)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right">
                      {formatINR(m.total_kharcha)}
                    </td>
                    <td
                      className={`border border-slate-300 px-2 py-1.5 text-right font-bold ${
                        m.net_profit >= 0 ? 'text-emerald-800' : 'text-rose-700'
                      }`}
                    >
                      {formatINR(m.net_profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold">
                  <td className="border border-slate-300 px-2 py-2">GRAND TOTAL</td>
                  <td className="border border-slate-300 px-2 py-2 text-center">
                    {rangeData.grand_totals.total_trips}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatNum(rangeData.grand_totals.total_km)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {rangeData.grand_totals.average_mileage !== null
                      ? formatNum(rangeData.grand_totals.average_mileage)
                      : '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.total_bhada)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.total_tel_amount)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.total_maal_price)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.trip_bachat)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.driver_wages)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.total_kharcha)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right">
                    {formatINR(rangeData.grand_totals.net_profit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function ReportsTab({ summary, monthKey, onSelectMonth, onNotify }) {
  const truck = summary?.truck;
  const [mode, setMode] = useState('monthly'); // 'monthly' | 'range' | 'archive'
  const [fromMonth, setFromMonth] = useState(`${monthKey.slice(0, 4)}-01`);
  const [toMonth, setToMonth] = useState(monthKey);
  const [rangeData, setRangeData] = useState(null);
  const [loadingRange, setLoadingRange] = useState(false);

  const [monthlyHistory, setMonthlyHistory] = useState([]);
  const [savedReports, setSavedReports] = useState([]);
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [viewingSnapshot, setViewingSnapshot] = useState(null);

  const [showSaveBox, setShowSaveBox] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveNotes, setSaveNotes] = useState('');
  const [savingReport, setSavingReport] = useState(false);

  const loadArchive = useCallback(async () => {
    if (!truck?.id) return;
    setLoadingArchive(true);
    try {
      const [monthsRes, savedRes] = await Promise.all([
        api.getMonthlyReportsList(truck.id),
        api.getSavedReports(truck.id),
      ]);
      setMonthlyHistory(monthsRes.months || []);
      setSavedReports(savedRes.reports || []);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoadingArchive(false);
    }
  }, [truck?.id, onNotify]);

  useEffect(() => {
    loadArchive();
  }, [loadArchive, summary?.totals?.net_profit, summary?.totals?.trip_rows]);

  useEffect(() => {
    setToMonth(monthKey);
    if (fromMonth > monthKey) {
      setFromMonth(`${monthKey.slice(0, 4)}-01`);
    }
  }, [monthKey]);

  useEffect(() => {
    if (mode !== 'range' || !truck?.id) return;
    let cancelled = false;
    setLoadingRange(true);
    api
      .getRangeReport(truck.id, fromMonth, toMonth)
      .then((data) => {
        if (!cancelled) setRangeData(data);
      })
      .catch((err) => {
        if (!cancelled) onNotify(err.message, 'error');
      })
      .finally(() => {
        if (!cancelled) setLoadingRange(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, truck?.id, fromMonth, toMonth, onNotify]);

  if (!summary || !truck) return null;

  async function handleSaveSnapshot(e) {
    e.preventDefault();
    setSavingReport(true);
    try {
      const isRange = mode === 'range';
      const res = await api.saveReportSnapshot({
        truck_id: truck.id,
        report_type: isRange ? 'range' : 'monthly',
        month_key: monthKey,
        from_month: isRange ? fromMonth : '',
        to_month: isRange ? toMonth : '',
        title:
          saveTitle.trim() ||
          (isRange
            ? `${formatMonthLabel(fromMonth)} – ${formatMonthLabel(toMonth)} Summary`
            : `${formatMonthLabel(monthKey)} Report`),
        notes: saveNotes.trim(),
      });
      setShowSaveBox(false);
      setSaveTitle('');
      setSaveNotes('');
      onNotify(`Saved "${res.report.title}" permanently.`, 'success');
      await loadArchive();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSavingReport(false);
    }
  }

  async function handleOpenSnapshot(id) {
    try {
      const res = await api.getSavedReport(id);
      setViewingSnapshot(res.report);
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  async function handleDeleteSnapshot(id) {
    try {
      await api.deleteSavedReport(id);
      if (viewingSnapshot?.id === id) {
        setViewingSnapshot(null);
      }
      onNotify('Saved report snapshot deleted.', 'success');
      await loadArchive();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  }

  if (viewingSnapshot) {
    const isSnapRange = viewingSnapshot.report_type === 'range';
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setViewingSnapshot(null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Reports
            </button>
            <div>
              <div className="text-sm font-semibold text-slate-900">
                {viewingSnapshot.title}
              </div>
              <div className="text-xs text-slate-600">
                Saved snapshot · Net Profit {formatINR(viewingSnapshot.net_profit)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isSnapRange && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadSavedReportXlsx(viewingSnapshot.id)
                      .catch((err) => onNotify(err.message, 'error'))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-50"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadSavedReportCsv(viewingSnapshot.id)
                      .catch((err) => onNotify(err.message, 'error'))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  CSV
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-teal-800"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
          </div>
        </div>

        {isSnapRange ? (
          <RangeReportSheet
            rangeData={viewingSnapshot.snapshot}
            fromMonth={viewingSnapshot.from_month}
            toMonth={viewingSnapshot.to_month}
          />
        ) : (
          <MonthlyReportSheet
            summary={viewingSnapshot.snapshot}
            monthKey={viewingSnapshot.month_key}
            savedMeta={viewingSnapshot}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Report Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs no-print">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode('monthly')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              mode === 'monthly'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <FileText className="h-4 w-4" />
            This Month ({formatMonthLabel(monthKey)})
          </button>
          <button
            type="button"
            onClick={() => setMode('range')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              mode === 'range'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <CalendarRange className="h-4 w-4" />
            Compare Months
          </button>
          <button
            type="button"
            onClick={() => setMode('archive')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              mode === 'archive'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Archive className="h-4 w-4" />
            All Saved Months ({monthlyHistory.length + savedReports.length})
          </button>
        </div>

        {mode !== 'archive' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSaveTitle(
                  mode === 'range'
                    ? `${formatMonthLabel(fromMonth)} – ${formatMonthLabel(toMonth)} Summary`
                    : `${formatMonthLabel(monthKey)} Final Report`,
                );
                setShowSaveBox((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3 py-1.5 text-sm font-medium text-teal-800 transition hover:bg-teal-100"
            >
                              <BookmarkPlus className="h-4 w-4" />
              Save a Copy
            </button>
            {mode === 'monthly' && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadMonthlyXlsx(truck.id, monthKey)
                      .catch((err) => onNotify(err.message, 'error'))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Excel (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadMonthlyCsv(truck.id, monthKey)
                      .catch((err) => onNotify(err.message, 'error'))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  CSV
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-teal-800"
            >
              <Printer className="h-4 w-4" />
              Print / Save PDF
            </button>
          </div>
        )}
      </div>

      {/* Save Snapshot Dialog Bar */}
      {showSaveBox && mode !== 'archive' && (
        <form
          onSubmit={handleSaveSnapshot}
          className="flex flex-wrap items-end gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 no-print"
        >
          <label className="min-w-[220px] flex-1">
            <span className="mb-1 block text-xs font-medium text-slate-700">Report Title</span>
            <input
              type="text"
              required
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </label>
          <label className="min-w-[220px] flex-1">
            <span className="mb-1 block text-xs font-medium text-slate-700">
              Notes (Optional)
            </span>
            <input
              type="text"
              placeholder="e.g. Settled with driver Ramesh"
              value={saveNotes}
              onChange={(e) => setSaveNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={savingReport}
              className="rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {savingReport ? 'Saving...' : 'Save Permanently'}
            </button>
            <button
              type="button"
              onClick={() => setShowSaveBox(false)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Multi-Month Filter Controls */}
      {mode === 'range' && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs no-print">
          <label className="flex items-center gap-2 text-sm">
            <span className="font-medium text-slate-700">From:</span>
            <input
              type="month"
              value={fromMonth}
              onChange={(e) => setFromMonth(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="font-medium text-slate-700">To:</span>
            <input
              type="month"
              value={toMonth}
              onChange={(e) => setToMonth(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm"
            />
          </label>
        </div>
      )}

      {mode === 'monthly' && (
        <MonthlyReportSheet summary={summary} monthKey={monthKey} />
      )}

      {mode === 'range' &&
        (loadingRange ? (
          <div className="rounded-xl border border-slate-200 bg-white py-12 text-center text-sm text-slate-500">
            Loading multi-month summary...
          </div>
        ) : rangeData ? (
          <RangeReportSheet rangeData={rangeData} fromMonth={fromMonth} toMonth={toMonth} />
        ) : null)}

      {mode === 'archive' && (
        <div className="space-y-5 no-print">
          {/* Auto-saved Monthly Ledgers across all months */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Every Month&apos;s Report (Always Saved)
                </h2>
                <p className="text-xs text-slate-500">
                  Every month where you added trips, driver wages, or kharcha stays saved in your
                  database automatically. Click any month to view, print PDF, or export to Excel.
                </p>
              </div>
            </div>

            {loadingArchive ? (
              <p className="py-6 text-center text-sm text-slate-500">Loading saved months...</p>
            ) : monthlyHistory.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                No monthly records saved yet for {truck.name}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                      <th className="px-3 py-2">Month</th>
                      <th className="px-3 py-2 text-center">Trips</th>
                      <th className="px-3 py-2 text-right">Bhada</th>
                      <th className="px-3 py-2 text-right">Tel + Maal</th>
                      <th className="px-3 py-2 text-right">Driver Wages</th>
                      <th className="px-3 py-2 text-right">Kharcha</th>
                      <th className="px-3 py-2 text-right">Net Profit</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyHistory.map((m) => (
                      <tr key={m.month_key} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          {formatMonthLabel(m.month_key)}
                          {m.pending_bhada_count > 0 && (
                            <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                              {m.pending_bhada_count} pending
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center">{m.total_trips}</td>
                        <td className="px-3 py-2.5 text-right">{formatINR(m.total_bhada)}</td>
                        <td className="px-3 py-2.5 text-right">
                          {formatINR(m.total_tel_amount + m.total_maal_price)}
                        </td>
                        <td className="px-3 py-2.5 text-right">{formatINR(m.driver_wages)}</td>
                        <td className="px-3 py-2.5 text-right">{formatINR(m.total_kharcha)}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-bold ${
                            m.net_profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {formatINR(m.net_profit)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectMonth(m.month_key);
                                setMode('monthly');
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                api
                                  .downloadMonthlyXlsx(truck.id, m.month_key)
                                  .catch((err) => onNotify(err.message, 'error'))
                              }
                              className="rounded-md border border-emerald-600 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                            >
                              Excel
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Explicit Saved Snapshots */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-3">
              <h2 className="text-base font-semibold text-slate-900">
                Saved Report Snapshots ({savedReports.length})
              </h2>
              <p className="text-xs text-slate-500">
                Locked point-in-time copies created with &quot;Save Snapshot&quot;. These stay
                unchanged even if you edit trips later.
              </p>
            </div>

            {savedReports.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                No snapshots saved yet. Open any Monthly Report or Multi-Month Summary and click
                &quot;Save Snapshot&quot; to archive a locked copy.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                      <th className="px-3 py-2">Title</th>
                      <th className="px-3 py-2">Period</th>
                      <th className="px-3 py-2 text-center">Trips</th>
                      <th className="px-3 py-2 text-right">Total Bhada</th>
                      <th className="px-3 py-2 text-right">Net Profit</th>
                      <th className="px-3 py-2">Saved On</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {savedReports.map((rep) => (
                      <tr key={rep.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">{rep.title}</div>
                          {rep.notes && (
                            <div className="text-xs text-slate-500">{rep.notes}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">
                          {rep.report_type === 'range'
                            ? `${formatMonthLabel(rep.from_month)} – ${formatMonthLabel(rep.to_month)}`
                            : formatMonthLabel(rep.month_key)}
                        </td>
                        <td className="px-3 py-2.5 text-center">{rep.total_trips}</td>
                        <td className="px-3 py-2.5 text-right">{formatINR(rep.total_bhada)}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-bold ${
                            rep.net_profit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {formatINR(rep.net_profit)}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-500">
                          {parseUtcTimestamp(rep.created_at).toLocaleDateString('en-IN')}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenSnapshot(rep.id)}
                              className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-teal-800"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              View
                            </button>
                            {rep.report_type === 'monthly' && (
                              <button
                                type="button"
                                onClick={() =>
                                  api
                                    .downloadSavedReportXlsx(rep.id)
                                    .catch((err) => onNotify(err.message, 'error'))
                                }
                                className="rounded-md border border-emerald-600 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                              >
                                Excel
                              </button>
                            )}
                            <ConfirmDeleteButton
                              onConfirm={() => handleDeleteSnapshot(rep.id)}
                              title="Delete saved copy"
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
