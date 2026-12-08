export type BackupRow = Record<string, string | number | null>;

export type BackupDataset = {
  version: 1;
  exportedAt: string;
  settings: BackupRow[];
  hotels: BackupRow[];
  sources: BackupRow[];
  source_tiers: BackupRow[];
  bookings: BackupRow[];
  payments: BackupRow[];
  commission_snapshots: BackupRow[];
  change_log: BackupRow[];
};

type BackupTable = Exclude<keyof BackupDataset, 'version' | 'exportedAt'>;

const rowKeys: Record<BackupTable, string[]> = {
  settings: ['key'],
  hotels: ['id'],
  sources: ['id'],
  source_tiers: ['id'],
  bookings: ['id'],
  payments: ['id'],
  commission_snapshots: ['source_id', 'month_key'],
  change_log: ['id'],
};

const timestampColumns: Record<BackupTable, string> = {
  settings: 'updated_at',
  hotels: 'updated_at',
  sources: 'updated_at',
  source_tiers: 'updated_at',
  bookings: 'updated_at',
  payments: 'updated_at',
  commission_snapshots: 'closed_at',
  change_log: 'changed_at',
};

function rowIdentity(table: BackupTable, row: BackupRow): string {
  return rowKeys[table].map((column) => String(row[column] ?? '')).join('\u0000');
}

function rowTimestamp(table: BackupTable, row: BackupRow): string {
  const value = row[timestampColumns[table]];
  return typeof value === 'string' ? value : '';
}

function mergeRows(table: BackupTable, current: BackupRow[], incoming: BackupRow[]): BackupRow[] {
  const rows = new Map<string, BackupRow>();
  for (const row of current) rows.set(rowIdentity(table, row), row);
  for (const row of incoming) {
    const key = rowIdentity(table, row);
    const existing = rows.get(key);
    if (!existing || rowTimestamp(table, row) >= rowTimestamp(table, existing)) rows.set(key, row);
  }
  return [...rows.values()];
}

export function mergeBackupDatasets(current: BackupDataset, incoming: BackupDataset): BackupDataset {
  const merged: BackupDataset = {
    version: 1,
    exportedAt: incoming.exportedAt >= current.exportedAt ? incoming.exportedAt : current.exportedAt,
    settings: mergeRows('settings', current.settings, incoming.settings),
    hotels: mergeRows('hotels', current.hotels, incoming.hotels),
    sources: mergeRows('sources', current.sources, incoming.sources),
    source_tiers: mergeRows('source_tiers', current.source_tiers, incoming.source_tiers),
    bookings: mergeRows('bookings', current.bookings, incoming.bookings),
    payments: mergeRows('payments', current.payments, incoming.payments),
    commission_snapshots: mergeRows('commission_snapshots', current.commission_snapshots, incoming.commission_snapshots),
    change_log: mergeRows('change_log', current.change_log, incoming.change_log),
  };

  const deletedTiers = new Map<string, string>();
  for (const change of merged.change_log) {
    if (change.entity !== 'source_tier' || change.op !== 'delete') continue;
    const id = String(change.entity_id ?? '');
    const timestamp = rowTimestamp('change_log', change);
    if (timestamp > (deletedTiers.get(id) ?? '')) deletedTiers.set(id, timestamp);
  }
  merged.source_tiers = merged.source_tiers.filter((tier) => {
    const deletedAt = deletedTiers.get(String(tier.id ?? ''));
    return !deletedAt || rowTimestamp('source_tiers', tier) > deletedAt;
  });
  return merged;
}
