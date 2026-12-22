import { useRef, useState } from 'react';
import { Download, Plus, Trash2, Truck, Upload, X } from 'lucide-react';
import { IS_STATIC_MODE, api, isCloudSyncActive } from '../api/client';

const EMPTY_TRUCK = {
  name: '',
  registration_no: '',
  default_driver_name: '',
  default_diesel_rate: '95',
  default_maal_price: '0',
  default_daily_khoraki: '0',
  opening_baki_amount: '0',
  opening_baki_month: '',
};

export function TruckModal({ trucks, activeTruckId, onSelectTruck, onChanged, onClose, onNotify }) {
  const [editingTruck, setEditingTruck] = useState(
    () => trucks.find((t) => t.id === activeTruckId) || trucks[0] || null,
  );
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(() =>
    editingTruck
      ? {
          name: editingTruck.name,
          registration_no: editingTruck.registration_no || '',
          default_driver_name: editingTruck.default_driver_name || '',
          default_diesel_rate: String(editingTruck.default_diesel_rate ?? 95),
          default_maal_price: String(editingTruck.default_maal_price ?? 0),
          default_daily_khoraki: String(editingTruck.default_daily_khoraki ?? 0),
          opening_baki_amount: String(editingTruck.opening_baki_amount ?? 0),
          opening_baki_month: editingTruck.opening_baki_month || '',
        }
      : EMPTY_TRUCK,
  );
  const [saving, setSaving] = useState(false);
  const restoreRef = useRef(null);

  function selectToEdit(t) {
    setCreating(false);
    setEditingTruck(t);
    setForm({
      name: t.name,
      registration_no: t.registration_no || '',
      default_driver_name: t.default_driver_name || '',
      default_diesel_rate: String(t.default_diesel_rate ?? 95),
      default_maal_price: String(t.default_maal_price ?? 0),
      default_daily_khoraki: String(t.default_daily_khoraki ?? 0),
      opening_baki_amount: String(t.opening_baki_amount ?? 0),
      opening_baki_month: t.opening_baki_month || '',
    });
  }

  function startCreate() {
    setCreating(true);
    setEditingTruck(null);
    setForm(EMPTY_TRUCK);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) {
      onNotify('Truck name is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        registration_no: form.registration_no.trim(),
        default_driver_name: form.default_driver_name.trim(),
        default_diesel_rate: Number(form.default_diesel_rate) || 0,
        default_maal_price: Number(form.default_maal_price) || 0,
        default_daily_khoraki: Number(form.default_daily_khoraki) || 0,
        opening_baki_amount: Number(form.opening_baki_amount) || 0,
        opening_baki_month: form.opening_baki_month || '',
      };
      if (creating) {
        const res = await api.createTruck(payload);
        onNotify(`Added truck "${res.truck.name}".`, 'success');
        await onChanged(res.truck.id);
      } else if (editingTruck) {
        const res = await api.updateTruck(editingTruck.id, payload);
        onNotify(`Updated "${res.truck.name}".`, 'success');
        await onChanged(res.truck.id);
      }
      onClose();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(truck) {
    if (trucks.length <= 1) {
      onNotify('At least one truck must remain.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.deleteTruck(truck.id);
      const next = trucks.find((t) => t.id !== truck.id);
      onNotify(`Removed "${truck.name}".`, 'success');
      await onChanged(next?.id);
      if (next) {
        selectToEdit(next);
      }
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRestoreFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaving(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await api.restoreBackupJson(parsed);
      onNotify('Backup restored successfully.', 'success');
      await onChanged(parsed.trucks?.[0]?.id);
      onClose();
    } catch (err) {
      onNotify(err.message || 'Invalid backup file.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 no-print">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Truck className="h-5 w-5 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Manage Trucks &amp; Data Backup
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 divide-y divide-slate-200 sm:grid-cols-12 sm:divide-x sm:divide-y-0">
          {/* Truck List & Backup */}
          <div className="flex flex-col justify-between p-4 sm:col-span-5">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Your Trucks ({trucks.length})
                </span>
                <button
                  type="button"
                  onClick={startCreate}
                  className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Truck
                </button>
              </div>
              <div className="space-y-1.5">
                {trucks.map((t) => {
                  const selected = !creating && editingTruck?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${
                        selected
                          ? 'border-teal-600 bg-teal-50/60'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          selectToEdit(t);
                          onSelectTruck(t.id);
                        }}
                        className="flex-1 text-left"
                      >
                        <div className="font-medium text-slate-900">{t.name}</div>
                        <div className="text-xs text-slate-500">
                          {t.registration_no || 'No reg. no'} · ₹{t.default_diesel_rate}/L
                        </div>
                      </button>
                      {trucks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleDelete(t)}
                          className="ml-2 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete truck"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Backup & Restore Box */}
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-800">
                Data Backup (
                {isCloudSyncActive()
                  ? 'Firebase Cloud Sync'
                  : IS_STATIC_MODE
                  ? 'Browser Storage'
                  : 'Local SQLite'}
                )
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Download a JSON backup to save or move your data across devices.
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    api.downloadBackupJson().catch((err) => onNotify(err.message, 'error'))
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  Backup
                </button>
                <input
                  ref={restoreRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={handleRestoreFile}
                />
                <button
                  type="button"
                  onClick={() => restoreRef.current?.click()}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Restore
                </button>
              </div>
            </div>
          </div>

          {/* Edit / Create Form */}
          <form onSubmit={handleSubmit} className="space-y-3 p-5 sm:col-span-7">
            <h3 className="text-sm font-semibold text-slate-900">
              {creating ? 'Add New Truck' : `Edit "${editingTruck?.name}"`}
            </h3>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">
                Truck Name *
              </span>
              <input
                type="text"
                required
                placeholder="e.g. Truck 1 / Ashoka Leyland"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">
                Registration Number
              </span>
              <input
                type="text"
                placeholder="e.g. WB-41-J-1234"
                value={form.registration_no}
                onChange={(e) => setForm({ ...form, registration_no: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-700">
                Default Driver Name
              </span>
              <input
                type="text"
                placeholder="e.g. Ramesh"
                value={form.default_driver_name}
                onChange={(e) =>
                  setForm({ ...form, default_driver_name: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-700">
                  Diesel Rate (₹/L)
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.default_diesel_rate}
                  onChange={(e) =>
                    setForm({ ...form, default_diesel_rate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-700">
                  Default Maal (₹)
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.default_maal_price}
                  onChange={(e) =>
                    setForm({ ...form, default_maal_price: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-700">
                  Daily Khoraki (₹/day)
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="e.g. 300"
                  value={form.default_daily_khoraki}
                  onChange={(e) =>
                    setForm({ ...form, default_daily_khoraki: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-700">
                  Old Leftover Baki (₹)
                </span>
                <input
                  type="number"
                  step="any"
                  placeholder="0"
                  value={form.opening_baki_amount}
                  onChange={(e) =>
                    setForm({ ...form, opening_baki_amount: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm tabular-nums focus:border-teal-600 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-700">
                  Baki Starting Month
                </span>
                <input
                  type="month"
                  value={form.opening_baki_month}
                  onChange={(e) =>
                    setForm({ ...form, opening_baki_month: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {saving ? 'Saving...' : creating ? 'Create Truck' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
