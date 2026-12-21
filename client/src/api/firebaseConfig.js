export const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyACeGTl19Jay4jr-xxN-TeeaAeGaiZk3-M',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'fleetledger-sync-1427.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'fleetledger-sync-1427',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'fleetledger-sync-1427.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '237934215382',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:237934215382:web:97beba633a8b51b42b0977',
};
