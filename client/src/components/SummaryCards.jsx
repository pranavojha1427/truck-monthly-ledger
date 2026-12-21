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
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Monthly Summary, Deductions &amp; Driver Baki
        </h2>
      </div>
      {/* 5 Executive KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {/* Net Truck Profit */}
        <div
          className={`col-span-2 rounded-xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:col-span-1 sm:p-4 ${
            isProfit ? 'border-emerald-200/90' : 'border-rose-200/90'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Net Truck Profit
            </span>
            <span
              className={`rounded-lg p-1.5 ${
                isProfit
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-rose-50 text-rose-600'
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
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            Trip Bachat: <span className="font-medium text-slate-700">{formatINR(totals.trip_bachat)}</span>
          </div>
        </div>

        {/* Total Bhada */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Bhada
            </span>
            <span className="rounded-lg bg-blue-50 p-1.5 text-blue-600">
              <IndianRupee className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatINR(totals.total_bhada)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
            <span>
              {totals.total_trips} trip{totals.total_trips === 1 ? '' : 's'} ·{' '}
              {formatNum(totals.total_km)} km
            </span>
            {totals.pending_bhada_count > 0 && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                {totals.pending_bhada_count} pending
              </span>
            )}
          </div>
        </div>

        {/* Fuel & Mileage */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 sm:text-xs">
              Fuel &amp; Mileage
            </span>
            <span className="rounded-lg bg-amber-50 p-1.5 text-amber-600">
              <Fuel className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatINR(totals.total_tel_amount)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
            <Gauge className="h-3.5 w-3.5 text-slate-400" />
            <span>
              {totals.average_mileage !== null
                ? `${formatNum(totals.average_mileage)} km/L`
                : 'No mileage'}
              {totals.total_tel_liters > 0
                ? ` · ${formatNum(totals.total_tel_liters)} L`
                : ''}
            </span>
          </div>
        </div>

        {/* Maal + Driver Wages + Kharcha */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Wages &amp; Kharcha
            </span>
            <span className="rounded-lg bg-violet-50 p-1.5 text-violet-600">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {formatINR(totals.driver_wages + totals.total_kharcha)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {driver.driver_name ? `${driver.driver_name}: ` : 'Wages '}
            {formatINR(totals.driver_wages)} · Kharcha {formatINR(totals.total_kharcha)}
          </div>
        </div>

        {/* Driver Hissab / Carry-Forward Baki */}
        <button
          type="button"
          onClick={onOpenHissab}
          className={`group rounded-xl border p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition ${
            hasBaki
              ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50'
              : 'border-teal-200 bg-teal-50/50 hover:bg-teal-50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Driver Baki (Hissab)
            </span>
            <span
              className={`rounded-lg p-1.5 ${
                hasBaki
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-teal-100 text-teal-700'
              }`}
            >
              <HandCoins className="h-4 w-4" />
            </span>
          </div>
          <div
            className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
              hasBaki ? 'text-amber-800' : 'text-teal-800'
            }`}
          >
            {formatINR(totals.closing_baki)}
          </div>
          <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600 tabular-nums">
            <span>
              Recd: {formatINR(totals.received_total)} (Cash + UPI)
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-700" />
          </div>
        </button>
      </div>

      {/* Compact Hissab & Profit Equation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-[0_1px_2px_rgba(15,23,42,0.03)] tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <strong className="text-slate-800">Prev Month Baki:</strong>{' '}
            {formatINR(totals.opening_baki)}
          </span>
          <span className="text-slate-300">|</span>
          <span>
            <strong className="text-slate-800">Bhada:</strong> {formatINR(totals.total_bhada)}
          </span>
          <span className="text-slate-400">−</span>
          <span>Tel {formatINR(totals.total_tel_amount)}</span>
          <span className="text-slate-400">−</span>
          <span>Maal {formatINR(totals.total_maal_price)}</span>
          <span className="text-slate-400">−</span>
          <span>Driver Kharcha {formatINR(totals.driver_paid_kharcha)}</span>
          <span className="text-slate-400">−</span>
          <span>Wages {formatINR(totals.driver_wages)}</span>
          <span className="text-slate-400">=</span>
          <span className="font-semibold text-slate-900">
            Due: {formatINR(totals.total_due_from_driver)}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
            Cash Recd: {formatINR(totals.received_cash)}
          </span>
          <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
            UPI Recd: {formatINR(totals.received_upi)}
          </span>
        </div>
      </div>
    </section>
  );
}
