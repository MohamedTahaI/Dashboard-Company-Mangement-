import { describe, expect, it } from '@jest/globals';

import { calculateBalance, validateClientPayment } from '../src/domain/booking';
import { calculateCommission, calculateCommissionDue, selectRate } from '../src/domain/commission';
import { bookingMonth, monthBounds, parseDate, shiftMonth } from '../src/domain/dates';
import { formatEgp, parseEgp, roundHalfAwayFromZero } from '../src/domain/money';
import { calculateHotelBalance, calculateOutstanding, calculateProfitSummary } from '../src/domain/summary';
import { mergeBackupDatasets, type BackupDataset } from '../src/domain/sync';

const emptyBackup = (): BackupDataset => ({
  version: 1,
  exportedAt: '2026-01-01T00:00:00.000Z',
  settings: [],
  hotels: [],
  sources: [],
  source_tiers: [],
  bookings: [],
  payments: [],
  commission_snapshots: [],
  change_log: [],
});

describe('money', () => {
  it('parses Western, Arabic, and Persian digits without floating-point money', () => {
    expect(parseEgp('1,250.75')).toBe(125075);
    expect(parseEgp('١٢٥٫٥٠')).toBe(12550);
    expect(parseEgp('۱۲۵.۵')).toBe(12550);
    expect(parseEgp('١٢٬٥٠٠')).toBe(1_250_000);
    expect(parseEgp('12.345')).toBeNull();
    expect(parseEgp('not money')).toBeNull();
  });

  it('formats integer piasters with Western digits and rounds half away from zero', () => {
    expect(formatEgp(123456)).toBe('1,234.56 ج.م');
    expect(formatEgp(-250)).toBe('-2.50 ج.م');
    expect(roundHalfAwayFromZero(5, 2)).toBe(3);
    expect(roundHalfAwayFromZero(-5, 2)).toBe(-3);
  });
});

describe('dates', () => {
  it('strictly parses dd/mm/yyyy and rejects impossible dates', () => {
    expect(parseDate('07/12/2026')).toBe('2026-12-07');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('1/2/2026')).toBeNull();
  });

  it('handles month boundaries and month basis', () => {
    expect(monthBounds('2024-02')).toEqual({ start: '2024-02-01', end: '2024-02-29' });
    expect(monthBounds('2026-02').end).toBe('2026-02-28');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(bookingMonth('2026-01-30', '2026-02-02T10:00:00.000Z', 'arrival')).toBe('2026-01');
    expect(bookingMonth('2026-01-30', '2026-02-02T10:00:00.000Z', 'created')).toBe('2026-02');
  });
});

describe('booking and commission rules', () => {
  const tiers = [{ minBookings: 10, rateBp: 700 }, { minBookings: 50, rateBp: 900 }];

  it('selects the whole-month tier at each boundary', () => {
    expect(selectRate(500, tiers, 9)).toBe(500);
    expect(selectRate(500, tiers, 10)).toBe(700);
    expect(selectRate(500, tiers, 49)).toBe(700);
    expect(selectRate(500, tiers, 50)).toBe(900);
  });

  it('applies one selected rate to all bookings and excludes cancellations', () => {
    const bookings = [
      { totalPrice: 100_000, hotelCost: 60_000 },
      { totalPrice: 200_000, hotelCost: 100_000 },
      { totalPrice: 500_000, hotelCost: 0, status: 'cancelled' as const },
    ];
    expect(calculateCommission(bookings, 700, 'margin')).toBe(9_800);
    expect(calculateCommission(bookings, 700, 'revenue')).toBe(21_000);
  });

  it('calculates balances and rejects client overpayments', () => {
    expect(calculateBalance(10_000, 4_000)).toBe(6_000);
    expect(validateClientPayment(10_000, 8_000, 2_001)).toContain('يتجاوز');
    expect(validateClientPayment(10_000, 8_000, 2_000)).toBeNull();
    expect(calculateCommissionDue(1_000, 250)).toBe(750);
    expect(calculateHotelBalance(10_000, 12_500)).toBe(-2_500);
    expect(calculateOutstanding(15_000, 2_500)).toBe(12_500);
  });
});

describe('report basis', () => {
  it('uses invoiced amounts or payments according to the selected basis', () => {
    expect(calculateProfitSummary({
      basis: 'invoiced',
      invoicedRevenue: 100_000,
      invoicedHotelCost: 60_000,
      earnedCommissions: 5_000,
      clientCollections: 45_000,
      hotelPayments: 20_000,
      commissionPayouts: 1_000,
    })).toEqual({ revenue: 100_000, cost: 60_000, commissions: 5_000, profit: 35_000 });
    expect(calculateProfitSummary({
      basis: 'collected',
      invoicedRevenue: 100_000,
      invoicedHotelCost: 60_000,
      earnedCommissions: 5_000,
      clientCollections: 45_000,
      hotelPayments: 20_000,
      commissionPayouts: 1_000,
    })).toEqual({ revenue: 45_000, cost: 20_000, commissions: 1_000, profit: 24_000 });
  });
});

describe('backup merge', () => {
  it('keeps the newest version of each row and adds rows present on either side', () => {
    const current = emptyBackup();
    current.hotels = [
      { id: 'hotel-1', name: 'Local newer', updated_at: '2026-02-02T00:00:00.000Z' },
      { id: 'hotel-2', name: 'Local only', updated_at: '2026-02-01T00:00:00.000Z' },
    ];
    const incoming = emptyBackup();
    incoming.hotels = [
      { id: 'hotel-1', name: 'Backup older', updated_at: '2026-02-01T00:00:00.000Z' },
      { id: 'hotel-3', name: 'Backup only', updated_at: '2026-02-03T00:00:00.000Z' },
    ];

    expect(mergeBackupDatasets(current, incoming).hotels).toEqual([
      current.hotels[0],
      current.hotels[1],
      incoming.hotels[1],
    ]);
  });

  it('applies source-tier deletion events unless a later tier revision exists', () => {
    const current = emptyBackup();
    current.source_tiers = [
      { id: 'removed', updated_at: '2026-02-01T00:00:00.000Z' },
      { id: 'recreated', updated_at: '2026-02-04T00:00:00.000Z' },
    ];
    const incoming = emptyBackup();
    incoming.change_log = [
      { id: 'delete-1', entity: 'source_tier', entity_id: 'removed', op: 'delete', changed_at: '2026-02-02T00:00:00.000Z' },
      { id: 'delete-2', entity: 'source_tier', entity_id: 'recreated', op: 'delete', changed_at: '2026-02-03T00:00:00.000Z' },
    ];

    expect(mergeBackupDatasets(current, incoming).source_tiers).toEqual([current.source_tiers[1]]);
  });

  it('preserves demo tombstones during backup merges without removing user rows', () => {
    const current = emptyBackup();
    current.bookings = [
      { id: 'demo-booking', updated_at: '2026-02-01T00:00:00.000Z', deleted_at: null },
      { id: 'user-booking', updated_at: '2026-02-01T00:00:00.000Z', deleted_at: null },
    ];
    const incoming = emptyBackup();
    incoming.bookings = [
      { id: 'demo-booking', updated_at: '2026-02-02T00:00:00.000Z', deleted_at: '2026-02-02T00:00:00.000Z' },
    ];

    expect(mergeBackupDatasets(current, incoming).bookings).toEqual([
      incoming.bookings[0],
      current.bookings[1],
    ]);
  });
});
