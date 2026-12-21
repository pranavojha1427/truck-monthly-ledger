import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { FIREBASE_CONFIG } from './firebaseConfig.js';
import {
  LEDGER_TABLES,
  createEmptyLedgerData,
  createJsonLedgerStore,
  hasMeaningfulLedgerData,
  normalizeLedgerSnapshot,
} from './jsonLedgerEngine.js';
import { loadLocalStorageDb } from './localStore.js';

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

const DEVICE_SALT = Math.floor(Math.random() * 9);
let seqCounter = 0;
let lastAllocatedId = 0;

function allocateCloudId() {
  const candidate = Date.now() * 1000 + DEVICE_SALT * 100 + (seqCounter++ % 100);
  lastAllocatedId = candidate > lastAllocatedId ? candidate : lastAllocatedId + 1;
  return lastAllocatedId;
}

function stripUndefined(record) {
  const clean = {};
  for (const [k, v] of Object.entries(record || {})) {
    if (v !== undefined) clean[k] = v;
  }
  return clean;
}

function snapshotSignature(db) {
  if (!db) return '';
  return JSON.stringify({
    t: (db.trucks || []).length,
    tr: (db.trips || []).length,
    ex: (db.expenses || []).length,
    h: (db.hissabs || []).length,
    dc: (db.driver_collections || []).length,
    sr: (db.saved_reports || []).length,
    firstTruck: db.trucks?.[0]?.name || '',
  });
}

function summarizeCounts(db) {
  return {
    trucks: db?.trucks?.length || 0,
    trips: db?.trips?.length || 0,
    expenses: db?.expenses?.length || 0,
    hissabs: db?.hissabs?.length || 0,
  };
}

let app;
let auth;
let firestore;
let googleProvider;

function ensureFirebaseInit() {
  if (app) return { app, auth, firestore, googleProvider };
  app = initializeApp(FIREBASE_CONFIG);
  auth = getAuth(app);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  try {
    firestore = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    firestore = getFirestore(app);
  }
  return { app, auth, firestore, googleProvider };
}

let syncState = {
  initialized: false,
  status: 'local', // 'local' | 'connecting' | 'synced' | 'offline' | 'conflict' | 'error'
  user: null,
  activeLedgerId: null,
  activeLedgerMeta: null,
  accessibleLedgers: [],
  pendingConflict: null,
  dataRevision: 0,
  lastSyncedAt: null,
  error: null,
};

let cloudCache = null;
let unsubListeners = [];
let sessionGeneration = 0;
let suppressRemoteRevisionCount = 0;

const listeners = new Set();

function emitSyncState(patch) {
  syncState = { ...syncState, ...patch };
  for (const cb of listeners) {
    try {
      cb(syncState);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function getSyncState() {
  return syncState;
}

export function subscribeSyncState(cb) {
  listeners.add(cb);
  cb(syncState);
  return () => listeners.delete(cb);
}

export function isCloudSyncActive() {
  return Boolean(
    syncState.user &&
      syncState.activeLedgerId &&
      cloudCache &&
      (syncState.status === 'synced' || syncState.status === 'offline'),
  );
}

function clearFirestoreListeners() {
  for (const unsub of unsubListeners) {
    try {
      unsub();
    } catch {
      // ignore
    }
  }
  unsubListeners = [];
}

async function fetchLocalDeviceSnapshot() {
  if (IS_STATIC_MODE) {
    return loadLocalStorageDb();
  }
  try {
    const res = await fetch('/api/backup');
    if (!res.ok) return createEmptyLedgerData();
    const data = await res.json();
    return normalizeLedgerSnapshot(data);
  } catch {
    return createEmptyLedgerData();
  }
}

async function fetchCloudLedgerSnapshot(ledgerId) {
  const { firestore: db } = ensureFirebaseInit();
  const empty = createEmptyLedgerData();
  const results = await Promise.all(
    LEDGER_TABLES.map(async (table) => {
      const snap = await getDocs(collection(db, 'ledgers', ledgerId, table));
      return [
        table,
        snap.docs
          .map((d) => ({ ...d.data(), id: Number(d.data().id ?? d.id) }))
          .sort((a, b) => Number(a.id) - Number(b.id)),
      ];
    }),
  );
  const out = { ...empty };
  for (const [table, rows] of results) {
    out[table] = rows;
  }
  if (!out.trucks || out.trucks.length === 0) {
    out.trucks = empty.trucks;
  }
  return out;
}

async function commitOpsInBatches(opsList) {
  const { firestore: db } = ensureFirebaseInit();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < opsList.length; i += CHUNK_SIZE) {
    const slice = opsList.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of slice) {
      if (op.type === 'set') {
        batch.set(op.ref, stripUndefined(op.data));
      } else if (op.type === 'delete') {
        batch.delete(op.ref);
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      }
    }
    await batch.commit();
  }
}

async function replaceCloudLedgerContents(ledgerId, snapshot) {
  const { firestore: db } = ensureFirebaseInit();
  const normalized = normalizeLedgerSnapshot(snapshot);
  const ops = [];

  for (const table of LEDGER_TABLES) {
    const colRef = collection(db, 'ledgers', ledgerId, table);
    const existingSnap = await getDocs(colRef);
    const incomingIds = new Set((normalized[table] || []).map((r) => String(r.id)));

    for (const existingDoc of existingSnap.docs) {
      if (!incomingIds.has(existingDoc.id)) {
        ops.push({ type: 'delete', ref: existingDoc.ref });
      }
    }
    for (const record of normalized[table] || []) {
      ops.push({
        type: 'set',
        ref: doc(db, 'ledgers', ledgerId, table, String(record.id)),
        data: record,
      });
    }
  }

  ops.push({
    type: 'update',
    ref: doc(db, 'ledgers', ledgerId),
    data: { updatedAt: new Date().toISOString() },
  });

  await commitOpsInBatches(ops);
  return normalized;
}

async function commitCloudMutation(nextDb, ops) {
  const ledgerId = syncState.activeLedgerId;
  if (!ledgerId) throw new Error('Cloud ledger not connected.');
  const { firestore: db } = ensureFirebaseInit();

  suppressRemoteRevisionCount += 1;
  cloudCache = nextDb;

  try {
    if (ops?.replaceAll) {
      cloudCache = await replaceCloudLedgerContents(ledgerId, ops.replaceAll);
      emitSyncState({
        status: navigator.onLine ? 'synced' : 'offline',
        lastSyncedAt: new Date().toISOString(),
        dataRevision: syncState.dataRevision + 1,
      });
      return;
    }

    const batchOps = [];
    for (const item of ops?.upserts || []) {
      batchOps.push({
        type: 'set',
        ref: doc(db, 'ledgers', ledgerId, item.table, String(item.record.id)),
        data: item.record,
      });
    }
    for (const del of ops?.deletes || []) {
      batchOps.push({
        type: 'delete',
        ref: doc(db, 'ledgers', ledgerId, del.table, String(del.id)),
      });
    }
    if (batchOps.length > 0) {
      batchOps.push({
        type: 'update',
        ref: doc(db, 'ledgers', ledgerId),
        data: { updatedAt: new Date().toISOString() },
      });
      await commitOpsInBatches(batchOps);
      emitSyncState({
        status: navigator.onLine ? 'synced' : 'offline',
        lastSyncedAt: new Date().toISOString(),
      });
    }
  } finally {
    setTimeout(() => {
      suppressRemoteRevisionCount = Math.max(0, suppressRemoteRevisionCount - 1);
    }, 350);
  }
}

export const cloudStoreApi = createJsonLedgerStore({
  getDb: () => cloudCache || createEmptyLedgerData(),
  allocateId: () => allocateCloudId(),
  saveChanges: commitCloudMutation,
  storageMode: 'cloud',
});

async function discoverAccessibleLedgers(user) {
  const { firestore: db } = ensureFirebaseInit();
  const byId = new Map();

  try {
    const ownSnap = await getDoc(doc(db, 'ledgers', user.uid));
    if (ownSnap.exists()) {
      byId.set(ownSnap.id, { id: ownSnap.id, ...ownSnap.data() });
    }
  } catch {
    // ignore
  }

  if (user.email) {
    try {
      const q = query(
        collection(db, 'ledgers'),
        where('allowedEmails', 'array-contains', user.email.toLowerCase()),
      );
      const qSnap = await getDocs(q);
      for (const d of qSnap.docs) {
        byId.set(d.id, { id: d.id, ...d.data() });
      }
    } catch {
      // Unverified email/password user won't query other users' shared ledgers
    }
  }

  return Array.from(byId.values());
}

function attachRealtimeListeners(ledgerId, gen) {
  clearFirestoreListeners();
  const { firestore: db } = ensureFirebaseInit();

  const hydratedTables = new Set();
  const metaUnsub = onSnapshot(
    doc(db, 'ledgers', ledgerId),
    (docSnap) => {
      if (gen !== sessionGeneration) return;
      if (docSnap.exists()) {
        emitSyncState({
          activeLedgerMeta: { id: docSnap.id, ...docSnap.data() },
        });
      }
    },
    (err) => {
      if (gen !== sessionGeneration) return;
      emitSyncState({ error: err.message });
    },
  );
  unsubListeners.push(metaUnsub);

  for (const table of LEDGER_TABLES) {
    const colUnsub = onSnapshot(
      collection(db, 'ledgers', ledgerId, table),
      { includeMetadataChanges: false },
      (colSnap) => {
        if (gen !== sessionGeneration) return;
        const rows = colSnap.docs
          .map((d) => ({ ...d.data(), id: Number(d.data().id ?? d.id) }))
          .sort((a, b) => Number(a.id) - Number(b.id));

        if (!cloudCache) cloudCache = createEmptyLedgerData();
        cloudCache = {
          ...cloudCache,
          [table]: rows,
        };

        const wasInitial = !hydratedTables.has(table);
        hydratedTables.add(table);

        const offline = colSnap.metadata.fromCache && !navigator.onLine;
        const bump = !wasInitial && suppressRemoteRevisionCount === 0;

        emitSyncState({
          status: offline ? 'offline' : 'synced',
          lastSyncedAt: offline ? syncState.lastSyncedAt : new Date().toISOString(),
          ...(bump ? { dataRevision: syncState.dataRevision + 1 } : {}),
        });
      },
      (err) => {
        if (gen !== sessionGeneration) return;
        emitSyncState({ status: 'error', error: err.message });
      },
    );
    unsubListeners.push(colUnsub);
  }
}

async function connectToLedger(user, ledgerId, accessibleLedgers, gen) {
  const { firestore: db } = ensureFirebaseInit();
  if (gen !== sessionGeneration) return;

  localStorage.setItem(`fleetledger_pref_ledger_${user.uid}`, ledgerId);
  const ledgerRef = doc(db, 'ledgers', ledgerId);
  const ledgerSnap = await getDoc(ledgerRef);
  if (gen !== sessionGeneration) return;

  const migrationKey = `fleetledger_migrated_${user.uid}_${ledgerId}`;

  if (!ledgerSnap.exists()) {
    const metaDoc = {
      ownerUid: user.uid,
      ownerEmail: (user.email || '').toLowerCase(),
      name: 'My Truck Khata',
      allowedEmails: user.email ? [user.email.toLowerCase()] : [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ledgerRef, metaDoc);
    const localSnapshot = await fetchLocalDeviceSnapshot();
    const initialSnapshot = hasMeaningfulLedgerData(localSnapshot)
      ? localSnapshot
      : createEmptyLedgerData({ starterId: allocateCloudId() });

    await replaceCloudLedgerContents(ledgerId, initialSnapshot);
    localStorage.setItem(migrationKey, '1');
    cloudCache = normalizeLedgerSnapshot(initialSnapshot);

    const refreshedLedgers = await discoverAccessibleLedgers(user);
    if (gen !== sessionGeneration) return;
    emitSyncState({
      initialized: true,
      status: 'synced',
      activeLedgerId: ledgerId,
      activeLedgerMeta: { id: ledgerId, ...metaDoc },
      accessibleLedgers: refreshedLedgers,
      pendingConflict: null,
      lastSyncedAt: new Date().toISOString(),
      dataRevision: syncState.dataRevision + 1,
    });
    attachRealtimeListeners(ledgerId, gen);
    return;
  }

  const cloudSnapshot = await fetchCloudLedgerSnapshot(ledgerId);
  if (gen !== sessionGeneration) return;

  const cloudHasData = hasMeaningfulLedgerData(cloudSnapshot);
  const alreadyMigrated = Boolean(localStorage.getItem(migrationKey));

  if (!alreadyMigrated) {
    const localSnapshot = await fetchLocalDeviceSnapshot();
    const localHasData = hasMeaningfulLedgerData(localSnapshot);

    if (!cloudHasData && localHasData) {
      cloudCache = await replaceCloudLedgerContents(ledgerId, localSnapshot);
      localStorage.setItem(migrationKey, '1');
    } else if (
      cloudHasData &&
      localHasData &&
      snapshotSignature(cloudSnapshot) !== snapshotSignature(localSnapshot)
    ) {
      cloudCache = cloudSnapshot;
      emitSyncState({
        initialized: true,
        status: 'conflict',
        activeLedgerId: ledgerId,
        activeLedgerMeta: { id: ledgerSnap.id, ...ledgerSnap.data() },
        accessibleLedgers,
        pendingConflict: {
          ledgerId,
          cloudSnapshot,
          localSnapshot,
          cloudCounts: summarizeCounts(cloudSnapshot),
          localCounts: summarizeCounts(localSnapshot),
        },
        error: null,
      });
      return;
    } else {
      cloudCache = cloudSnapshot;
      localStorage.setItem(migrationKey, '1');
    }
  } else {
    cloudCache = cloudSnapshot;
  }

  if (gen !== sessionGeneration) return;
  emitSyncState({
    initialized: true,
    status: navigator.onLine ? 'synced' : 'offline',
    activeLedgerId: ledgerId,
    activeLedgerMeta: { id: ledgerSnap.id, ...ledgerSnap.data() },
    accessibleLedgers,
    pendingConflict: null,
    lastSyncedAt: new Date().toISOString(),
    dataRevision: syncState.dataRevision + 1,
    error: null,
  });
  attachRealtimeListeners(ledgerId, gen);
}

let bootStarted = false;
export function initCloudSync() {
  if (bootStarted) return;
  bootStarted = true;

  const { auth: fbAuth } = ensureFirebaseInit();
  getRedirectResult(fbAuth).catch(() => {});

  window.addEventListener('online', () => {
    if (syncState.user && syncState.activeLedgerId && syncState.status === 'offline') {
      emitSyncState({ status: 'synced' });
    }
  });
  window.addEventListener('offline', () => {
    if (syncState.user && syncState.activeLedgerId && syncState.status === 'synced') {
      emitSyncState({ status: 'offline' });
    }
  });

  onAuthStateChanged(fbAuth, async (user) => {
    sessionGeneration += 1;
    const gen = sessionGeneration;
    clearFirestoreListeners();

    if (!user) {
      cloudCache = null;
      emitSyncState({
        initialized: true,
        status: 'local',
        user: null,
        activeLedgerId: null,
        activeLedgerMeta: null,
        accessibleLedgers: [],
        pendingConflict: null,
        dataRevision: syncState.dataRevision + 1,
        error: null,
      });
      return;
    }

    emitSyncState({
      status: 'connecting',
      user: {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email || 'Account',
        emailVerified: user.emailVerified,
      },
      pendingConflict: null,
      error: null,
    });

    try {
      const ledgers = await discoverAccessibleLedgers(user);
      if (gen !== sessionGeneration) return;

      const prefId = localStorage.getItem(`fleetledger_pref_ledger_${user.uid}`);
      let chosenId = user.uid;
      if (prefId && ledgers.some((l) => l.id === prefId)) {
        chosenId = prefId;
      } else {
        const shared = ledgers.find((l) => l.ownerUid !== user.uid);
        const own = ledgers.find((l) => l.id === user.uid);
        if (shared && !own) {
          chosenId = shared.id;
        }
      }

      await connectToLedger(user, chosenId, ledgers, gen);
    } catch (err) {
      if (gen !== sessionGeneration) return;
      emitSyncState({
        initialized: true,
        status: 'error',
        error: err?.message || 'Failed to connect to Cloud Sync.',
      });
    }
  });
}

export async function signInWithGoogleCloud() {
  const { auth: fbAuth, googleProvider: provider } = ensureFirebaseInit();
  try {
    await signInWithPopup(fbAuth, provider);
  } catch (err) {
    if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/cancelled-popup-request') {
      await signInWithRedirect(fbAuth, provider);
      return;
    }
    throw err;
  }
}

export async function signInWithEmailCloud(email, password) {
  const { auth: fbAuth } = ensureFirebaseInit();
  await signInWithEmailAndPassword(fbAuth, email.trim(), password);
}

export async function signUpWithEmailCloud(email, password) {
  const { auth: fbAuth } = ensureFirebaseInit();
  await createUserWithEmailAndPassword(fbAuth, email.trim(), password);
}

export async function sendPasswordResetCloud(email) {
  const { auth: fbAuth } = ensureFirebaseInit();
  await sendPasswordResetEmail(fbAuth, email.trim());
}

export async function signOutCloud() {
  const { auth: fbAuth } = ensureFirebaseInit();
  clearFirestoreListeners();
  await signOut(fbAuth);
}

export async function resolveSyncConflict(choice) {
  const conflict = syncState.pendingConflict;
  const user = syncState.user;
  if (!conflict || !user) return;
  const gen = sessionGeneration;

  emitSyncState({ status: 'connecting', error: null });
  const migrationKey = `fleetledger_migrated_${user.uid}_${conflict.ledgerId}`;

  if (choice === 'upload-local') {
    cloudCache = await replaceCloudLedgerContents(conflict.ledgerId, conflict.localSnapshot);
  } else {
    cloudCache = normalizeLedgerSnapshot(conflict.cloudSnapshot);
  }
  localStorage.setItem(migrationKey, '1');

  emitSyncState({
    status: navigator.onLine ? 'synced' : 'offline',
    pendingConflict: null,
    lastSyncedAt: new Date().toISOString(),
    dataRevision: syncState.dataRevision + 1,
  });
  attachRealtimeListeners(conflict.ledgerId, gen);
}

export async function pushLocalDataToCloud() {
  const ledgerId = syncState.activeLedgerId;
  if (!ledgerId) throw new Error('Connect to Cloud Sync first.');
  const localSnapshot = await fetchLocalDeviceSnapshot();
  cloudCache = await replaceCloudLedgerContents(ledgerId, localSnapshot);
  emitSyncState({
    status: navigator.onLine ? 'synced' : 'offline',
    lastSyncedAt: new Date().toISOString(),
    dataRevision: syncState.dataRevision + 1,
  });
}

export async function copyCloudToLocalLaptopSqlite() {
  if (IS_STATIC_MODE) {
    throw new Error('Only available on local laptop server.');
  }
  const snapshot = cloudCache || createEmptyLedgerData();
  const res = await fetch('/api/backup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Failed to save local SQLite copy.');
  return data;
}

export async function switchActiveLedger(targetLedgerId) {
  const user = syncState.user;
  if (!user) return;
  sessionGeneration += 1;
  const gen = sessionGeneration;
  clearFirestoreListeners();
  emitSyncState({ status: 'connecting', pendingConflict: null, error: null });
  await connectToLedger(user, targetLedgerId, syncState.accessibleLedgers, gen);
}

export async function addFamilyMemberEmail(email) {
  const ledgerId = syncState.activeLedgerId;
  const meta = syncState.activeLedgerMeta;
  if (!ledgerId || !meta) throw new Error('No active cloud ledger.');
  if (meta.ownerUid !== syncState.user?.uid) {
    throw new Error('Only the ledger owner can add family emails.');
  }
  const cleaned = email.trim().toLowerCase();
  if (!cleaned || !cleaned.includes('@')) {
    throw new Error('Enter a valid Gmail / email address.');
  }
  const current = Array.isArray(meta.allowedEmails) ? meta.allowedEmails : [];
  if (current.includes(cleaned)) return;
  const updated = [...current, cleaned];
  const { firestore: db } = ensureFirebaseInit();
  await updateDoc(doc(db, 'ledgers', ledgerId), {
    allowedEmails: updated,
    updatedAt: new Date().toISOString(),
  });
}

export async function removeFamilyMemberEmail(email) {
  const ledgerId = syncState.activeLedgerId;
  const meta = syncState.activeLedgerMeta;
  if (!ledgerId || !meta) throw new Error('No active cloud ledger.');
  if (meta.ownerUid !== syncState.user?.uid) {
    throw new Error('Only the ledger owner can remove family emails.');
  }
  const cleaned = email.trim().toLowerCase();
  if (cleaned === (meta.ownerEmail || '').toLowerCase()) {
    throw new Error('Cannot remove the owner email.');
  }
  const updated = (meta.allowedEmails || []).filter((e) => e !== cleaned);
  const { firestore: db } = ensureFirebaseInit();
  await updateDoc(doc(db, 'ledgers', ledgerId), {
    allowedEmails: updated,
    updatedAt: new Date().toISOString(),
  });
}
