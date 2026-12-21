import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
import { createApp } from './app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT || 3456);
const DB_PATH = process.env.DB_PATH || path.join(rootDir, 'data', 'truck_ledger.db');
const DIST_DIR = path.join(rootDir, 'dist');

const db = initDatabase(DB_PATH);
const app = createApp(db, { distDir: DIST_DIR });

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Truck Monthly Ledger server listening at http://127.0.0.1:${PORT}`);
});
