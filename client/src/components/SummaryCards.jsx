import {
  ArrowRight,
  Fuel,
  Gauge,
  HandCoins,
  IndianRupee,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { formatINR, formatNum } from '../utils/format';

export function SummaryCards({ summary, onOpenHissab }) {
  if (!summary) return null;
  const { totals, driver } = summary;
  const isProfit = totals.net_profit >= 0;
  const hasBaki = totals.closing_baki > 0.01;

  return (
    <section className="space-y-3 pt-2 no-print" aria-label="Monthly Summary and Deductions">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-700">
          Monthly Summary (Profit, Salary, Kharcha &amp; Driver Baki)
        </h2>
      </div>

      {/* 5 Clear Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {/* Final Net Profit */}
        <div
          className={`col-span-2 rounded-xl border bg-white p-4 shadow-xs sm:col-span-1 ${
            isProfit ? 'border-emerald-300' : 'border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Final Profit
            </span>
            <span
              className={`rounded-lg p-1.5 ${
                isProfit ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
              }`}
            >
              {isProfit ? (
                <TrendingUp className="h-4 w-4" />
              ) : (
                <TrendingDown className="h-4 w-4" />
              )}
            </span>
          </div>
          <div
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              isProfit ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatINR(totals.net_profit)}
          </div>
          <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
            Trip Bachat: <span className="font-semibold">{formatINR(totals.trip_bachat)}</span>
          </div>
        </div>

        {/* Total Bhada */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Total Bhada
            </span>
            <span className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatINR(totals.total_bhada)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 tabular-nums">
            <span>
              {totals.total_trips} trip{totals.total_trips === 1 ? '' : 's'} ·{' '}
              {formatNum(totals.total_km)} km
            </span>
            {totals.pending_bhada_count > 0 && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">
                {totals.pending_bhada_count} pending
              </span>
            )}
          </div>
        </div>

        {/* Fuel & Mileage */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Fuel (Tel)
            </span>
            <span className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <Fuel className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatINR(totals.total_tel_amount)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600 tabular-nums">
            <Gauge className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {totals.average_mileage !== null
                ? `${formatNum(totals.average_mileage)} km/L`
                : 'No mileage yet'}
            </span>
          </div>
        </div>

        {/* Salary + Kharcha */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
              Salary &amp; Kharcha
            </span>
            <span className="rounded-lg bg-violet-50 p-1.5 text-violet-600">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatINR(totals.driver_wages + totals.total_kharcha)}
          </div>
          <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
            {driver.driver_name ? `${driver.driver_name}: ` : 'Salary '}
            {formatINR(totals.driver_wages)} · Kharcha {formatINR(totals.total_kharcha)}
          </div>
        </div>

        {/* Driver Baki Balance */}
        <button
          type="button"
          onClick={onOpenHissab}
          className={`group rounded-xl border p-4 text-left shadow-xs transition ${
            hasBaki
              ? 'border-amber-300 bg-amber-50/80 hover:bg-amber-100/70'
              : 'border-teal-200 bg-teal-50/60 hover:bg-teal-50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Driver Baki Due
            </span>
            <span
              className={`rounded-lg p-1.5 ${
                hasBaki ? 'bg-amber-200/70 text-amber-800' : 'bg-teal-100 text-teal-700'
              }`}
            >
              <HandCoins className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              hasBaki ? 'text-amber-900' : 'text-teal-800'
            }`}
          >
            {formatINR(totals.closing_baki)}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs text-slate-700 tabular-nums">
            <span>Received: {formatINR(totals.received_total)}</span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-500 transition group-hover:translate-x-0.5" />
          </div>
        </button>
      </div>

      {/* Plain-English Hissab Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-xs tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <strong>Last Month Baki:</strong> {formatINR(totals.opening_baki)}
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong>Bhada:</strong> {formatINR(totals.total_bhada)}
          </span>
          <span className="text-slate-400">−</span>
          <span>Tel {formatINR(totals.total_tel_amount)}</span>
          <span className="text-slate-400">−</span>
          <span>Maal {formatINR(totals.total_maal_price)}</span>
          <span className="text-slate-400">−</span>
          <span>Kharcha {formatINR(totals.driver_paid_kharcha)}</span>
          <span className="text-slate-400">−</span>
          <span>Salary {formatINR(totals.driver_wages)}</span>
          <span className="text-slate-400">=</span>
          <strong className="text-slate-900">Due: {formatINR(totals.total_due_from_driver)}</strong>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-md bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
            Cash: {formatINR(totals.received_cash)}
          </span>
          <span className="rounded-md bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-800">
            UPI: {formatINR(totals.received_upi)}
          </span>
        </div>
      </div>
    </section>
  );
}
