import {
  createEmptyLedgerData,
  createJsonLedgerStore,
} from './jsonLedgerEngine.js';

const STORAGE_KEY = 'fleetledger_db_v1';

export function loadLocalStorageDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createEmptyLedgerData();
      saveLocalStorageDb(fresh);
      return fresh;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.trucks) || parsed.trucks.length === 0) {
      const fresh = createEmptyLedgerData();
      saveLocalStorageDb(fresh);
      return fresh;
    }
    return {
      ...createEmptyLedgerData(),
      ...parsed,
    };
  } catch {
    return createEmptyLedgerData();
  }
}

export function saveLocalStorageDb(db) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export const localStoreApi = createJsonLedgerStore({
  getDb: loadLocalStorageDb,
  saveChanges: async (db) => {
    saveLocalStorageDb(db);
  },
  storageMode: 'browser',
});
