import { roundHalfAwayFromZero } from './money';

export type CommissionTier = { minBookings: number; rateBp: number };
export type CommissionBooking = { totalPrice: number; hotelCost: number; status?: 'confirmed' | 'completed' | 'cancelled' };

export function selectRate(baseRateBp: number, tiers: CommissionTier[], bookingCount: number): number {
  return tiers
    .filter((tier) => tier.minBookings <= bookingCount)
    .sort((left, right) => right.minBookings - left.minBookings)[0]?.rateBp ?? baseRateBp;
}

export function calculateCommission(
  bookings: CommissionBooking[],
  rateBp: number,
  basis: 'margin' | 'revenue',
): number {
  if (!Number.isSafeInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new RangeError('Commission rate must be a whole number of basis points from 0 to 10000.');
  }
  return bookings.reduce((total, booking) => {
    if (booking.status === 'cancelled') return total;
    const base = basis === 'margin' ? booking.totalPrice - booking.hotelCost : booking.totalPrice;
    return total + roundHalfAwayFromZero(base * rateBp, 10_000);
  }, 0);
}

export function calculateCommissionDue(commission: number, payouts: number): number {
  return commission - payouts;
}
