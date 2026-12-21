import {
  IS_STATIC_MODE,
  cloudStoreApi,
  initCloudSync,
  isCloudSyncActive,
} from './firebaseSync.js';

export {
  IS_STATIC_MODE,
  addFamilyMemberEmail,
  copyCloudToLocalLaptopSqlite,
  getSyncState,
  initCloudSync,
  isCloudSyncActive,
  pushLocalDataToCloud,
  removeFamilyMemberEmail,
  resolveSyncConflict,
  sendPasswordResetCloud,
  signInWithEmailCloud,
  signInWithGoogleCloud,
  signOutCloud,
  signUpWithEmailCloud,
  subscribeSyncState,
  switchActiveLedger,
} from './firebaseSync.js';

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function triggerUrlDownload(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const serverApi = {
  getMeta: () => request('/api/meta'),

  getTrucks: () => request('/api/trucks'),
  createTruck: (payload) =>
    request('/api/trucks', { method: 'POST', body: JSON.stringify(payload) }),
  updateTruck: (id, payload) =>
    request(`/api/trucks/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTruck: (id) =>
    request(`/api/trucks/${id}`, { method: 'DELETE' }),

  getSummary: (truckId, monthKey) =>
    request(`/api/summary?truckId=${encodeURIComponent(truckId)}&month=${encodeURIComponent(monthKey)}`),

  previewHissab: (truckId, monthKey, fromDate, toDate) =>
    request(
      `/api/hissabs/preview?truckId=${encodeURIComponent(truckId)}&month=${encodeURIComponent(monthKey)}&from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`,
    ),
  createHissab: (payload) =>
    request('/api/hissabs', { method: 'POST', body: JSON.stringify(payload) }),
  deleteHissab: (id) =>
    request(`/api/hissabs/${id}`, { method: 'DELETE' }),

  addDriverCollection: (payload) =>
    request('/api/driver-collections', { method: 'POST', body: JSON.stringify(payload) }),
  deleteDriverCollection: (id) =>
    request(`/api/driver-collections/${id}`, { method: 'DELETE' }),

  getMonthlyReportsList: (truckId) =>
    request(`/api/reports/months?truckId=${encodeURIComponent(truckId)}`),

  getRangeReport: (truckId, fromMonth, toMonth) =>
    request(
      `/api/reports/range?truckId=${encodeURIComponent(truckId)}&from=${encodeURIComponent(fromMonth)}&to=${encodeURIComponent(toMonth)}`,
    ),

  getSavedReports: (truckId) =>
    request(`/api/saved-reports?truckId=${encodeURIComponent(truckId)}`),
  getSavedReport: (id) => request(`/api/saved-reports/${id}`),
  saveReportSnapshot: (payload) =>
    request('/api/saved-reports', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSavedReport: (id) =>
    request(`/api/saved-reports/${id}`, { method: 'DELETE' }),

  createTrip: (payload) =>
    request('/api/trips', { method: 'POST', body: JSON.stringify(payload) }),
  updateTrip: (id, payload) =>
    request(`/api/trips/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTrip: (id) =>
    request(`/api/trips/${id}`, { method: 'DELETE' }),
  importTrips: (payload) =>
    request('/api/trips/import', { method: 'POST', body: JSON.stringify(payload) }),

  saveDriverConfig: (payload) =>
    request('/api/driver-config', { method: 'PUT', body: JSON.stringify(payload) }),
  addDriverPayment: (payload) =>
    request('/api/driver-payments', { method: 'POST', body: JSON.stringify(payload) }),
  deleteDriverPayment: (id) =>
    request(`/api/driver-payments/${id}`, { method: 'DELETE' }),

  addExpense: (payload) =>
    request('/api/expenses', { method: 'POST', body: JSON.stringify(payload) }),
  updateExpense: (id, payload) =>
    request(`/api/expenses/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteExpense: (id) =>
    request(`/api/expenses/${id}`, { method: 'DELETE' }),

  downloadMonthlyXlsx: async (truckId, monthKey) => {
    triggerUrlDownload(
      `/api/export/xlsx?truckId=${encodeURIComponent(truckId)}&month=${encodeURIComponent(monthKey)}`,
    );
  },
  downloadMonthlyCsv: async (truckId, monthKey) => {
    triggerUrlDownload(
      `/api/export/csv?truckId=${encodeURIComponent(truckId)}&month=${encodeURIComponent(monthKey)}`,
    );
  },
  downloadSavedReportXlsx: async (id) => {
    triggerUrlDownload(`/api/saved-reports/${id}/export/xlsx`);
  },
  downloadSavedReportCsv: async (id) => {
    triggerUrlDownload(`/api/saved-reports/${id}/export/csv`);
  },
  downloadBackupJson: async () => {
    triggerUrlDownload('/api/backup');
  },
  restoreBackupJson: (data) =>
    request('/api/backup', { method: 'POST', body: JSON.stringify(data) }),
};

let staticModulePromise = null;
async function getStaticApi() {
  if (!staticModulePromise) {
    staticModulePromise = import('./localStore.js').then((m) => m.localStoreApi);
  }
  return staticModulePromise;
}

function makeUnifiedApi() {
  initCloudSync();
  return new Proxy(
    {},
    {
      get(_target, prop) {
        return async (...args) => {
          if (isCloudSyncActive()) {
            return cloudStoreApi[prop](...args);
          }
          if (IS_STATIC_MODE) {
            const store = await getStaticApi();
            return store[prop](...args);
          }
          return serverApi[prop](...args);
        };
      },
    },
  );
}

export const api = makeUnifiedApi();
