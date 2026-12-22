import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  FileText,
  HandCoins,
  ListChecks,
  RefreshCw,
  Settings,
  Truck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { IS_STATIC_MODE, api, getSyncState, subscribeSyncState } from './api/client';
import { CloudSyncModal } from './components/CloudSyncModal';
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
    title: 'Daily Trips Sheet',
    shortLabel: 'Trips',
    subtitle: 'Enter daily trips just like Excel. Tap Bhada anytime later to fill it in.',
  },
  hissab: {
    title: '10-Day Driver Hissab',
    shortLabel: 'Hissab',
    subtitle: 'Deduct Tel, Maal, Kharcha & Salary, then record Cash or UPI received from driver.',
  },
  driver: {
    title: 'Driver Salary & Daily Khoraki',
    shortLabel: 'Salary',
    subtitle: 'Set driver monthly salary, daily khoraki (₹/day), and money already given.',
  },
  kharcha: {
    title: 'Monthly Kharcha',
    shortLabel: 'Kharcha',
    subtitle: 'Write truck expenses like repairs, tyre, toll, insurance, or EMI.',
  },
  reports: {
    title: 'Monthly Reports',
    shortLabel: 'Reports',
    subtitle: 'Print PDF, download Excel, or open saved reports from any month.',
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
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [syncState, setSyncState] = useState(() => getSyncState());
  const [toast, setToast] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);

  useEffect(() => subscribeSyncState(setSyncState), []);

  useEffect(() => {
    if (syncState.status === 'conflict') {
      setShowSyncModal(true);
    }
  }, [syncState.status]);

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    function handleBeforeInstall(e) {
      e.preventDefault();
      setInstallPrompt(e);
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  async function handleInstallApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      setInstallPrompt(null);
      notify('App installed on your device.', 'success');
    }
  }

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
        if (data?.truck) {
          setTrucks((prev) =>
            prev.map((t) => (t.id === data.truck.id ? data.truck : t)),
          );
        }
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
      const chosenId = await loadBootstrap(id);
      if (chosenId) {
        await loadSummary(chosenId, monthKey);
      }
    },
    [activeTruckId, monthKey, loadBootstrap, loadSummary],
  );

  const lastRevisionRef = useRef(0);
  useEffect(() => {
    if (syncState.dataRevision > lastRevisionRef.current) {
      lastRevisionRef.current = syncState.dataRevision;
      refreshAll();
    }
  }, [syncState.dataRevision, refreshAll]);

  const totals = summary?.totals;
  const activeTruck = summary?.truck || trucks.find((t) => t.id === activeTruckId);
  const availableMonths = summary?.available_months || [];

  const navItems = [
    {
      id: 'trips',
      label: 'Daily Trips Sheet',
      shortLabel: 'Trips',
      icon: ListChecks,
      mobileDot: totals?.pending_bhada_count > 0 ? totals.pending_bhada_count : null,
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
      label: '10-Day Hissab',
      shortLabel: 'Hissab',
      icon: HandCoins,
      mobileDot: totals && totals.closing_baki > 0.01 ? '•' : null,
      badge: totals && Math.abs(totals.closing_baki) > 0.01 ? formatINR(totals.closing_baki) : null,
      badgeTone:
        totals?.closing_baki > 0.01
          ? 'bg-amber-400/20 text-amber-300'
          : 'bg-emerald-400/20 text-emerald-300',
    },
    {
      id: 'driver',
      label: 'Driver Salary',
      shortLabel: 'Salary',
      icon: UserCheck,
      mobileDot: null,
      badge: totals && totals.driver_wages > 0 ? formatINR(totals.driver_wages) : null,
      badgeTone: 'bg-slate-800 text-slate-300',
    },
    {
      id: 'kharcha',
      label: 'Monthly Kharcha',
      shortLabel: 'Kharcha',
      icon: Wallet,
      mobileDot: null,
      badge: totals && totals.total_kharcha > 0 ? formatINR(totals.total_kharcha) : null,
      badgeTone: 'bg-slate-800 text-slate-300',
    },
    {
      id: 'reports',
      label: 'Monthly Reports',
      shortLabel: 'Reports',
      icon: FileText,
      mobileDot: null,
      badge: null,
      badgeTone: '',
    },
  ];

  const activeHeader = TAB_TITLES[activeTab] || TAB_TITLES.trips;

  return (
    <div className="min-h-screen bg-slate-100/80 text-slate-900">
      {/* Desktop Fixed Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block no-print">
        <div className="flex h-full flex-col justify-between bg-slate-950 text-slate-100">
          <div>
            {/* Brand */}
            <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm">
                  <Truck className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-base font-bold tracking-tight text-white">
                    My Truck Khata
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {syncState.status === 'synced'
                      ? 'Cloud Synced (Live)'
                      : syncState.status === 'offline'
                      ? 'Offline · Queued for Sync'
                      : IS_STATIC_MODE
                      ? 'Saved on This Device'
                      : 'Saved on This Computer'}
                  </div>
                </div>
              </div>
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
                    onClick={() => setActiveTab(item.id)}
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

          <div className="space-y-2 p-3">
            <button
              type="button"
              onClick={() => setShowSyncModal(true)}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                syncState.status === 'synced'
                  ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/60'
                  : syncState.status === 'offline' || syncState.status === 'conflict'
                  ? 'border-amber-700/60 bg-amber-950/60 text-amber-300 hover:bg-amber-900/60'
                  : 'border-slate-800 bg-slate-900 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                {syncState.status === 'offline' ? (
                  <CloudOff className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Cloud className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {syncState.status === 'synced'
                    ? syncState.user?.email || 'Cloud Synced'
                    : syncState.status === 'offline'
                    ? 'Offline · Saved'
                    : syncState.status === 'conflict'
                    ? 'Resolve Cloud Sync'
                    : 'Sync Phone & Laptop'}
                </span>
              </span>
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  syncState.status === 'synced'
                    ? 'bg-emerald-400'
                    : syncState.status === 'offline' || syncState.status === 'conflict'
                    ? 'bg-amber-400'
                    : 'bg-slate-500'
                }`}
              />
            </button>

            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallApp}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-teal-500"
              >
                <Download className="h-3.5 w-3.5" />
                Install Mobile / Desktop App
              </button>
            )}

            {totals && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3.5 text-xs tabular-nums">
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
                        totals.net_profit >= 0
                          ? 'font-semibold text-emerald-400'
                          : 'font-semibold text-rose-400'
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
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="print-layout-main lg:pl-64">
        {/* Mobile App Header (< lg) */}
        <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-white shadow-sm safe-top lg:hidden no-print">
          <div className="px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-500 to-emerald-600 text-white">
                  <Truck className="h-4 w-4" />
                </div>
                <select
                  aria-label="Mobile Select Truck"
                  value={activeTruckId || ''}
                  onChange={(e) => setActiveTruckId(Number(e.target.value))}
                  className="min-w-0 flex-1 truncate rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-sm font-semibold text-white focus:border-teal-500 focus:outline-none"
                >
                  {trucks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.registration_no ? ` (${t.registration_no})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSyncModal(true)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                    syncState.status === 'conflict'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : syncState.status === 'synced'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : syncState.status === 'offline'
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 bg-slate-900 text-slate-200'
                  }`}
                  aria-label="Cloud Sync"
                >
                  {syncState.status === 'offline' ? (
                    <CloudOff className="h-3.5 w-3.5" />
                  ) : syncState.status === 'connecting' ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {syncState.status === 'synced'
                      ? 'Synced'
                      : syncState.status === 'offline'
                      ? 'Offline'
                      : syncState.status === 'conflict'
                      ? 'Sync?'
                      : 'Sync'}
                  </span>
                </button>
                {installPrompt && (
                  <button
                    type="button"
                    onClick={handleInstallApp}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Install
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTruckModal(true)}
                  className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:text-white"
                  aria-label="Manage trucks and backup"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => setMonthKey((m) => shiftMonth(m, -1))}
                  className="rounded p-1.5 text-slate-300 active:bg-slate-800"
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <input
                  aria-label="Mobile Select Month"
                  type="month"
                  value={monthKey}
                  onChange={(e) => e.target.value && setMonthKey(e.target.value)}
                  className="bg-transparent px-1.5 py-0.5 text-xs font-semibold text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setMonthKey((m) => shiftMonth(m, 1))}
                  className="rounded p-1.5 text-slate-300 active:bg-slate-800"
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs tabular-nums">
                <span className="font-medium text-slate-400">{activeHeader.shortLabel}</span>
                {totals && (
                  <span
                    className={`rounded-md px-2 py-1 font-semibold ${
                      totals.closing_baki > 0.01
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    Baki: {formatINR(totals.closing_baki)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Desktop Context Header (lg+) */}
        <header className="sticky top-0 z-20 hidden border-b border-slate-200/90 bg-white/95 backdrop-blur lg:block no-print">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                {activeHeader.title}
              </h1>
              <p className="text-xs text-slate-500">{activeHeader.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                onClick={() => setShowSyncModal(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-2xs transition ${
                  syncState.status === 'conflict'
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : syncState.status === 'synced'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : syncState.status === 'offline'
                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                }`}
              >
                {syncState.status === 'offline' ? (
                  <CloudOff className="h-3.5 w-3.5" />
                ) : syncState.status === 'connecting' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Cloud className="h-3.5 w-3.5" />
                )}
                {syncState.status === 'synced'
                  ? `Synced · ${(syncState.user?.email || '').split('@')[0]}`
                  : syncState.status === 'offline'
                  ? 'Offline (Will Sync)'
                  : syncState.status === 'conflict'
                  ? 'Resolve Sync'
                  : syncState.status === 'connecting'
                  ? 'Syncing...'
                  : 'Sync Phone & Laptop'}
              </button>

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
        <main className="mx-auto max-w-7xl space-y-4 px-3.5 pt-3.5 pb-24 sm:space-y-5 sm:px-6 sm:pt-5 lg:pb-8">
          {loading && !summary ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 shadow-xs">
              Loading monthly truck ledger...
            </div>
          ) : (
            <>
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

              {activeTab !== 'reports' && (
                <SummaryCards
                  summary={summary}
                  onOpenHissab={() => setActiveTab('hissab')}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation (< lg) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur safe-bottom lg:hidden no-print"
      >
        <div className="grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition ${
                  active ? 'text-teal-700' : 'text-slate-500 active:text-slate-900'
                }`}
              >
                <div className="relative">
                  <Icon className={`h-5 w-5 ${active ? 'stroke-[2.25]' : ''}`} />
                  {item.mobileDot !== null && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
                      {item.mobileDot}
                    </span>
                  )}
                </div>
                <span className={active ? 'font-semibold' : ''}>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast Notification (positioned cleanly above mobile bottom nav) */}
      {toast && (
        <div className="fixed right-4 bottom-20 left-4 z-50 flex justify-center sm:left-auto sm:right-5 lg:bottom-5 no-print">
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

      {showSyncModal && (
        <CloudSyncModal
          syncState={syncState}
          onClose={() => setShowSyncModal(false)}
          onNotify={notify}
          onDataChanged={() => refreshAll()}
        />
      )}
    </div>
  );
}
