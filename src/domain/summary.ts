export type ReportBasis = 'invoiced' | 'collected';

export type ProfitInputs = {
  basis: ReportBasis;
  invoicedRevenue: number;
  invoicedHotelCost: number;
  earnedCommissions: number;
  clientCollections: number;
  hotelPayments: number;
  commissionPayouts: number;
};

export type ProfitSummary = { revenue: number; cost: number; commissions: number; profit: number };

export function calculateProfitSummary(input: ProfitInputs): ProfitSummary {
  const revenue = input.basis === 'invoiced' ? input.invoicedRevenue : input.clientCollections;
  const cost = input.basis === 'invoiced' ? input.invoicedHotelCost : input.hotelPayments;
  const commissions = input.basis === 'invoiced' ? input.earnedCommissions : input.commissionPayouts;
  return { revenue, cost, commissions, profit: revenue - cost - commissions };
}

export function calculateHotelBalance(hotelCost: number, hotelPayments: number): number {
  return hotelCost - hotelPayments;
}

export function calculateOutstanding(totalPrice: number, clientPayments: number): number {
  return totalPrice - clientPayments;
}
