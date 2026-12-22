import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_DIESEL_RATE } from './calculations.js';

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS trucks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  registration_no TEXT DEFAULT '',
  default_driver_name TEXT DEFAULT '',
  default_diesel_rate REAL NOT NULL DEFAULT 95,
  default_maal_price REAL NOT NULL DEFAULT 0,
  default_daily_khoraki REAL NOT NULL DEFAULT 0,
  opening_baki_amount REAL NOT NULL DEFAULT 0,
  opening_baki_month TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  trip_date TEXT NOT NULL,
  month_key TEXT NOT NULL,
  trip_count INTEGER NOT NULL DEFAULT 1,
  place TEXT NOT NULL,
  bhada REAL NOT NULL DEFAULT 0,
  bhada_pending INTEGER NOT NULL DEFAULT 0,
  tel_amount REAL NOT NULL DEFAULT 0,
  tel_liters REAL NOT NULL DEFAULT 0,
  km REAL NOT NULL DEFAULT 0,
  maal_price REAL NOT NULL DEFAULT 0,
  hissab_id INTEGER DEFAULT NULL,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trips_truck_month
  ON trips(truck_id, month_key, trip_date, id);

CREATE TABLE IF NOT EXISTS driver_monthly_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  driver_name TEXT DEFAULT '',
  base_salary REAL NOT NULL DEFAULT 0,
  daily_khoraki REAL NOT NULL DEFAULT 0,
  khoraki_days REAL NOT NULL DEFAULT 0,
  per_trip_bata REAL NOT NULL DEFAULT 0,
  commission_pct REAL NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(truck_id, month_key)
);

CREATE TABLE IF NOT EXISTS driver_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  payment_date TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_driver_payments_truck_month
  ON driver_payments(truck_id, month_key, payment_date, id);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  expense_date TEXT NOT NULL,
  month_key TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  paid_by TEXT NOT NULL DEFAULT 'driver',
  hissab_id INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_expenses_truck_month
  ON expenses(truck_id, month_key, expense_date, id);

CREATE TABLE IF NOT EXISTS hissabs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  hissab_date TEXT NOT NULL,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  opening_baki REAL NOT NULL DEFAULT 0,
  bhada_total REAL NOT NULL DEFAULT 0,
  tel_total REAL NOT NULL DEFAULT 0,
  maal_total REAL NOT NULL DEFAULT 0,
  kharcha_total REAL NOT NULL DEFAULT 0,
  pre_paid_total REAL NOT NULL DEFAULT 0,
  bachat_subtotal REAL NOT NULL DEFAULT 0,
  driver_wage_deducted REAL NOT NULL DEFAULT 0,
  net_profit_due REAL NOT NULL DEFAULT 0,
  paid_cash REAL NOT NULL DEFAULT 0,
  paid_upi REAL NOT NULL DEFAULT 0,
  closing_baki REAL NOT NULL DEFAULT 0,
  items_json TEXT DEFAULT '[]',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_hissabs_truck_month
  ON hissabs(truck_id, month_key, hissab_date, id);

CREATE TABLE IF NOT EXISTS driver_collections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  collection_date TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL DEFAULT 'UPI',
  hissab_id INTEGER DEFAULT NULL,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_driver_collections_truck_month
  ON driver_collections(truck_id, month_key, collection_date, id);

CREATE TABLE IF NOT EXISTS saved_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id INTEGER NOT NULL REFERENCES trucks(id) ON DELETE CASCADE,
  month_key TEXT NOT NULL,
  title TEXT NOT NULL,
  report_type TEXT NOT NULL DEFAULT 'monthly',
  from_month TEXT DEFAULT '',
  to_month TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  net_profit REAL NOT NULL DEFAULT 0,
  total_bhada REAL NOT NULL DEFAULT 0,
  total_trips INTEGER NOT NULL DEFAULT 0,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_saved_reports_truck_month
  ON saved_reports(truck_id, month_key, created_at DESC);
`;

function ensureColumn(db, tableName, columnName, alterSql) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!cols.some((col) => col.name === columnName)) {
    db.exec(alterSql);
  }
}

function applyMigrations(db) {
  ensureColumn(
    db,
    'trips',
    'bhada_pending',
    'ALTER TABLE trips ADD COLUMN bhada_pending INTEGER NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'trips',
    'hissab_id',
    'ALTER TABLE trips ADD COLUMN hissab_id INTEGER DEFAULT NULL;',
  );
  ensureColumn(
    db,
    'expenses',
    'paid_by',
    "ALTER TABLE expenses ADD COLUMN paid_by TEXT NOT NULL DEFAULT 'driver';",
  );
  ensureColumn(
    db,
    'expenses',
    'hissab_id',
    'ALTER TABLE expenses ADD COLUMN hissab_id INTEGER DEFAULT NULL;',
  );
  ensureColumn(
    db,
    'driver_collections',
    'hissab_id',
    'ALTER TABLE driver_collections ADD COLUMN hissab_id INTEGER DEFAULT NULL;',
  );
  ensureColumn(
    db,
    'hissabs',
    'pre_paid_total',
    'ALTER TABLE hissabs ADD COLUMN pre_paid_total REAL NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'hissabs',
    'bachat_subtotal',
    'ALTER TABLE hissabs ADD COLUMN bachat_subtotal REAL NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'hissabs',
    'items_json',
    "ALTER TABLE hissabs ADD COLUMN items_json TEXT DEFAULT '[]';",
  );
  ensureColumn(
    db,
    'trucks',
    'default_daily_khoraki',
    'ALTER TABLE trucks ADD COLUMN default_daily_khoraki REAL NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'driver_monthly_configs',
    'daily_khoraki',
    'ALTER TABLE driver_monthly_configs ADD COLUMN daily_khoraki REAL NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'driver_monthly_configs',
    'khoraki_days',
    'ALTER TABLE driver_monthly_configs ADD COLUMN khoraki_days REAL NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'trucks',
    'opening_baki_amount',
    'ALTER TABLE trucks ADD COLUMN opening_baki_amount REAL NOT NULL DEFAULT 0;',
  );
  ensureColumn(
    db,
    'trucks',
    'opening_baki_month',
    "ALTER TABLE trucks ADD COLUMN opening_baki_month TEXT NOT NULL DEFAULT '';",
  );
}

/**
 * Initialize SQLite database, create tables, run migrations, and seed a starter truck if empty.
 */
export function initDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec(SCHEMA_SQL);
  applyMigrations(db);

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM trucks').get();
  if (!countRow || countRow.cnt === 0) {
    db.prepare(
      `INSERT INTO trucks (name, registration_no, default_driver_name, default_diesel_rate, default_maal_price)
       VALUES (?, ?, ?, ?, ?)`,
    ).run('My Truck', '', '', DEFAULT_DIESEL_RATE, 0);
  }

  return db;
}
