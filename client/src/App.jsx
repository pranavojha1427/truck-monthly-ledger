import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  HandCoins,
  ListChecks,
  Menu,
  Settings,
  Truck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { IS_STATIC_MODE, api } from './api/client';
import { DriverTab } from './components/DriverTab';
import { HissabTab } from './components/HissabTab';
import { KharchaTab } from './components/KharchaTab';
import { ReportsTab } from './components/ReportsTab';
import { SummaryCards } from './components/SummaryCards';
import { TripsTab } from './components/TripsTab';
import { TruckModal } from './components/TruckModal';
import { formatINR, formatMonthLabel, getCurrentMonthKey } from './utils/format';

function shiftMonth(monthKey, delta) {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${d.getFullYear()}-${m}`;
}

const TAB_TITLES = {
  trips: {
    title: 'Trip Ledger',
    subtitle: 'Log daily trips, fill pending Bhada later, and track mileage & Bachat',
  },
  hissab: {
    title: 'Hissab & Settlements',
    subtitle: 'Settle 10-day trips with driver, collect Cash/UPI, and carry forward Baki',
  },
  driver: {
    title: 'Driver Wages',
    subtitle: 'Manage fixed monthly salary, per-trip bata, advances, and Hissab deductions',
  },
  kharcha: {
    title: 'Monthly Kharcha',
    subtitle: 'Track repairs, tyres, toll, permits, and separate Driver vs Owner payments',
  },
  reports: {
    title: 'Reports & Saved Archive',
    subtitle: 'View every month’s saved report, lock snapshots, print PDF, or export Excel',
  },
};

export default function App() {
  const [meta, setMeta] = useState({
    categories: [],
    payment_modes: ['Cash', 'UPI', 'Bank Transfer', 'Card'],
  });
  const [trucks, setTrucks] = useState([]);
  const [activeTruckId, setActiveTruckId] = useState(null);
  const [monthKey, setMonthKey] = useState(() => getCurrentMonthKey());
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('trips');
  const [showTruckModal, setShowTruckModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadBootstrap = useCallback(async (preferredTruckId) => {
    const [metaRes, trucksRes] = await Promise.all([api.getMeta(), api.getTrucks()]);
    setMeta(metaRes);
    setTrucks(trucksRes.trucks);
    const chosenId =
      preferredTruckId && trucksRes.trucks.some((t) => t.id === preferredTruckId)
        ? preferredTruckId
        : trucksRes.trucks[0]?.id || null;
    setActiveTruckId(chosenId);
    return chosenId;
  }, []);

  const loadSummary = useCallback(
    async (truckId, month) => {
      if (!truckId) return;
      setLoading(true);
      try {
        const data = await api.getSummary(truckId, month);
        setSummary(data);
      } catch (err) {
        notify(err.message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    loadBootstrap().catch((err) => {
      notify(err.message, 'error');
      setLoading(false);
    });
  }, [loadBootstrap, notify]);

  useEffect(() => {
    if (activeTruckId) {
      loadSummary(activeTruckId, monthKey);
    }
  }, [activeTruckId, monthKey, loadSummary]);

  const refreshAll = useCallback(
    async (preferredTruckId) => {
      const id = preferredTruckId || activeTruckId;
      await loadBootstrap(id);
      if (id) {
        await loadSummary(id, monthKey);
      }
    },
    [activeTruckId, monthKey, loadBootstrap, loadSummary],
  );

  const totals = summary?.totals;
  const activeTruck = summary?.truck || trucks.find((t) => t.id === activeTruckId);
  const availableMonths = summary?.available_months || [];

  const navItems = [
    {
      id: 'trips',
      label: 'Trip Ledger',
      icon: ListChecks,
      badge:
        totals?.pending_bhada_count > 0
          ? `${totals.pending_bhada_count} pending`
          : totals
          ? `${totals.total_trips}`
          : null,
      badgeTone:
        totals?.pending_bhada_count > 0
          ? 'bg-amber-400/20 text-amber-300'
          : 'bg-slate-800 text-slate-300',
    },
    {
      id: 'hissab',
      label: 'Hissab & Settlements',
      icon: HandCoins,
      badge: totals && Math.abs(totals.closing_baki) > 0.01 ? formatINR(totals.closing_baki) : null,
      badgeTone:
        totals?.closing_baki > 0.01
          ? 'bg-amber-400/20 text-amber-300'
          : 'bg-emerald-400/20 text-emerald-300',
    },
    {
      id: 'driver',
      label: 'Driver Wages',
      icon: UserCheck,
      badge: totals && totals.driver_wages > 0 ? formatINR(totals.driver_wages) : null,
      badgeTone: 'bg-slate-800 text-slate-300',
    },
    {
      id: 'kharcha',
      label: 'Monthly Kharcha',
      icon: Wallet,
      badge: totals && totals.total_kharcha > 0 ? formatINR(totals.total_kharcha) : null,
      badgeTone: 'bg-slate-800 text-slate-300',
    },
    {
      id: 'reports',
      label: 'Reports & Archive',
      icon: FileText,
      badge: null,
      badgeTone: '',
    },
  ];

  const activeHeader = TAB_TITLES[activeTab] || TAB_TITLES.trips;

  function renderSidebarContent() {
    return (
      <div className="flex h-full flex-col justify-between bg-slate-950 text-slate-100">
        <div>
          {/* Brand */}
          <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm">
                <Truck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-white">
                  FleetLedger
                </div>
                <div className="text-[11px] text-slate-400">
                  {IS_STATIC_MODE ? 'Browser Storage · GitHub Pages' : 'Local SQLite · Hissab & P&L'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Active Truck Card */}
          <div className="border-b border-slate-800/80 px-4 py-3.5">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Active Vehicle
              </span>
              <button
                type="button"
                onClick={() => setShowTruckModal(true)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-400 hover:text-teal-300"
              >
                <Settings className="h-3 w-3" />
                Manage
              </button>
            </div>
            <select
              aria-label="Select Truck"
              value={activeTruckId || ''}
              onChange={(e) => setActiveTruckId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-2 text-sm font-medium text-white focus:border-teal-500 focus:outline-none"
            >
              {trucks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.registration_no ? ` (${t.registration_no})` : ''}
                </option>
              ))}
            </select>
            {activeTruck && (
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                <span>Diesel: ₹{activeTruck.default_diesel_rate}/L</span>
                <span>Maal: {formatINR(activeTruck.default_maal_price)}</span>
              </div>
            )}
          </div>

          {/* Navigation */}
          <nav className="space-y-1 px-3 py-4">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-medium transition ${
                    active
                      ? 'bg-teal-600/20 text-teal-300 ring-1 ring-teal-500/30'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${active ? 'text-teal-400' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${item.badgeTone}`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Month Pulse Card */}
        {totals && (
          <div className="m-3 rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 text-xs tabular-nums">
            <div className="font-semibold text-slate-300">{formatMonthLabel(monthKey)}</div>
            <div className="mt-2 space-y-1.5 text-slate-400">
              <div className="flex justify-between">
                <span>Prev Baki</span>
                <span className="text-slate-200">{formatINR(totals.opening_baki)}</span>
              </div>
              <div className="flex justify-between">
                <span>Truck Net Profit</span>
                <span
                  className={
                    totals.net_profit >= 0 ? 'font-semibold text-emerald-400' : 'font-semibold text-rose-400'
                  }
                >
                  {formatINR(totals.net_profit)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-800 pt-1.5">
                <span>Driver Baki Due</span>
                <span
                  className={
                    totals.closing_baki > 0.01
                      ? 'font-bold text-amber-300'
                      : 'font-bold text-emerald-400'
                  }
                >
                  {formatINR(totals.closing_baki)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100/80 text-slate-900">
      {/* Desktop Fixed Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-full">{renderSidebarContent()}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="print-layout-main lg:pl-64">
        {/* Top Context Header */}
        <header className="sticky top-0 z-20 border-b border-slate-200/90 bg-white/95 backdrop-blur no-print">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  {activeHeader.title}
                </h1>
                <p className="hidden text-xs text-slate-500 sm:block">
                  {activeHeader.subtitle}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Month Navigator */}
              <div className="flex items-center rounded-lg border border-slate-300 bg-white p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setMonthKey((m) => shiftMonth(m, -1))}
                  className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
                  title="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <input
                  aria-label="Select Month"
                  type="month"
                  value={monthKey}
                  onChange={(e) => e.target.value && setMonthKey(e.target.value)}
                  className="px-2 py-0.5 text-sm font-semibold text-slate-800 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setMonthKey((m) => shiftMonth(m, 1))}
                  className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100"
                  title="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {availableMonths.length > 0 && (
                <select
                  aria-label="Jump to recorded month"
                  value=""
                  onChange={(e) => e.target.value && setMonthKey(e.target.value)}
                  className="hidden rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 xl:block"
                >
                  <option value="">Jump to month...</option>
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {formatMonthLabel(m)}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('hissab')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-teal-800"
              >
                <HandCoins className="h-3.5 w-3.5" />
                Take Hissab
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('reports')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
              >
                <FileText className="h-3.5 w-3.5" />
                Reports
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
          {loading && !summary ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 shadow-xs">
              Loading monthly truck ledger...
            </div>
          ) : (
            <>
              {activeTab !== 'reports' && (
                <SummaryCards
                  summary={summary}
                  onOpenHissab={() => setActiveTab('hissab')}
                />
              )}

              {activeTab === 'trips' && (
                <TripsTab
                  summary={summary}
                  monthKey={monthKey}
                  onChanged={() => loadSummary(activeTruckId, monthKey)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'hissab' && (
                <HissabTab
                  summary={summary}
                  monthKey={monthKey}
                  onChanged={() => loadSummary(activeTruckId, monthKey)}
                  onOpenTrips={() => setActiveTab('trips')}
                  onNotify={notify}
                />
              )}

              {activeTab === 'driver' && (
                <DriverTab
                  summary={summary}
                  monthKey={monthKey}
                  paymentModes={meta.payment_modes}
                  onChanged={() => loadSummary(activeTruckId, monthKey)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'kharcha' && (
                <KharchaTab
                  summary={summary}
                  monthKey={monthKey}
                  categories={meta.categories}
                  paymentModes={meta.payment_modes}
                  onChanged={() => loadSummary(activeTruckId, monthKey)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsTab
                  summary={summary}
                  monthKey={monthKey}
                  onSelectMonth={(m) => setMonthKey(m)}
                  onNotify={notify}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 no-print">
          <div
            className={`rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lg ${
              toast.type === 'error' ? 'bg-rose-600' : 'bg-slate-900'
            }`}
          >
            {toast.message}
          </div>
        </div>
      )}

      {showTruckModal && (
        <TruckModal
          trucks={trucks}
          activeTruckId={activeTruckId}
          onSelectTruck={(id) => setActiveTruckId(id)}
          onChanged={refreshAll}
          onClose={() => setShowTruckModal(false)}
          onNotify={notify}
        />
      )}
    </div>
  );
}
