import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  HardDrive,
  LogOut,
  RefreshCw,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  IS_STATIC_MODE,
  addFamilyMemberEmail,
  api,
  copyCloudToLocalLaptopSqlite,
  pushLocalDataToCloud,
  removeFamilyMemberEmail,
  resolveSyncConflict,
  sendPasswordResetCloud,
  signInWithEmailCloud,
  signInWithGoogleCloud,
  signOutCloud,
  signUpWithEmailCloud,
  switchActiveLedger,
} from '../api/client';

function friendlyAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/popup-closed-by-user') return 'Google sign-in window was closed.';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Switch to "Sign In" instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network unavailable. Check internet connection and try again.';
  }
  return err?.message || 'Authentication failed.';
}

export function CloudSyncModal({ syncState, onClose, onNotify, onDataChanged }) {
  const [authMode, setAuthMode] = useState('signin'); // 'signin' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [familyEmail, setFamilyEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmUploadOverwrite, setConfirmUploadOverwrite] = useState(false);

  const user = syncState.user;
  const meta = syncState.activeLedgerMeta;
  const isOwner = Boolean(user && meta && meta.ownerUid === user.uid);
  const conflict = syncState.status === 'conflict' ? syncState.pendingConflict : null;

  async function handleGoogleLogin() {
    setBusy(true);
    try {
      await signInWithGoogleCloud();
      onNotify('Signed in with Google! Syncing your ledger...', 'success');
    } catch (err) {
      onNotify(friendlyAuthError(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailSubmit(e) {
    e.preventDefault();
    if (!email.trim() || !password) {
      onNotify('Enter both email and password.', 'error');
      return;
    }
    setBusy(true);
    try {
      if (authMode === 'signup') {
        await signUpWithEmailCloud(email, password);
        onNotify('Account created & synced to Firebase Cloud!', 'success');
      } else {
        await signInWithEmailCloud(email, password);
        onNotify('Signed in! Loading your synced ledger...', 'success');
      }
      setPassword('');
    } catch (err) {
      onNotify(friendlyAuthError(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotPassword() {
    if (!email.trim()) {
      onNotify('Type your email address above first, then click Forgot Password.', 'error');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetCloud(email);
      onNotify(`Password reset link sent to ${email.trim()}.`, 'success');
    } catch (err) {
      onNotify(friendlyAuthError(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleResolve(choice) {
    setBusy(true);
    try {
      await resolveSyncConflict(choice);
      onNotify(
        choice === 'upload-local'
          ? 'Uploaded this device’s data to Cloud!'
          : 'Loaded synced Cloud ledger!',
        'success',
      );
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddFamily(e) {
    e.preventDefault();
    if (!familyEmail.trim()) return;
    setBusy(true);
    try {
      await addFamilyMemberEmail(familyEmail);
      onNotify(`Shared ledger with ${familyEmail.trim()}. They can sign in with Google anytime!`, 'success');
      setFamilyEmail('');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFamily(addr) {
    setBusy(true);
    try {
      await removeFamilyMemberEmail(addr);
      onNotify(`Removed ${addr}.`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyToSqlite() {
    setBusy(true);
    try {
      await copyCloudToLocalLaptopSqlite();
      onNotify('Saved a mirror copy of your Cloud data to laptop SQLite!', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handlePushLocalOverwrite() {
    setBusy(true);
    try {
      await pushLocalDataToCloud();
      setConfirmUploadOverwrite(false);
      onNotify('Uploaded local device data to Cloud!', 'success');
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    try {
      await signOutCloud();
      onNotify('Signed out. Switched back to device-only storage.', 'success');
      onClose();
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4 no-print">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <Cloud className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Phone &amp; Laptop Cloud Sync
              </h2>
              <p className="text-[11px] text-slate-500">
                Powered by Firebase Cloud Firestore · Live + Offline Sync
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close Cloud Sync"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {syncState.error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              {syncState.error}
            </div>
          )}

          {!user ? (
            <>
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-900">
                Sign in with the <strong>same account</strong> on your laptop, your phone, and your
                parents&apos; phones. Every trip, kharcha, and 10-day Hissab syncs automatically
                within a second.
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleLogin}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                  G
                </span>
                Continue with Google (1-Tap)
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Or use family Email &amp; Password
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`rounded-md py-1.5 transition ${
                    authMode === 'signin' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`rounded-md py-1.5 transition ${
                    authMode === 'signup' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Create New Account
                </button>
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-700">Email</span>
                  <input
                    type="email"
                    required
                    placeholder="e.g. myfamily@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-700">Password</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </label>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={busy}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {busy ? 'Please wait...' : authMode === 'signup' ? 'Create & Sync' : 'Sign In & Sync'}
                  </button>
                </div>
              </form>
            </>
          ) : conflict ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-amber-950">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="text-xs leading-relaxed">
                  <div className="font-bold">Both Cloud and This Device Have Entries</div>
                  <p className="mt-1">
                    Choose which copy should be active on <strong>{user.email}</strong>. Nothing on
                    your local device is deleted if you choose Cloud.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                  <div className="font-bold text-teal-900">Cloud Account</div>
                  <div className="mt-1.5 space-y-0.5 text-teal-800">
                    <div>Trucks: {conflict.cloudCounts.trucks}</div>
                    <div>Trips: {conflict.cloudCounts.trips}</div>
                    <div>Expenses: {conflict.cloudCounts.expenses}</div>
                    <div>Hissabs: {conflict.cloudCounts.hissabs}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="font-bold text-slate-900">This Device (Local)</div>
                  <div className="mt-1.5 space-y-0.5 text-slate-700">
                    <div>Trucks: {conflict.localCounts.trucks}</div>
                    <div>Trips: {conflict.localCounts.trips}</div>
                    <div>Expenses: {conflict.localCounts.expenses}</div>
                    <div>Hissabs: {conflict.localCounts.hissabs}</div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleResolve('use-cloud')}
                  className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  Use Cloud Data (Recommended)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleResolve('upload-local')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Upload This Device&apos;s Data to Cloud (Replaces Cloud)
                </button>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
                  syncState.status === 'offline'
                    ? 'border-amber-200 bg-amber-50'
                    : 'border-emerald-200 bg-emerald-50/70'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {syncState.status === 'offline' ? (
                    <CloudOff className="h-5 w-5 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  )}
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {syncState.status === 'offline'
                        ? 'Offline · Saved locally (will sync automatically)'
                        : 'Cloud Sync Active Across All Devices'}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      Signed in as <strong>{user.email}</strong>
                    </div>
                  </div>
                </div>
                {syncState.status === 'connecting' && (
                  <RefreshCw className="h-4 w-4 animate-spin text-teal-600" />
                )}
              </div>

              {syncState.accessibleLedgers.length > 1 && (
                <div className="rounded-xl border border-slate-200 p-3.5">
                  <div className="mb-1.5 text-xs font-semibold text-slate-700">
                    Active Synced Khata
                  </div>
                  <select
                    value={syncState.activeLedgerId || ''}
                    disabled={busy}
                    onChange={(e) => switchActiveLedger(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                  >
                    {syncState.accessibleLedgers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.ownerUid === user.uid
                          ? `My Ledger (${l.ownerEmail || user.email})`
                          : `Shared Family Ledger (${l.ownerEmail})`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Family Sharing */}
              <div className="rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Users className="h-3.5 w-3.5 text-teal-700" />
                  Share With Family / Parents&apos; Google Accounts
                </div>
                {isOwner ? (
                  <>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Add your parent&apos;s or partner&apos;s Gmail so even if they tap Google
                      Sign-In with their own phone, they open this exact same truck ledger.
                    </p>
                    <form onSubmit={handleAddFamily} className="mt-2.5 flex gap-2">
                      <input
                        type="email"
                        placeholder="parent@gmail.com"
                        value={familyEmail}
                        onChange={(e) => setFamilyEmail(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy || !familyEmail.trim()}
                        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                      >
                        Add
                      </button>
                    </form>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {(meta?.allowedEmails || []).map((addr) => {
                        const isSelf = addr === (meta?.ownerEmail || '').toLowerCase();
                        return (
                          <span
                            key={addr}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-700"
                          >
                            {addr}
                            {isSelf ? (
                              <span className="text-[10px] font-semibold text-teal-700">(Owner)</span>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRemoveFamily(addr)}
                                className="ml-0.5 text-slate-400 hover:text-rose-600"
                                title="Remove access"
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className="mt-1 text-xs text-slate-600">
                    Connected to shared ledger owned by <strong>{meta?.ownerEmail}</strong>.
                  </p>
                )}
              </div>

              {/* Device Backup & Sync Actions */}
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs font-bold text-slate-800">Backup &amp; Device Tools</div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      api.downloadBackupJson().catch((err) => onNotify(err.message, 'error'))
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download JSON Backup
                  </button>

                  {!IS_STATIC_MODE && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCopyToSqlite}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <HardDrive className="h-3.5 w-3.5" />
                      Save Cloud Copy to Laptop SQLite
                    </button>
                  )}

                  {!confirmUploadOverwrite ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmUploadOverwrite(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload {IS_STATIC_MODE ? 'Browser' : 'Laptop SQLite'} Data to Cloud
                    </button>
                  ) : (
                    <div className="flex w-full items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs">
                      <span className="font-medium text-amber-900">
                        Overwrite Cloud with local device data?
                      </span>
                      <span className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={handlePushLocalOverwrite}
                          disabled={busy}
                          className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
                        >
                          Yes, Upload
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUploadOverwrite(false)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-700"
                        >
                          Cancel
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out (Device-Only Mode)
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Done
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
