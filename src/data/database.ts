import * as SQLite from 'expo-sqlite';
import * as Crypto from 'expo-crypto';

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;
let schemaRepairPromise: Promise<void> | undefined;

const requiredTables = [
  'settings',
  'hotels',
  'sources',
  'source_tiers',
  'bookings',
  'payments',
  'commission_snapshots',
  'change_log',
] as const;

const defaultSettings: [string, unknown][] = [
  ['agency_name', ''],
  ['revenue_basis', 'invoiced'],
  ['commission_basis', 'margin'],
  ['month_basis', 'arrival'],
  ['payment_methods', ['نقداً', 'تحويل بنكي', 'محفظة إلكترونية']],
  ['default_nights', 1],
  ['default_rooms', 1],
  ['default_source_id', null],
];

const schema = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS hotels (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    contact_name TEXT NOT NULL DEFAULT '',
    contact_phone TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('salesperson','broker','direct')),
    phone TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    base_rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (base_rate_bp BETWEEN 0 AND 10000),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE IF NOT EXISTS source_tiers (
    id TEXT PRIMARY KEY NOT NULL,
    source_id TEXT NOT NULL REFERENCES sources(id),
    min_bookings INTEGER NOT NULL CHECK (min_bookings > 0),
    rate_bp INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    UNIQUE (source_id, min_bookings)
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id TEXT PRIMARY KEY NOT NULL,
    client_name TEXT NOT NULL,
    client_phone TEXT NOT NULL DEFAULT '',
    hotel_id TEXT NOT NULL REFERENCES hotels(id),
    source_id TEXT REFERENCES sources(id),
    arrival_date TEXT NOT NULL,
    nights INTEGER NOT NULL CHECK (nights > 0),
    rooms INTEGER NOT NULL CHECK (rooms > 0),
    guests INTEGER NOT NULL CHECK (guests > 0),
    total_price INTEGER NOT NULL CHECK (total_price > 0),
    hotel_cost INTEGER NOT NULL CHECK (hotel_cost >= 0),
    status TEXT NOT NULL CHECK (status IN ('confirmed','completed','cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('client','hotel','commission')),
    amount INTEGER NOT NULL CHECK (amount > 0),
    pay_date TEXT NOT NULL,
    method TEXT NOT NULL,
    booking_id TEXT REFERENCES bookings(id),
    hotel_id TEXT REFERENCES hotels(id),
    source_id TEXT REFERENCES sources(id),
    month_key TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT,
    CHECK (
      (kind = 'client' AND booking_id IS NOT NULL) OR
      (kind = 'hotel' AND hotel_id IS NOT NULL) OR
      (kind = 'commission' AND source_id IS NOT NULL AND month_key IS NOT NULL)
    )
  );
  CREATE TABLE IF NOT EXISTS commission_snapshots (
    source_id TEXT NOT NULL REFERENCES sources(id),
    month_key TEXT NOT NULL,
    booking_count INTEGER NOT NULL,
    rate_bp INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    closed_at TEXT NOT NULL,
    PRIMARY KEY (source_id, month_key)
  );
  CREATE TABLE IF NOT EXISTS change_log (
    id TEXT PRIMARY KEY NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    op TEXT NOT NULL,
    changed_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_bookings_arrival ON bookings(arrival_date);
  CREATE INDEX IF NOT EXISTS idx_bookings_hotel ON bookings(hotel_id);
  CREATE INDEX IF NOT EXISTS idx_bookings_source ON bookings(source_id);
  CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
  CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_id);
  CREATE INDEX IF NOT EXISTS idx_payments_hotel ON payments(hotel_id);
  CREATE INDEX IF NOT EXISTS idx_payments_source_month ON payments(source_id, month_key);
  CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(pay_date);
  CREATE INDEX IF NOT EXISTS idx_payments_kind ON payments(kind);
`;

const migrations = [
  { version: 1, sql: schema },
  { version: 2, sql: 'ALTER TABLE bookings ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;' },
] as const;

async function seedDefaultSettings(db: SQLite.SQLiteDatabase): Promise<void> {
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const [key, value] of defaultSettings) {
      const result = await db.runAsync(
        'INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)',
        key,
        JSON.stringify(value),
        now,
      );
      if (result.changes > 0) {
        await db.runAsync(
          'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
          Crypto.randomUUID(),
          'settings',
          key,
          'insert',
          now,
        );
      }
    }
  });
}

async function ensureSchema(db: SQLite.SQLiteDatabase): Promise<void> {
  if (schemaRepairPromise) {
    await schemaRepairPromise;
    return;
  }
  const tableRows = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('settings','hotels','sources','source_tiers','bookings','payments','commission_snapshots','change_log')",
  );
  if (schemaRepairPromise) {
    await schemaRepairPromise;
    return;
  }
  const existingTables = new Set(tableRows.map((row) => row.name));
  if (requiredTables.every((table) => existingTables.has(table))) return;

  const repair = (async () => {
    await db.execAsync(schema);
    const bookingColumns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(bookings)');
    if (!bookingColumns.some((column) => column.name === 'archived')) {
      await db.execAsync('ALTER TABLE bookings ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
    }
    await seedDefaultSettings(db);
    const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    if ((versionRow?.user_version ?? 0) < 2) await db.execAsync('PRAGMA user_version = 2');
  })();
  schemaRepairPromise = repair;
  try {
    await repair;
  } finally {
    if (schemaRepairPromise === repair) schemaRepairPromise = undefined;
  }
}

export async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await SQLite.openDatabaseAsync('dalil.db');
      await db.execAsync('PRAGMA foreign_keys = ON');
      await ensureSchema(db);
      const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      let version = versionRow?.user_version ?? 0;
      for (const migration of migrations) {
        if (version >= migration.version) continue;
        await db.withTransactionAsync(async () => {
          await db.execAsync(migration.sql);
          await db.execAsync(`PRAGMA user_version = ${migration.version}`);
        });
        version = migration.version;
      }
      await seedDefaultSettings(db);
      return db;
    })();
  }
  const db = await databasePromise;
  await ensureSchema(db);
  return db;
}
