import * as Crypto from 'expo-crypto';

import { validateClientPayment } from '@/src/domain/booking';
import { currentMonthKey, monthBounds } from '@/src/domain/dates';
import { mergeBackupDatasets, type BackupDataset, type BackupRow } from '@/src/domain/sync';
import { initializeDatabase } from './database';

export type BookingRow = {
  id: string;
  client_name: string;
  client_phone: string;
  hotel_id: string;
  hotel_name: string;
  arrival_date: string;
  status: 'confirmed' | 'completed' | 'cancelled';
  archived: number;
  total_price: number;
  hotel_cost: number;
  paid: number;
  balance: number;
};

export type HotelRow = {
  id: string;
  name: string;
  city: string;
  archived: number;
  booking_count: number;
  sales: number;
  remitted: number;
  balance: number;
};

export type HotelDetails = {
  id: string;
  name: string;
  city: string;
  contact_name: string;
  contact_phone: string;
  notes: string;
  archived: number;
};

export type DashboardSummary = {
  month: string;
  revenue: number;
  collected: number;
  hotelPayments: number;
  hotelCost: number;
  commissionDue: number;
  commissionExpense: number;
  profit: number;
  bookingCount: number;
  outstanding: number;
  hotelBalance: number;
  revenueBasis: 'invoiced' | 'collected';
  hotels: HotelRow[];
  recentBookings: BookingRow[];
};

export type NewBooking = {
  clientName: string;
  clientPhone: string;
  hotelId: string;
  sourceId: string | null;
  arrivalDate: string;
  nights: number;
  rooms: number;
  guests: number;
  totalPrice: number;
  hotelCost: number;
  paidNow: number;
  paymentMethod?: string;
  paymentDate?: string;
  notes: string;
};

export type BookingDetails = {
  id: string;
  client_name: string;
  client_phone: string;
  hotel_id: string;
  source_id: string | null;
  arrival_date: string;
  nights: number;
  rooms: number;
  guests: number;
  total_price: number;
  hotel_cost: number;
  status: BookingRow['status'];
  archived: number;
  notes: string;
  paid: number;
};

export type BookingFilters = {
  status?: 'confirmed' | 'completed' | 'cancelled';
  hotelId?: string;
  month?: string;
  archived?: boolean;
  page?: number;
};

export type ReportRows = {
  hotels: { id: string; name: string; bookings: number; sales: number; cost: number; remitted: number; balance: number }[];
  sources: { id: string; name: string; active: number; bookings: number; baseTotal: number; rateBp: number; commission: number; paid: number; due: number }[];
  bookings: {
    id: string;
    clientName: string;
    hotelName: string;
    sourceName: string;
    arrivalDate: string;
    status: BookingRow['status'];
    archived: number;
    totalPrice: number;
    hotelCost: number;
    paid: number;
    balance: number;
  }[];
  payments: {
    id: string;
    date: string;
    kind: 'client' | 'hotel' | 'commission';
    partyName: string;
    method: string;
    amount: number;
    note: string;
  }[];
  commissionClosedAt: string | null;
};

const nowIso = (): string => new Date().toISOString();
const newId = (): string => Crypto.randomUUID();
const newDemoId = (): string => `demo-${newId()}`;

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function loadPaymentMethods(db: Awaited<ReturnType<typeof initializeDatabase>>): Promise<string[]> {
  const row = await db.getFirstAsync<{ value_json: string }>(
    "SELECT value_json FROM settings WHERE key = 'payment_methods'",
  );
  const methods: unknown = row ? JSON.parse(row.value_json) as unknown : null;
  if (!Array.isArray(methods)) throw new Error('إعدادات طرق الدفع غير صالحة.');
  const validMethods = methods
    .filter((method): method is string => typeof method === 'string')
    .map((method) => method.trim())
    .filter(Boolean);
  if (validMethods.length > 0) return [...new Set(validMethods)];
  throw new Error('أضف طريقة دفع واحدة على الأقل من الإعدادات قبل تسجيل الدفعات.');
}

async function getPaymentMethod(db: Awaited<ReturnType<typeof initializeDatabase>>, selected?: string): Promise<string> {
  const methods = await loadPaymentMethods(db);
  if (!selected?.trim()) return methods[0];
  const value = selected.trim();
  if (!methods.includes(value)) throw new Error('طريقة الدفع المحددة غير موجودة في الإعدادات.');
  return value;
}

function getPaymentDate(value?: string): string {
  const today = new Date();
  const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const date = value ?? localToday;
  if (!isValidIsoDate(date)) throw new Error('أدخل تاريخ دفع صحيحاً.');
  return date;
}

async function bookingMonthKey(
  db: Awaited<ReturnType<typeof initializeDatabase>>,
  arrivalDate: string,
  createdAt: string,
): Promise<string> {
  const row = await db.getFirstAsync<{ value_json: string }>(
    "SELECT value_json FROM settings WHERE key = 'month_basis'",
  );
  const basis: unknown = row ? JSON.parse(row.value_json) as unknown : 'arrival';
  return basis === 'created' ? createdAt.slice(0, 7) : arrivalDate.slice(0, 7);
}

async function assertCommissionMonthOpen(
  db: Awaited<ReturnType<typeof initializeDatabase>>,
  month: string,
): Promise<void> {
  const closed = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM change_log
     WHERE entity = 'commission_month' AND entity_id = ? AND op = 'close'
     LIMIT 1`,
    month,
  );
  if (closed) throw new Error(`شهر ${month} مغلق؛ لا يمكن تغيير بيانات حجوزاته.`);
}

export async function getPaymentMethods(): Promise<string[]> {
  return loadPaymentMethods(await initializeDatabase());
}

export async function listBookings(search = '', filters: BookingFilters = {}): Promise<BookingRow[]> {
  const db = await initializeDatabase();
  const query = `%${search.trim()}%`;
  const clauses = ['b.deleted_at IS NULL', 'b.archived = ?', '(b.client_name LIKE ? OR b.client_phone LIKE ?)'];
  const params: (string | number)[] = [filters.archived ? 1 : 0, query, query];
  if (filters.status) {
    clauses.push('b.status = ?');
    params.push(filters.status);
  }
  if (filters.hotelId) {
    clauses.push('b.hotel_id = ?');
    params.push(filters.hotelId);
  }
  if (filters.month) {
    clauses.push('substr(b.arrival_date, 1, 7) = ?');
    params.push(filters.month);
  }
  const page = filters.page ?? 0;
  if (!Number.isSafeInteger(page) || page < 0) throw new RangeError('Booking page must be a non-negative integer.');
  params.push(50, page * 50);
  return db.getAllAsync<BookingRow>(
    `SELECT b.id, b.client_name, b.client_phone, b.hotel_id, h.name AS hotel_name,
      b.arrival_date, b.status, b.archived, b.total_price,
      COALESCE(b.hotel_cost, 0) AS hotel_cost,
      COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS paid,
      b.total_price - COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS balance
     FROM bookings b
     JOIN hotels h ON h.id = b.hotel_id
     LEFT JOIN payments p ON p.booking_id = b.id AND p.deleted_at IS NULL
     WHERE ${clauses.join(' AND ')}
     GROUP BY b.id
     ORDER BY b.arrival_date DESC
     LIMIT ? OFFSET ?`,
    ...params,
  );
}

export async function listRecentBookings(): Promise<BookingRow[]> {
  const db = await initializeDatabase();
  return db.getAllAsync<BookingRow>(
    `SELECT b.id, b.client_name, b.client_phone, b.hotel_id, h.name AS hotel_name,
      b.arrival_date, b.status, b.archived, b.total_price, b.hotel_cost,
      COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS paid,
      b.total_price - COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS balance
     FROM bookings b JOIN hotels h ON h.id = b.hotel_id
     LEFT JOIN payments p ON p.booking_id = b.id AND p.deleted_at IS NULL
     WHERE b.deleted_at IS NULL AND b.archived = 0
     GROUP BY b.id ORDER BY b.created_at DESC LIMIT 5`,
  );
}

export async function createHotel(input: { name: string; city: string; contactName?: string; contactPhone?: string; notes?: string }): Promise<string> {
  if (!input.name.trim()) throw new Error('أدخل اسم الفندق.');
  const db = await initializeDatabase();
  const id = newId();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO hotels (id, name, city, contact_name, contact_phone, notes, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      id, input.name.trim(), input.city.trim(), input.contactName ?? '', input.contactPhone ?? '', input.notes ?? '', timestamp, timestamp,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'hotel', id, 'insert', timestamp,
    );
  });
  return id;
}

export async function getHotelDetails(hotelId: string): Promise<HotelDetails | null> {
  const db = await initializeDatabase();
  return (await db.getFirstAsync<HotelDetails>(
    `SELECT id, name, city, contact_name, contact_phone, notes, archived
     FROM hotels WHERE id = ? AND deleted_at IS NULL`,
    hotelId,
  )) ?? null;
}

export async function updateHotel(
  hotelId: string,
  input: { name: string; city: string; contactName?: string; contactPhone?: string; notes?: string },
): Promise<void> {
  if (!input.name.trim()) throw new Error('أدخل اسم الفندق.');
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      `UPDATE hotels SET name = ?, city = ?, contact_name = ?, contact_phone = ?, notes = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      input.name.trim(), input.city.trim(), input.contactName?.trim() ?? '', input.contactPhone?.trim() ?? '',
      input.notes?.trim() ?? '', timestamp, hotelId,
    );
    if (result.changes === 0) throw new Error('الفندق غير موجود.');
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'hotel', hotelId, 'update', timestamp,
    );
  });
}

export async function archiveHotel(hotelId: string): Promise<void> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'UPDATE hotels SET archived = 1, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND archived = 0',
      timestamp, hotelId,
    );
    if (result.changes === 0) throw new Error('الفندق غير موجود أو مؤرشف بالفعل.');
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'hotel', hotelId, 'archive', timestamp,
    );
  });
}

export async function restoreHotel(hotelId: string): Promise<void> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'UPDATE hotels SET archived = 0, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND archived = 1',
      timestamp, hotelId,
    );
    if (result.changes === 0) throw new Error('الفندق غير موجود أو غير مؤرشف.');
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'hotel', hotelId, 'restore', timestamp,
    );
  });
}

export async function createSource(input: {
  name: string;
  kind: 'salesperson' | 'broker' | 'direct';
  phone?: string;
  baseRateBp: number;
  tiers?: { minBookings: number; rateBp: number }[];
}): Promise<string> {
  if (!input.name.trim()) throw new Error('أدخل اسم المصدر.');
  if (!Number.isSafeInteger(input.baseRateBp) || input.baseRateBp < 0 || input.baseRateBp > 10_000) {
    throw new Error('أدخل نسبة عمولة بين 0% و100%.');
  }
  const tiers = input.tiers ?? [];
  if (
    tiers.some((tier) => !Number.isSafeInteger(tier.minBookings) || tier.minBookings < 1 ||
      !Number.isSafeInteger(tier.rateBp) || tier.rateBp < 0 || tier.rateBp > 10_000) ||
    new Set(tiers.map((tier) => tier.minBookings)).size !== tiers.length
  ) {
    throw new Error('تحقق من حدود ونسب شرائح العمولة.');
  }
  const db = await initializeDatabase();
  const id = newId();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO sources (id, name, kind, phone, base_rate_bp, active, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, NULL)`,
      id, input.name.trim(), input.kind, input.phone ?? '', input.baseRateBp, timestamp, timestamp,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'source', id, 'insert', timestamp,
    );
    for (const tier of tiers) {
      const tierId = newId();
      await db.runAsync(
        `INSERT INTO source_tiers (id, source_id, min_bookings, rate_bp, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        tierId, id, tier.minBookings, tier.rateBp, timestamp, timestamp,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newId(), 'source_tier', tierId, 'insert', timestamp,
      );
    }
  });
  return id;
}

export async function updateSource(input: {
  id: string;
  name: string;
  kind: 'salesperson' | 'broker' | 'direct';
  phone?: string;
  baseRateBp: number;
  tiers?: { minBookings: number; rateBp: number }[];
}): Promise<void> {
  if (!input.name.trim()) throw new Error('أدخل اسم المصدر.');
  if (!Number.isSafeInteger(input.baseRateBp) || input.baseRateBp < 0 || input.baseRateBp > 10_000) {
    throw new Error('أدخل نسبة عمولة بين 0% و100%.');
  }
  const tiers = input.tiers ?? [];
  if (
    tiers.some((tier) => !Number.isSafeInteger(tier.minBookings) || tier.minBookings < 1 ||
      !Number.isSafeInteger(tier.rateBp) || tier.rateBp < 0 || tier.rateBp > 10_000) ||
    new Set(tiers.map((tier) => tier.minBookings)).size !== tiers.length
  ) {
    throw new Error('تحقق من حدود ونسب شرائح العمولة.');
  }
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      `UPDATE sources SET name = ?, kind = ?, phone = ?, base_rate_bp = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      input.name.trim(), input.kind, input.phone?.trim() ?? '', input.baseRateBp, timestamp, input.id,
    );
    if (result.changes === 0) throw new Error('المصدر غير موجود.');
    const oldTiers = await db.getAllAsync<{ id: string }>(
      'SELECT id FROM source_tiers WHERE source_id = ? AND deleted_at IS NULL',
      input.id,
    );
    for (const tier of oldTiers) {
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newId(), 'source_tier', tier.id, 'delete', timestamp,
      );
    }
    await db.runAsync('DELETE FROM source_tiers WHERE source_id = ?', input.id);
    for (const tier of tiers) {
      const tierId = newId();
      await db.runAsync(
        `INSERT INTO source_tiers (id, source_id, min_bookings, rate_bp, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        tierId, input.id, tier.minBookings, tier.rateBp, timestamp, timestamp,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newId(), 'source_tier', tierId, 'insert', timestamp,
      );
    }
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'source', input.id, 'update', timestamp,
    );
  });
}

export async function setSourceActive(sourceId: string, active: boolean): Promise<void> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'UPDATE sources SET active = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND active != ?',
      active ? 1 : 0, timestamp, sourceId, active ? 1 : 0,
    );
    if (result.changes === 0) throw new Error('المصدر غير موجود أو حالته لم تتغير.');
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'source', sourceId, active ? 'restore' : 'archive', timestamp,
    );
  });
}

export async function getReportRows(month: string): Promise<ReportRows> {
  const db = await initializeDatabase();
  const { start, end } = monthBounds(month);
  const settings = await db.getAllAsync<{ key: string; value_json: string }>('SELECT key, value_json FROM settings');
  const values = new Map(settings.map((item) => [item.key, JSON.parse(item.value_json) as unknown]));
  const monthBasis = values.get('month_basis') === 'created' ? 'created' : 'arrival';
  const monthColumn = monthBasis === 'created' ? 'substr(b.created_at, 1, 10)' : 'b.arrival_date';
  const commissionBasis = values.get('commission_basis') === 'revenue' ? 'revenue' : 'margin';
  const commissionBase = commissionBasis === 'revenue' ? 'b.total_price' : '(b.total_price - b.hotel_cost)';

  const hotels = await db.getAllAsync<ReportRows['hotels'][number]>(
    `SELECT h.id, h.name,
       COUNT(DISTINCT CASE WHEN b.status != 'cancelled' THEN b.id END) AS bookings,
       COALESCE(SUM(CASE WHEN b.status != 'cancelled' THEN b.total_price ELSE 0 END), 0) AS sales,
       COALESCE(SUM(CASE WHEN b.status != 'cancelled' THEN b.hotel_cost ELSE 0 END), 0) AS cost,
       COALESCE((SELECT SUM(p.amount) FROM payments p
         WHERE p.hotel_id = h.id AND p.kind = 'hotel' AND p.deleted_at IS NULL
           AND p.pay_date BETWEEN ? AND ?), 0) AS remitted,
       COALESCE(SUM(CASE WHEN b.status != 'cancelled' THEN b.hotel_cost ELSE 0 END), 0) -
         COALESCE((SELECT SUM(p.amount) FROM payments p
           WHERE p.hotel_id = h.id AND p.kind = 'hotel' AND p.deleted_at IS NULL
             AND p.pay_date BETWEEN ? AND ?), 0) AS balance
     FROM hotels h
     LEFT JOIN bookings b ON b.hotel_id = h.id AND b.deleted_at IS NULL AND ${monthColumn} BETWEEN ? AND ?
     WHERE h.deleted_at IS NULL
     GROUP BY h.id ORDER BY h.name`,
    start, end, start, end, start, end,
  );
  const sources = await db.getAllAsync<ReportRows['sources'][number]>(
    `WITH month_counts AS (
       SELECT b.source_id, COUNT(*) AS bookings
       FROM bookings b
       WHERE b.deleted_at IS NULL AND b.status != 'cancelled' AND ${monthColumn} BETWEEN ? AND ?
       GROUP BY b.source_id
     ),
     rates AS (
       SELECT s.id, s.name, s.active, COALESCE(mc.bookings, 0) AS bookings,
         COALESCE((SELECT t.rate_bp FROM source_tiers t
           WHERE t.source_id = s.id AND t.deleted_at IS NULL AND t.min_bookings <= COALESCE(mc.bookings, 0)
           ORDER BY t.min_bookings DESC LIMIT 1), s.base_rate_bp) AS rate_bp
       FROM sources s LEFT JOIN month_counts mc ON mc.source_id = s.id
       WHERE s.deleted_at IS NULL
     ),
     commission_rows AS (
       SELECT b.source_id, ${commissionBase} AS base,
         CASE WHEN (${commissionBase} * r.rate_bp) < 0
           THEN -CAST((ABS(${commissionBase} * r.rate_bp) + 5000) / 10000 AS INTEGER)
           ELSE CAST((${commissionBase} * r.rate_bp + 5000) / 10000 AS INTEGER)
         END AS commission
       FROM bookings b JOIN rates r ON r.id = b.source_id
       WHERE b.deleted_at IS NULL AND b.status != 'cancelled' AND ${monthColumn} BETWEEN ? AND ?
     ),
     totals AS (
       SELECT source_id, COUNT(*) AS bookings, SUM(base) AS base_total, SUM(commission) AS commission
       FROM commission_rows GROUP BY source_id
     )
     SELECT r.id, r.name, r.active, COALESCE(snap.booking_count, t.bookings, 0) AS bookings,
       COALESCE(t.base_total, 0) AS baseTotal, COALESCE(snap.rate_bp, r.rate_bp) AS rateBp,
       COALESCE(snap.amount, t.commission, 0) AS commission, COALESCE(p.paid, 0) AS paid,
       COALESCE(snap.amount, t.commission, 0) - COALESCE(p.paid, 0) AS due
     FROM rates r LEFT JOIN totals t ON t.source_id = r.id
     LEFT JOIN (
       SELECT source_id, SUM(amount) AS paid FROM payments
       WHERE kind = 'commission' AND month_key = ? AND deleted_at IS NULL GROUP BY source_id
     ) p ON p.source_id = r.id
     LEFT JOIN commission_snapshots snap ON snap.source_id = r.id AND snap.month_key = ?
     ORDER BY r.name`,
    start, end, start, end, month, month,
  );
  const bookings = await db.getAllAsync<ReportRows['bookings'][number]>(
    `SELECT b.id, b.client_name AS clientName, h.name AS hotelName,
       COALESCE(s.name, '') AS sourceName, b.arrival_date AS arrivalDate,
       b.status, b.archived, b.total_price AS totalPrice, b.hotel_cost AS hotelCost,
       COALESCE(p.paid, 0) AS paid, b.total_price - COALESCE(p.paid, 0) AS balance
     FROM bookings b
     JOIN hotels h ON h.id = b.hotel_id
     LEFT JOIN sources s ON s.id = b.source_id
     LEFT JOIN (
       SELECT booking_id, SUM(amount) AS paid FROM payments
       WHERE kind = 'client' AND deleted_at IS NULL GROUP BY booking_id
     ) p ON p.booking_id = b.id
     WHERE b.deleted_at IS NULL AND ${monthColumn} BETWEEN ? AND ?
     ORDER BY b.arrival_date, b.created_at`,
    start, end,
  );
  const payments = await db.getAllAsync<ReportRows['payments'][number]>(
    `SELECT p.id, p.pay_date AS date, p.kind,
       CASE p.kind
         WHEN 'client' THEN COALESCE(b.client_name, '')
         WHEN 'hotel' THEN COALESCE(h.name, '')
         ELSE COALESCE(s.name, '')
       END AS partyName,
       p.method, p.amount, p.note
     FROM payments p
     LEFT JOIN bookings b ON b.id = p.booking_id
     LEFT JOIN hotels h ON h.id = p.hotel_id
     LEFT JOIN sources s ON s.id = p.source_id
     WHERE p.deleted_at IS NULL AND p.pay_date BETWEEN ? AND ?
     ORDER BY p.pay_date, p.created_at`,
    start, end,
  );
  const closed = await db.getFirstAsync<{ changed_at: string }>(
    `SELECT changed_at FROM change_log
     WHERE entity = 'commission_month' AND entity_id = ? AND op = 'close'
     ORDER BY changed_at DESC LIMIT 1`,
    month,
  );
  return { hotels, sources, bookings, payments, commissionClosedAt: closed?.changed_at ?? null };
}

export async function getAnnualReport(year: number): Promise<{ summary: DashboardSummary; rows: ReportRows }> {
  if (!Number.isSafeInteger(year) || year < 1900 || year > 9999) {
    throw new Error('أدخل سنة صحيحة للتقرير.');
  }

  const monthly: { summary: DashboardSummary; rows: ReportRows }[] = [];
  for (let monthNumber = 1; monthNumber <= 12; monthNumber += 1) {
    const month = `${year}-${String(monthNumber).padStart(2, '0')}`;
    const [summary, rows] = await Promise.all([getDashboardSummary(month), getReportRows(month)]);
    monthly.push({ summary, rows });
  }

  const sumSummary = (key: 'revenue' | 'collected' | 'hotelPayments' | 'hotelCost' | 'commissionDue' | 'commissionExpense' | 'profit' | 'bookingCount') =>
    monthly.reduce((total, report) => total + report.summary[key], 0);
  const hotelTotals = new Map<string, ReportRows['hotels'][number]>();
  const sourceTotals = new Map<string, ReportRows['sources'][number]>();
  const bookings: ReportRows['bookings'] = [];
  const payments: ReportRows['payments'] = [];
  let commissionClosedAt: string | null = null;

  for (const report of monthly) {
    for (const hotel of report.rows.hotels) {
      const current = hotelTotals.get(hotel.id);
      hotelTotals.set(hotel.id, current ? {
        ...current,
        bookings: current.bookings + hotel.bookings,
        sales: current.sales + hotel.sales,
        cost: current.cost + hotel.cost,
        remitted: current.remitted + hotel.remitted,
        balance: current.balance + hotel.balance,
      } : { ...hotel });
    }
    for (const source of report.rows.sources) {
      const current = sourceTotals.get(source.id);
      sourceTotals.set(source.id, current ? {
        ...current,
        active: source.active,
        bookings: current.bookings + source.bookings,
        baseTotal: current.baseTotal + source.baseTotal,
        rateBp: source.rateBp,
        commission: current.commission + source.commission,
        paid: current.paid + source.paid,
        due: current.due + source.due,
      } : { ...source });
    }
    bookings.push(...report.rows.bookings);
    payments.push(...report.rows.payments);
    if (report.rows.commissionClosedAt && report.rows.commissionClosedAt > (commissionClosedAt ?? '')) {
      commissionClosedAt = report.rows.commissionClosedAt;
    }
  }

  const last = monthly[monthly.length - 1];
  return {
    summary: {
      ...last.summary,
      month: `${year}-12`,
      revenue: sumSummary('revenue'),
      collected: sumSummary('collected'),
      hotelPayments: sumSummary('hotelPayments'),
      hotelCost: sumSummary('hotelCost'),
      commissionDue: sumSummary('commissionDue'),
      commissionExpense: sumSummary('commissionExpense'),
      profit: sumSummary('profit'),
      bookingCount: sumSummary('bookingCount'),
    },
    rows: {
      hotels: [...hotelTotals.values()].sort((a, b) => a.name.localeCompare(b.name)),
      sources: [...sourceTotals.values()].sort((a, b) => a.name.localeCompare(b.name)),
      bookings: bookings.sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate)),
      payments: payments.sort((a, b) => a.date.localeCompare(b.date)),
      commissionClosedAt,
    },
  };
}

export async function closeCommissionMonth(month: string): Promise<void> {
  monthBounds(month);
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const closed = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM change_log
       WHERE entity = 'commission_month' AND entity_id = ? AND op = 'close'
       LIMIT 1`,
      month,
    );
    if (closed) throw new Error('هذا الشهر مغلق بالفعل ولا يمكن إغلاقه مرة أخرى.');

    const report = await getReportRows(month);
    for (const source of report.sources) {
      await db.runAsync(
        `INSERT INTO commission_snapshots (source_id, month_key, booking_count, rate_bp, amount, closed_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        source.id, month, source.bookings, source.rateBp, source.commission, timestamp,
      );
    }
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'commission_month', month, 'close', timestamp,
    );
  });
}

async function readBackupDataset(): Promise<BackupDataset> {
  const db = await initializeDatabase();
  const [settings, hotels, sources, tiers, bookings, payments, snapshots, changeLog] = await Promise.all([
    db.getAllAsync<BackupRow>('SELECT * FROM settings'),
    db.getAllAsync<BackupRow>('SELECT * FROM hotels'),
    db.getAllAsync<BackupRow>('SELECT * FROM sources'),
    db.getAllAsync<BackupRow>('SELECT * FROM source_tiers'),
    db.getAllAsync<BackupRow>('SELECT * FROM bookings'),
    db.getAllAsync<BackupRow>('SELECT * FROM payments'),
    db.getAllAsync<BackupRow>('SELECT * FROM commission_snapshots'),
    db.getAllAsync<BackupRow>('SELECT * FROM change_log'),
  ]);
  return {
    version: 1,
    exportedAt: nowIso(),
    settings,
    hotels,
    sources,
    source_tiers: tiers,
    bookings,
    payments,
    commission_snapshots: snapshots,
    change_log: changeLog,
  };
}

export async function exportAllData(): Promise<string> {
  return JSON.stringify(await readBackupDataset(), null, 2);
}

function parseBackupDataset(content: string): BackupDataset {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch {
    throw new Error('ملف النسخة الاحتياطية ليس JSON صالحاً.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || !('version' in parsed) || parsed.version !== 1) {
    throw new Error('نسخة احتياطية غير مدعومة.');
  }
  const backup = parsed as Record<string, unknown>;
  const rowKeys = ['settings', 'hotels', 'sources', 'source_tiers', 'bookings', 'payments', 'commission_snapshots', 'change_log'] as const;
  const dataset: BackupDataset = {
    version: 1,
    exportedAt: typeof backup.exportedAt === 'string' ? backup.exportedAt : '',
    settings: [],
    hotels: [],
    sources: [],
    source_tiers: [],
    bookings: [],
    payments: [],
    commission_snapshots: [],
    change_log: [],
  };
  for (const key of rowKeys) {
    if (!(key in backup) || !Array.isArray(backup[key])) throw new Error(`ملف النسخة الاحتياطية يفتقد بيانات ${key}.`);
    const rows: unknown[] = backup[key];
    const validatedRows: BackupRow[] = [];
    for (const row of rows) {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) {
        throw new Error(`سجل غير صالح في بيانات ${key}.`);
      }
      const validatedRow: BackupRow = {};
      for (const [column, value] of Object.entries(row)) {
        if (value !== null && typeof value !== 'string' && typeof value !== 'number') {
          throw new Error(`سجل غير صالح في بيانات ${key}.`);
        }
        validatedRow[column] = value;
      }
      if (key === 'bookings' && validatedRow.archived === undefined) validatedRow.archived = 0;
      validatedRows.push(validatedRow);
    }
    dataset[key] = validatedRows;
  }
  return dataset;
}

export async function importAllData(content: string, mode: 'merge' | 'replace' = 'merge'): Promise<void> {
  const incoming = parseBackupDataset(content);
  const db = await initializeDatabase();
  const dataset = mode === 'merge' ? mergeBackupDatasets(await readBackupDataset(), incoming) : incoming;
  const rowKeys = ['settings', 'hotels', 'sources', 'source_tiers', 'bookings', 'payments', 'commission_snapshots', 'change_log'] as const;
  const columns: Record<(typeof rowKeys)[number], string[]> = {
    settings: ['key', 'value_json', 'updated_at'],
    hotels: ['id', 'name', 'city', 'contact_name', 'contact_phone', 'notes', 'archived', 'created_at', 'updated_at', 'deleted_at'],
    sources: ['id', 'name', 'kind', 'phone', 'notes', 'base_rate_bp', 'active', 'created_at', 'updated_at', 'deleted_at'],
    source_tiers: ['id', 'source_id', 'min_bookings', 'rate_bp', 'created_at', 'updated_at', 'deleted_at'],
    bookings: ['id', 'client_name', 'client_phone', 'hotel_id', 'source_id', 'arrival_date', 'nights', 'rooms', 'guests', 'total_price', 'hotel_cost', 'status', 'notes', 'created_at', 'updated_at', 'deleted_at', 'archived'],
    payments: ['id', 'kind', 'amount', 'pay_date', 'method', 'booking_id', 'hotel_id', 'source_id', 'month_key', 'note', 'created_at', 'updated_at', 'deleted_at'],
    commission_snapshots: ['source_id', 'month_key', 'booking_count', 'rate_bp', 'amount', 'closed_at'],
    change_log: ['id', 'entity', 'entity_id', 'op', 'changed_at'],
  };
  const primaryKeys: Record<(typeof rowKeys)[number], string[]> = {
    settings: ['key'],
    hotels: ['id'],
    sources: ['id'],
    source_tiers: ['id'],
    bookings: ['id'],
    payments: ['id'],
    commission_snapshots: ['source_id', 'month_key'],
    change_log: ['id'],
  };
  const timestamps: Record<(typeof rowKeys)[number], string> = {
    settings: 'updated_at',
    hotels: 'updated_at',
    sources: 'updated_at',
    source_tiers: 'updated_at',
    bookings: 'updated_at',
    payments: 'updated_at',
    commission_snapshots: 'closed_at',
    change_log: 'changed_at',
  };
  await db.withTransactionAsync(async () => {
    if (mode === 'replace') {
      await db.execAsync('DELETE FROM payments; DELETE FROM bookings; DELETE FROM source_tiers; DELETE FROM commission_snapshots; DELETE FROM hotels; DELETE FROM sources; DELETE FROM change_log; DELETE FROM settings;');
    }
    const insertOrder = rowKeys;
    for (const table of insertOrder) {
      const tableColumns = columns[table];
      const placeholders = tableColumns.map(() => '?').join(', ');
      const conflictColumns = primaryKeys[table];
      const updateColumns = tableColumns.filter((column) => !conflictColumns.includes(column));
      const conflictAction = mode === 'replace'
        ? ''
        : ` ON CONFLICT (${conflictColumns.join(', ')}) DO UPDATE SET
            ${updateColumns.map((column) => `${column} = excluded.${column}`).join(', ')}
            WHERE excluded.${timestamps[table]} >= ${table}.${timestamps[table]}`;
      const statement = `INSERT INTO ${table} (${tableColumns.join(', ')}) VALUES (${placeholders})${conflictAction}`;
      for (const row of dataset[table]) {
        await db.runAsync(statement, ...tableColumns.map((column) => {
          return row[column] ?? null;
        }));
      }
    }
    for (const change of dataset.change_log) {
      if (change.entity !== 'source_tier' || change.op !== 'delete') continue;
      if (typeof change.entity_id !== 'string' || typeof change.changed_at !== 'string') continue;
      await db.runAsync(
        'DELETE FROM source_tiers WHERE id = ? AND updated_at <= ?',
        change.entity_id,
        change.changed_at,
      );
    }
  });
}

export async function seedDemoData(): Promise<number> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  const currentDate = new Date();
  const hotels = [
    { id: newDemoId(), name: 'فندق تجريبي - واحة النيل', city: 'القاهرة' },
    { id: newDemoId(), name: 'فندق تجريبي - مرسى لاغون', city: 'الغردقة' },
    { id: newDemoId(), name: 'فندق تجريبي - خليج اللؤلؤ', city: 'شرم الشيخ' },
  ];
  const sources = [
    { id: newDemoId(), name: 'مصدر تجريبي - أحمد سالم', kind: 'salesperson', rate: 500 },
    { id: newDemoId(), name: 'مصدر تجريبي - رحلات الشرق', kind: 'broker', rate: 600 },
    { id: newDemoId(), name: 'مصدر تجريبي - منى فؤاد', kind: 'salesperson', rate: 500 },
    { id: newDemoId(), name: 'مصدر تجريبي - حجز مباشر', kind: 'direct', rate: 0 },
  ];

  await db.withTransactionAsync(async () => {
    const existing = await db.getFirstAsync<{ count: number }>(
      `SELECT
        (SELECT COUNT(*) FROM hotels WHERE id LIKE 'demo-%' AND deleted_at IS NULL) +
        (SELECT COUNT(*) FROM sources WHERE id LIKE 'demo-%' AND deleted_at IS NULL) +
        (SELECT COUNT(*) FROM source_tiers WHERE id LIKE 'demo-%' AND deleted_at IS NULL) +
        (SELECT COUNT(*) FROM bookings WHERE id LIKE 'demo-%' AND deleted_at IS NULL) +
        (SELECT COUNT(*) FROM payments WHERE id LIKE 'demo-%' AND deleted_at IS NULL) AS count`,
    );
    if ((existing?.count ?? 0) > 0) throw new Error('البيانات التجريبية محمّلة بالفعل.');

    for (const hotel of hotels) {
      await db.runAsync(
        `INSERT INTO hotels (id, name, city, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, NULL)`,
        hotel.id,
        hotel.name,
        hotel.city,
        timestamp,
        timestamp,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newDemoId(), 'hotel', hotel.id, 'insert', timestamp,
      );
    }
    for (const source of sources) {
      await db.runAsync(
        `INSERT INTO sources (id, name, kind, base_rate_bp, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        source.id,
        source.name,
        source.kind,
        source.rate,
        timestamp,
        timestamp,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newDemoId(), 'source', source.id, 'insert', timestamp,
      );
    }

    for (const sourceIndex of [0, 2]) {
      const source = sources[sourceIndex];
      for (const tier of [{ min: 10, rate: 700 }, { min: 50, rate: 900 }]) {
        const tierId = newDemoId();
        await db.runAsync(
          `INSERT INTO source_tiers (id, source_id, min_bookings, rate_bp, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL)`,
          tierId, source.id, tier.min, tier.rate, timestamp, timestamp,
        );
        await db.runAsync(
          'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
          newDemoId(), 'source_tier', tierId, 'insert', timestamp,
        );
      }
    }

    for (let index = 0; index < 40; index += 1) {
      const hotel = hotels[index % hotels.length];
      const source = sources[index % sources.length];
      const arrival = index < 20
        ? new Date(currentDate.getFullYear(), currentDate.getMonth(), 1 + (index % currentDate.getDate()))
        : new Date(currentDate.getFullYear(), currentDate.getMonth() - 1 - ((index - 20) % 12), 1 + ((index - 20) % 28));
      const arrivalDate = `${arrival.getFullYear()}-${String(arrival.getMonth() + 1).padStart(2, '0')}-${String(arrival.getDate()).padStart(2, '0')}`;
      const bookingId = newDemoId();
      const totalPrice = (9500 + (index % 8) * 2750) * 100;
      const hotelCost = Math.trunc((totalPrice * 6200 + 5000) / 10_000);
      const cancelled = index % 13 === 0;
      await db.runAsync(
        `INSERT INTO bookings
         (id, client_name, client_phone, hotel_id, source_id, arrival_date, nights, rooms, guests,
          total_price, hotel_cost, status, notes, created_at, updated_at, deleted_at, archived)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        bookingId,
        `عميل تجريبي ${['سارة محمد', 'عمر خالد', 'ليلى حسن', 'محمود علي'][index % 4]}`,
        `010${String(10000000 + index * 1387).slice(-8)}`,
        hotel.id,
        source.id,
        arrivalDate,
        2 + (index % 5),
        1 + (index % 2),
        2 + (index % 3),
        totalPrice,
        hotelCost,
        cancelled ? 'cancelled' : index % 4 === 0 ? 'completed' : 'confirmed',
        `بيانات تجريبية - الحجز ${index + 1}`,
        timestamp,
        timestamp,
        index === 38 ? 1 : 0,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newDemoId(), 'booking', bookingId, 'insert', timestamp,
      );

      if (index % 3 !== 0) {
        const amount = Math.trunc((totalPrice * (index % 2 === 0 ? 4000 : 7000) + 5000) / 10_000);
        const paymentId = newDemoId();
        await db.runAsync(
          `INSERT INTO payments
           (id, kind, amount, pay_date, method, booking_id, source_id, note, created_at, updated_at, deleted_at)
           VALUES (?, 'client', ?, ?, 'نقداً', ?, NULL, '', ?, ?, NULL)`,
          paymentId, amount, arrivalDate, bookingId, timestamp, timestamp,
        );
        await db.runAsync(
          'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
          newDemoId(), 'payment', paymentId, 'insert', timestamp,
        );
      }
      if (index % 4 === 0) {
        const paymentId = newDemoId();
        await db.runAsync(
          `INSERT INTO payments
           (id, kind, amount, pay_date, method, hotel_id, note, created_at, updated_at, deleted_at)
           VALUES (?, 'hotel', ?, ?, 'تحويل بنكي', ?, '', ?, ?, NULL)`,
          paymentId, Math.trunc((hotelCost * 3000 + 5000) / 10_000), arrivalDate, hotel.id, timestamp, timestamp,
        );
        await db.runAsync(
          'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
          newDemoId(), 'payment', paymentId, 'insert', timestamp,
        );
      }
    }

    for (const source of sources.slice(0, 3)) {
      const month = currentMonthKey();
      const paymentId = newDemoId();
      await db.runAsync(
        `INSERT INTO payments
         (id, kind, amount, pay_date, method, source_id, month_key, note, created_at, updated_at, deleted_at)
         VALUES (?, 'commission', ?, ?, 'تحويل بنكي', ?, ?, '', ?, ?, NULL)`,
        paymentId, 25000, new Date().toISOString().slice(0, 10), source.id, month, timestamp, timestamp,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newDemoId(), 'payment', paymentId, 'insert', timestamp,
      );
    }
  });
  return 40;
}

export type DemoDataRemovalResult = {
  bookings: number;
  payments: number;
  otherRecords: number;
  retainedBookings: number;
  retainedResources: number;
};

export async function hasDemoData(): Promise<boolean> {
  const db = await initializeDatabase();
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT
      (SELECT COUNT(*) FROM hotels WHERE id LIKE ? AND deleted_at IS NULL) +
      (SELECT COUNT(*) FROM sources WHERE id LIKE ? AND deleted_at IS NULL) +
      (SELECT COUNT(*) FROM source_tiers WHERE id LIKE ? AND deleted_at IS NULL) +
      (SELECT COUNT(*) FROM bookings WHERE id LIKE ? AND deleted_at IS NULL) +
      (SELECT COUNT(*) FROM payments WHERE id LIKE ? AND deleted_at IS NULL) AS count`,
    'demo-%', 'demo-%', 'demo-%', 'demo-%', 'demo-%',
  );
  return (row?.count ?? 0) > 0;
}

type DemoDeletableTable = 'hotels' | 'sources' | 'source_tiers' | 'bookings' | 'payments';

async function softDeleteDemoRows(
  db: Awaited<ReturnType<typeof initializeDatabase>>,
  table: DemoDeletableTable,
  entity: string,
  ids: string[],
  timestamp: string,
): Promise<number> {
  let deleted = 0;
  for (const id of ids) {
    const result = await db.runAsync(
      `UPDATE ${table} SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
      timestamp,
      timestamp,
      id,
    );
    if (result.changes === 0) continue;
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newDemoId(),
      entity,
      id,
      'delete',
      timestamp,
    );
    deleted += 1;
  }
  return deleted;
}

export async function removeDemoData(): Promise<DemoDataRemovalResult> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  const result: DemoDataRemovalResult = {
    bookings: 0,
    payments: 0,
    otherRecords: 0,
    retainedBookings: 0,
    retainedResources: 0,
  };

  await db.withTransactionAsync(async () => {
    const demoBookings = await db.getAllAsync<{ id: string; hotel_id: string; source_id: string | null }>(
      "SELECT id, hotel_id, source_id FROM bookings WHERE id LIKE 'demo-%' AND deleted_at IS NULL",
    );
    const demoHotels = await db.getAllAsync<{ id: string }>(
      "SELECT id FROM hotels WHERE id LIKE 'demo-%' AND deleted_at IS NULL",
    );
    const demoSources = await db.getAllAsync<{ id: string }>(
      "SELECT id FROM sources WHERE id LIKE 'demo-%' AND deleted_at IS NULL",
    );
    const demoTiers = await db.getAllAsync<{ id: string; source_id: string }>(
      "SELECT id, source_id FROM source_tiers WHERE id LIKE 'demo-%' AND deleted_at IS NULL",
    );
    const demoPayments = await db.getAllAsync<{ id: string }>(
      "SELECT id FROM payments WHERE id LIKE 'demo-%' AND deleted_at IS NULL",
    );

    const externalBookings = await db.getAllAsync<{ hotel_id: string; source_id: string | null }>(
      `SELECT hotel_id, source_id FROM bookings
       WHERE id NOT LIKE 'demo-%' AND (hotel_id LIKE 'demo-%' OR source_id LIKE 'demo-%')`,
    );
    const externalPayments = await db.getAllAsync<{ hotel_id: string | null; source_id: string | null }>(
      `SELECT hotel_id, source_id FROM payments
       WHERE id NOT LIKE 'demo-%' AND (hotel_id LIKE 'demo-%' OR source_id LIKE 'demo-%')`,
    );
    const externalPaymentsForDemoBookings = await db.getAllAsync<{ booking_id: string }>(
      `SELECT booking_id FROM payments
       WHERE id NOT LIKE 'demo-%' AND booking_id LIKE 'demo-%'`,
    );
    const externalTiers = await db.getAllAsync<{ source_id: string }>(
      `SELECT source_id FROM source_tiers
       WHERE id NOT LIKE 'demo-%' AND source_id LIKE 'demo-%'`,
    );
    const snapshotSources = await db.getAllAsync<{ source_id: string }>(
      "SELECT DISTINCT source_id FROM commission_snapshots WHERE source_id LIKE 'demo-%'",
    );

    const retainedBookingIds = new Set(externalPaymentsForDemoBookings.map((row) => row.booking_id));
    const retainedDemoBookings = demoBookings.filter((row) => retainedBookingIds.has(row.id));
    const retainedHotelIds = new Set([
      ...externalBookings.map((row) => row.hotel_id),
      ...externalPayments.flatMap((row) => row.hotel_id ? [row.hotel_id] : []),
      ...retainedDemoBookings.map((row) => row.hotel_id),
    ]);
    const retainedSourceIds = new Set([
      ...externalBookings.flatMap((row) => row.source_id ? [row.source_id] : []),
      ...externalPayments.flatMap((row) => row.source_id ? [row.source_id] : []),
      ...retainedDemoBookings.flatMap((row) => row.source_id ? [row.source_id] : []),
      ...externalTiers.map((row) => row.source_id),
      ...snapshotSources.map((row) => row.source_id),
    ]);

    result.payments = await softDeleteDemoRows(db, 'payments', 'payment', demoPayments.map((row) => row.id), timestamp);
    const bookingsToDelete = demoBookings.filter((row) => !retainedBookingIds.has(row.id)).map((row) => row.id);
    result.bookings = await softDeleteDemoRows(db, 'bookings', 'booking', bookingsToDelete, timestamp);
    result.retainedBookings = demoBookings.length - bookingsToDelete.length;

    const tiersToDelete = demoTiers.filter((row) => !retainedSourceIds.has(row.source_id)).map((row) => row.id);
    const hotelsToDelete = demoHotels.filter((row) => !retainedHotelIds.has(row.id)).map((row) => row.id);
    const sourcesToDelete = demoSources.filter((row) => !retainedSourceIds.has(row.id)).map((row) => row.id);
    result.otherRecords += await softDeleteDemoRows(db, 'source_tiers', 'source_tier', tiersToDelete, timestamp);
    result.otherRecords += await softDeleteDemoRows(db, 'hotels', 'hotel', hotelsToDelete, timestamp);
    result.otherRecords += await softDeleteDemoRows(db, 'sources', 'source', sourcesToDelete, timestamp);
    result.retainedResources = demoHotels.length - hotelsToDelete.length + demoSources.length - sourcesToDelete.length;

    const defaultSourceRow = await db.getFirstAsync<{ value_json: string }>(
      "SELECT value_json FROM settings WHERE key = 'default_source_id'",
    );
    if (defaultSourceRow && sourcesToDelete.length > 0) {
      const defaultSourceId: unknown = JSON.parse(defaultSourceRow.value_json) as unknown;
      if (typeof defaultSourceId === 'string' && sourcesToDelete.includes(defaultSourceId)) {
        await db.runAsync(
          "UPDATE settings SET value_json = 'null', updated_at = ? WHERE key = 'default_source_id'",
          timestamp,
        );
        await db.runAsync(
          'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
          newDemoId(),
          'settings',
          'default_source_id',
          'update',
          timestamp,
        );
      }
    }
  });

  return result;
}

export async function listHotels(includeArchived = false): Promise<HotelRow[]> {
  const db = await initializeDatabase();
  return db.getAllAsync<HotelRow>(
    `SELECT h.id, h.name, h.city,
       h.archived,
      COUNT(DISTINCT CASE WHEN b.status != 'cancelled' THEN b.id END) AS booking_count,
      COALESCE(SUM(CASE WHEN b.status != 'cancelled' THEN b.total_price ELSE 0 END), 0) AS sales,
      COALESCE((SELECT SUM(p.amount) FROM payments p
        WHERE p.hotel_id = h.id AND p.kind = 'hotel' AND p.deleted_at IS NULL), 0) AS remitted,
      COALESCE(SUM(CASE WHEN b.status != 'cancelled' THEN b.hotel_cost ELSE 0 END), 0) -
        COALESCE((SELECT SUM(p.amount) FROM payments p
          WHERE p.hotel_id = h.id AND p.kind = 'hotel' AND p.deleted_at IS NULL), 0) AS balance
     FROM hotels h
     LEFT JOIN bookings b ON b.hotel_id = h.id AND b.deleted_at IS NULL
     WHERE h.deleted_at IS NULL ${includeArchived ? '' : 'AND h.archived = 0'}
     GROUP BY h.id
     ORDER BY h.name COLLATE NOCASE`,
  );
}

export async function getDashboardSummary(month = currentMonthKey()): Promise<DashboardSummary> {
  const db = await initializeDatabase();
  const { start, end } = monthBounds(month);
  const settings = await db.getAllAsync<{ key: string; value_json: string }>(
    'SELECT key, value_json FROM settings',
  );
  const settingMap = new Map(settings.map((setting) => [setting.key, JSON.parse(setting.value_json) as unknown]));
  const revenueBasis = settingMap.get('revenue_basis') === 'collected' ? 'collected' : 'invoiced';
  const commissionBasis = settingMap.get('commission_basis') === 'revenue' ? 'revenue' : 'margin';
  const monthBasis = settingMap.get('month_basis') === 'created' ? 'created' : 'arrival';
  const bookingDate = monthBasis === 'created' ? 'substr(created_at, 1, 10)' : 'arrival_date';
  const monthColumn = monthBasis === 'created' ? "substr(b.created_at, 1, 10)" : 'b.arrival_date';
  const commissionBase = commissionBasis === 'revenue' ? 'b.total_price' : '(b.total_price - b.hotel_cost)';

  const invoiced = await db.getFirstAsync<{ revenue: number; hotelCost: number; count: number }>(
    `SELECT COALESCE(SUM(total_price), 0) AS revenue,
      COALESCE(SUM(hotel_cost), 0) AS hotelCost, COUNT(*) AS count
     FROM bookings
     WHERE deleted_at IS NULL AND status != 'cancelled' AND ${bookingDate} BETWEEN ? AND ?`,
    start,
    end,
  );
  const collections = await db.getFirstAsync<{ amount: number }>(
    `SELECT COALESCE(SUM(p.amount), 0) AS amount FROM payments p
     JOIN bookings b ON b.id = p.booking_id
     WHERE p.deleted_at IS NULL AND b.deleted_at IS NULL AND b.status != 'cancelled'
       AND p.kind = 'client' AND p.pay_date BETWEEN ? AND ?`,
    start,
    end,
  );
  const hotelPayments = await db.getFirstAsync<{ amount: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS amount FROM payments
     WHERE deleted_at IS NULL AND kind = 'hotel' AND pay_date BETWEEN ? AND ?`,
    start,
    end,
  );
  const commissionTotals = await db.getFirstAsync<{ earned: number; due: number }>(
    `WITH month_counts AS (
       SELECT b.source_id, COUNT(*) AS bookings FROM bookings b
       WHERE b.deleted_at IS NULL AND b.status != 'cancelled' AND ${monthColumn} BETWEEN ? AND ?
       GROUP BY b.source_id
     ),
     rates AS (
       SELECT s.id, COALESCE((SELECT t.rate_bp FROM source_tiers t
         WHERE t.source_id = s.id AND t.deleted_at IS NULL AND t.min_bookings <= COALESCE(mc.bookings, 0)
         ORDER BY t.min_bookings DESC LIMIT 1), s.base_rate_bp) AS rate_bp
       FROM sources s LEFT JOIN month_counts mc ON mc.source_id = s.id
       WHERE s.deleted_at IS NULL
     ),
     commission_rows AS (
       SELECT b.source_id,
         CASE WHEN (${commissionBase} * r.rate_bp) < 0
           THEN -CAST((ABS(${commissionBase} * r.rate_bp) + 5000) / 10000 AS INTEGER)
           ELSE CAST((${commissionBase} * r.rate_bp + 5000) / 10000 AS INTEGER)
         END AS commission
       FROM bookings b JOIN rates r ON r.id = b.source_id
       WHERE b.deleted_at IS NULL AND b.status != 'cancelled' AND ${monthColumn} BETWEEN ? AND ?
     ),
     earned AS (SELECT source_id, SUM(commission) AS amount FROM commission_rows GROUP BY source_id),
     paid AS (
       SELECT source_id, SUM(amount) AS amount FROM payments
       WHERE deleted_at IS NULL AND kind = 'commission' AND month_key = ? GROUP BY source_id
     ),
     snapshots AS (
       SELECT source_id, amount FROM commission_snapshots WHERE month_key = ?
     )
     SELECT COALESCE(SUM(COALESCE(snap.amount, e.amount, 0)), 0) AS earned,
       COALESCE(SUM(COALESCE(snap.amount, e.amount, 0) - COALESCE(p.amount, 0)), 0) AS due
     FROM rates r LEFT JOIN earned e ON e.source_id = r.id
       LEFT JOIN paid p ON p.source_id = r.id
       LEFT JOIN snapshots snap ON snap.source_id = r.id`,
    start,
    end,
    start,
    end,
    month,
    month,
  );
  const commissionPayouts = await db.getFirstAsync<{ amount: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS amount FROM payments
     WHERE deleted_at IS NULL AND kind = 'commission' AND pay_date BETWEEN ? AND ?`,
    start,
    end,
  );
  const outstanding = await db.getFirstAsync<{ amount: number }>(
    `SELECT COALESCE(SUM(b.total_price - COALESCE(p.paid, 0)), 0) AS amount
     FROM bookings b LEFT JOIN (
       SELECT booking_id, SUM(amount) AS paid FROM payments
       WHERE kind = 'client' AND deleted_at IS NULL GROUP BY booking_id
     ) p ON p.booking_id = b.id
     WHERE b.deleted_at IS NULL AND b.status != 'cancelled'`,
  );

  const hotels = await listHotels();
  const recentBookings = await listRecentBookings();
  const revenue = revenueBasis === 'collected' ? (collections?.amount ?? 0) : (invoiced?.revenue ?? 0);
  const cost = revenueBasis === 'collected' ? (hotelPayments?.amount ?? 0) : (invoiced?.hotelCost ?? 0);
  const commissionExpense = revenueBasis === 'collected'
    ? (commissionPayouts?.amount ?? 0)
    : (commissionTotals?.earned ?? 0);
  const profit = revenue - cost - commissionExpense;
  const hotelBalance = hotels.reduce((sum, hotel) => sum + hotel.balance, 0);

  return {
    month,
    revenue,
    collected: collections?.amount ?? 0,
    hotelPayments: hotelPayments?.amount ?? 0,
    hotelCost: invoiced?.hotelCost ?? 0,
    commissionDue: commissionTotals?.due ?? 0,
    commissionExpense,
    profit,
    bookingCount: invoiced?.count ?? 0,
    outstanding: outstanding?.amount ?? 0,
    hotelBalance,
    revenueBasis,
    hotels,
    recentBookings,
  };
}

export async function createBooking(input: NewBooking): Promise<string> {
  if (!input.clientName.trim()) throw new Error('أدخل اسم العميل.');
  if (input.clientPhone.trim() && !/^01[0125]\d{8}$/.test(input.clientPhone.trim())) throw new Error('أدخل رقم هاتف مصري صحيحاً من 11 رقماً.');
  if (!input.hotelId) throw new Error('اختر الفندق.');
  if (!isValidIsoDate(input.arrivalDate)) throw new Error('أدخل تاريخ وصول صحيحاً.');
  if (!Number.isSafeInteger(input.totalPrice) || input.totalPrice <= 0) throw new Error('أدخل إجمالي الحجز بشكل صحيح.');
  if (!Number.isSafeInteger(input.hotelCost) || input.hotelCost < 0) throw new Error('أدخل تكلفة الفندق بشكل صحيح.');
  if (!Number.isSafeInteger(input.paidNow) || input.paidNow < 0) throw new Error('أدخل المبلغ المدفوع بشكل صحيح.');
  if (input.paidNow > 0) {
    const paymentError = validateClientPayment(input.totalPrice, 0, input.paidNow);
    if (paymentError) throw new Error(paymentError);
    getPaymentDate(input.paymentDate);
  }
  if (![input.nights, input.rooms, input.guests].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('أدخل عدد الليالي والغرف والأفراد بشكل صحيح.');
  }
  const db = await initializeDatabase();
  const id = newId();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    await assertCommissionMonthOpen(db, await bookingMonthKey(db, input.arrivalDate, timestamp));
    await db.runAsync(
      `INSERT INTO bookings
       (id, client_name, client_phone, hotel_id, source_id, arrival_date, nights, rooms, guests,
        total_price, hotel_cost, status, notes, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, NULL)`,
      id,
      input.clientName.trim(),
      input.clientPhone.trim(),
      input.hotelId,
      input.sourceId,
      input.arrivalDate,
      input.nights,
      input.rooms,
      input.guests,
      input.totalPrice,
      input.hotelCost,
      input.notes,
      timestamp,
      timestamp,
    );
    if (input.paidNow > 0) {
      const method = await getPaymentMethod(db, input.paymentMethod);
      const paymentId = newId();
      await db.runAsync(
        `INSERT INTO payments
         (id, kind, amount, pay_date, method, booking_id, hotel_id, source_id, month_key, note,
          created_at, updated_at, deleted_at)
         VALUES (?, 'client', ?, ?, ?, ?, NULL, NULL, NULL, '', ?, ?, NULL)`,
        paymentId,
        input.paidNow,
        getPaymentDate(input.paymentDate),
        method,
        id,
        timestamp,
        timestamp,
      );
      await db.runAsync(
        'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
        newId(),
        'payment',
        paymentId,
        'insert',
        timestamp,
      );
    }
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(),
      'booking',
      id,
      'insert',
      timestamp,
    );
  });
  return id;
}

export async function getBookingDetails(id: string): Promise<BookingDetails | null> {
  const db = await initializeDatabase();
  return (await db.getFirstAsync<BookingDetails>(
    `SELECT b.id, b.client_name, b.client_phone, b.hotel_id, b.source_id, b.arrival_date,
      b.nights, b.rooms, b.guests, b.total_price, b.hotel_cost, b.status, b.archived, b.notes,
      COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS paid
     FROM bookings b
     LEFT JOIN payments p ON p.booking_id = b.id AND p.deleted_at IS NULL
     WHERE b.id = ? AND b.deleted_at IS NULL
     GROUP BY b.id`,
    id,
  )) ?? null;
}

export async function updateBooking(id: string, input: Omit<NewBooking, 'paidNow'>): Promise<void> {
  if (!input.clientName.trim()) throw new Error('أدخل اسم العميل.');
  if (input.clientPhone.trim() && !/^01[0125]\d{8}$/.test(input.clientPhone.trim())) throw new Error('أدخل رقم هاتف مصري صحيحاً من 11 رقماً.');
  if (!input.hotelId) throw new Error('اختر الفندق.');
  if (!isValidIsoDate(input.arrivalDate)) throw new Error('أدخل تاريخ وصول صحيحاً.');
  if (![input.nights, input.rooms, input.guests].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('أدخل عدد الليالي والغرف والأفراد بشكل صحيح.');
  }
  if (!Number.isSafeInteger(input.totalPrice) || input.totalPrice <= 0) throw new Error('أدخل إجمالي الحجز بشكل صحيح.');
  if (!Number.isSafeInteger(input.hotelCost) || input.hotelCost < 0) throw new Error('أدخل تكلفة الفندق بشكل صحيح.');

  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const booking = await db.getFirstAsync<{ status: string; archived: number; arrival_date: string; created_at: string }>(
      'SELECT status, archived, arrival_date, created_at FROM bookings WHERE id = ? AND deleted_at IS NULL',
      id,
    );
    if (!booking) throw new Error('الحجز غير موجود.');
    if (booking.archived) throw new Error('لا يمكن تعديل حجز مؤرشف.');
    if (booking.status !== 'confirmed') throw new Error('يمكن تعديل الحجوزات المؤكدة فقط.');
    const oldMonth = await bookingMonthKey(db, booking.arrival_date, booking.created_at);
    await assertCommissionMonthOpen(db, oldMonth);
    const updatedMonth = await bookingMonthKey(db, input.arrivalDate, booking.created_at);
    if (updatedMonth !== oldMonth) await assertCommissionMonthOpen(db, updatedMonth);
    const payments = await db.getFirstAsync<{ amount: number }>(
      `SELECT COALESCE(SUM(amount), 0) AS amount FROM payments
       WHERE booking_id = ? AND kind = 'client' AND deleted_at IS NULL`,
      id,
    );
    if ((payments?.amount ?? 0) > input.totalPrice) {
      throw new Error('لا يمكن خفض إجمالي الحجز عن إجمالي ما دفعه العميل.');
    }
    await db.runAsync(
      `UPDATE bookings SET client_name = ?, client_phone = ?, hotel_id = ?, source_id = ?,
        arrival_date = ?, nights = ?, rooms = ?, guests = ?, total_price = ?, hotel_cost = ?,
        notes = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`,
      input.clientName.trim(), input.clientPhone.trim(), input.hotelId, input.sourceId,
      input.arrivalDate, input.nights, input.rooms, input.guests, input.totalPrice, input.hotelCost,
      input.notes.trim(), timestamp, id,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'booking', id, 'update', timestamp,
    );
  });
}

export async function archiveBooking(id: string, archived = true): Promise<void> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'UPDATE bookings SET archived = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND archived != ?',
      archived ? 1 : 0, timestamp, id, archived ? 1 : 0,
    );
    if (result.changes === 0) throw new Error('الحجز غير موجود أو لم تتغير حالته.');
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'booking', id, archived ? 'archive' : 'restore', timestamp,
    );
  });
}

export async function getBooking(id: string): Promise<BookingRow | null> {
  const db = await initializeDatabase();
  const row = await db.getFirstAsync<BookingRow>(
    `SELECT b.id, b.client_name, b.client_phone, b.hotel_id, h.name AS hotel_name,
      b.arrival_date, b.status, b.archived, b.total_price, b.hotel_cost,
      COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS paid,
      b.total_price - COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS balance
     FROM bookings b JOIN hotels h ON h.id = b.hotel_id
     LEFT JOIN payments p ON p.booking_id = b.id AND p.deleted_at IS NULL
     WHERE b.id = ? AND b.deleted_at IS NULL GROUP BY b.id`,
    id,
  );
  return row ?? null;
}

export async function changeBookingStatus(id: string, status: 'confirmed' | 'completed' | 'cancelled'): Promise<void> {
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const booking = await db.getFirstAsync<{ arrival_date: string; created_at: string }>(
      'SELECT arrival_date, created_at FROM bookings WHERE id = ? AND deleted_at IS NULL AND archived = 0',
      id,
    );
    if (!booking) throw new Error('الحجز غير موجود.');
    await assertCommissionMonthOpen(db, await bookingMonthKey(db, booking.arrival_date, booking.created_at));
    const result = await db.runAsync(
      'UPDATE bookings SET status = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL AND archived = 0',
      status,
      timestamp,
      id,
    );
    if (result.changes === 0) throw new Error('الحجز غير موجود.');
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'booking', id, 'update', timestamp,
    );
  });
}

export async function getBookingPayments(bookingId: string): Promise<{ id: string; amount: number; pay_date: string; method: string }[]> {
  const db = await initializeDatabase();
  return db.getAllAsync(
    `SELECT id, amount, pay_date, method FROM payments
     WHERE booking_id = ? AND kind = 'client' AND deleted_at IS NULL
     ORDER BY pay_date DESC`,
    bookingId,
  );
}

export async function recordClientPayment(bookingId: string, amount: number, method?: string, payDate?: string): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('أدخل مبلغاً صحيحاً أكبر من صفر.');
  const paymentDate = getPaymentDate(payDate);
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    const paymentMethod = await getPaymentMethod(db, method);
    const booking = await db.getFirstAsync<{ total_price: number; status: string; archived: number }>(
      'SELECT total_price, status, archived FROM bookings WHERE id = ? AND deleted_at IS NULL',
      bookingId,
    );
    if (!booking) throw new Error('الحجز غير موجود.');
    if (booking.archived) throw new Error('لا يمكن تسجيل دفعة على حجز مؤرشف.');
    if (booking.status === 'cancelled') throw new Error('لا يمكن تسجيل دفعة على حجز ملغي.');
    const paymentTotal = await db.getFirstAsync<{ amount: number }>(
      "SELECT COALESCE(SUM(amount), 0) AS amount FROM payments WHERE booking_id = ? AND kind = 'client' AND deleted_at IS NULL",
      bookingId,
    );
    if ((paymentTotal?.amount ?? 0) + amount > booking.total_price) {
      throw new Error('المبلغ يتجاوز الرصيد المستحق من العميل.');
    }
    const id = newId();
    await db.runAsync(
      `INSERT INTO payments
       (id, kind, amount, pay_date, method, booking_id, note, created_at, updated_at, deleted_at)
       VALUES (?, 'client', ?, ?, ?, ?, '', ?, ?, NULL)`,
      id,
      amount,
      paymentDate,
      paymentMethod,
      bookingId,
      timestamp,
      timestamp,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'payment', id, 'insert', timestamp,
    );
  });
}

export async function getHotel(hotelId: string): Promise<HotelRow | null> {
  const rows = await listHotels(true);
  return rows.find((hotel) => hotel.id === hotelId) ?? null;
}

export async function listHotelBookings(hotelId: string): Promise<BookingRow[]> {
  const db = await initializeDatabase();
  return db.getAllAsync<BookingRow>(
    `SELECT b.id, b.client_name, b.client_phone, b.hotel_id, h.name AS hotel_name,
      b.arrival_date, b.status, b.archived, b.total_price, b.hotel_cost,
      COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS paid,
      b.total_price - COALESCE(SUM(CASE WHEN p.kind = 'client' THEN p.amount ELSE 0 END), 0) AS balance
     FROM bookings b JOIN hotels h ON h.id = b.hotel_id
     LEFT JOIN payments p ON p.booking_id = b.id AND p.deleted_at IS NULL
     WHERE b.hotel_id = ? AND b.deleted_at IS NULL
     GROUP BY b.id ORDER BY b.arrival_date DESC`,
    hotelId,
  );
}

export async function listHotelPayments(hotelId: string): Promise<{ id: string; amount: number; pay_date: string; method: string }[]> {
  const db = await initializeDatabase();
  return db.getAllAsync(
    `SELECT id, amount, pay_date, method FROM payments
     WHERE hotel_id = ? AND kind = 'hotel' AND deleted_at IS NULL
     ORDER BY pay_date DESC`,
    hotelId,
  );
}

export async function recordHotelPayment(hotelId: string, amount: number, method?: string, payDate?: string): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('أدخل مبلغاً صحيحاً أكبر من صفر.');
  const paymentDate = getPaymentDate(payDate);
  const db = await initializeDatabase();
  const timestamp = nowIso();
  const id = newId();
  await db.withTransactionAsync(async () => {
    const paymentMethod = await getPaymentMethod(db, method);
    await db.runAsync(
      `INSERT INTO payments
       (id, kind, amount, pay_date, method, hotel_id, note, created_at, updated_at, deleted_at)
       VALUES (?, 'hotel', ?, ?, ?, ?, '', ?, ?, NULL)`,
      id, amount, paymentDate, paymentMethod, hotelId, timestamp, timestamp,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'payment', id, 'insert', timestamp,
    );
  });
}

export async function recordCommissionPayment(sourceId: string, month: string, amount: number, method?: string, payDate?: string): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('أدخل مبلغاً صحيحاً أكبر من صفر.');
  const paymentDate = getPaymentDate(payDate);
  const db = await initializeDatabase();
  const timestamp = nowIso();
  const paymentId = newId();
  await db.withTransactionAsync(async () => {
    const source = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM sources WHERE id = ? AND deleted_at IS NULL',
      sourceId,
    );
    if (!source) throw new Error('المصدر غير موجود.');
    const report = await getReportRows(month);
    const commission = report.sources.find((row) => row.id === sourceId);
    if (!commission) throw new Error('لا توجد عمولة مستحقة لهذا المصدر في الشهر المحدد.');
    const paid = await db.getFirstAsync<{ amount: number }>(
      `SELECT COALESCE(SUM(amount), 0) AS amount FROM payments
       WHERE source_id = ? AND month_key = ? AND kind = 'commission' AND deleted_at IS NULL`,
      sourceId,
      month,
    );
    if ((paid?.amount ?? 0) + amount > commission.commission) {
      throw new Error('مبلغ الصرف يتجاوز العمولة المستحقة لهذا الشهر.');
    }
    const paymentMethod = await getPaymentMethod(db, method);
    await db.runAsync(
      `INSERT INTO payments
       (id, kind, amount, pay_date, method, source_id, month_key, note, created_at, updated_at, deleted_at)
       VALUES (?, 'commission', ?, ?, ?, ?, ?, '', ?, ?, NULL)`,
      paymentId, amount, paymentDate, paymentMethod, sourceId, month, timestamp, timestamp,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(), 'payment', paymentId, 'insert', timestamp,
    );
  });
}

export async function getSettings(): Promise<Record<string, unknown>> {
  const db = await initializeDatabase();
  const rows = await db.getAllAsync<{ key: string; value_json: string }>('SELECT key, value_json FROM settings');
  return Object.fromEntries(rows.map((row) => [row.key, JSON.parse(row.value_json) as unknown]));
}

export async function updateSetting(key: string, value: unknown): Promise<void> {
  let settingValue = value;
  if (key === 'payment_methods') {
    if (!Array.isArray(value) || value.some((method) => typeof method !== 'string')) {
      throw new Error('طرق الدفع يجب أن تكون قائمة نصوص.');
    }
    const methods = [...new Set(value.map((method: string) => method.trim()).filter(Boolean))];
    if (methods.length === 0) throw new Error('أضف طريقة دفع واحدة على الأقل.');
    settingValue = methods;
  }
  const db = await initializeDatabase();
  const timestamp = nowIso();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
      key,
      JSON.stringify(settingValue),
      timestamp,
    );
    await db.runAsync(
      'INSERT INTO change_log (id, entity, entity_id, op, changed_at) VALUES (?, ?, ?, ?, ?)',
      newId(),
      'settings',
      key,
      'update',
      timestamp,
    );
  });
}

export async function getSources(): Promise<{ id: string; name: string; kind: string; base_rate_bp: number }[]> {
  const db = await initializeDatabase();
  return db.getAllAsync(
    'SELECT id, name, kind, base_rate_bp FROM sources WHERE deleted_at IS NULL AND active = 1 ORDER BY name',
  );
}

export async function getSourceDetails(sourceId: string): Promise<{
  id: string;
  name: string;
  kind: 'salesperson' | 'broker' | 'direct';
  phone: string;
  base_rate_bp: number;
  tiers: { min_bookings: number; rate_bp: number }[];
} | null> {
  const db = await initializeDatabase();
  const source = await db.getFirstAsync<{
    id: string;
    name: string;
    kind: 'salesperson' | 'broker' | 'direct';
    phone: string;
    base_rate_bp: number;
  }>(
    'SELECT id, name, kind, phone, base_rate_bp FROM sources WHERE id = ? AND deleted_at IS NULL',
    sourceId,
  );
  if (!source) return null;
  const tiers = await db.getAllAsync<{ min_bookings: number; rate_bp: number }>(
    `SELECT min_bookings, rate_bp FROM source_tiers
     WHERE source_id = ? AND deleted_at IS NULL ORDER BY min_bookings`,
    sourceId,
  );
  return { ...source, tiers };
}
