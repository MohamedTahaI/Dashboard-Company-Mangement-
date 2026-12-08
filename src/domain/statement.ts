export type HotelStatementInput = {
  bookings: number;
  totalSales: number;
  totalCost: number;
  remitted: number;
};

export type HotelStatement = HotelStatementInput & { balance: number };

export function createHotelStatement(input: HotelStatementInput): HotelStatement {
  return { ...input, balance: input.totalCost - input.remitted };
}

export type SourceStatementInput = {
  bookings: number;
  baseTotal: number;
  rateBp: number;
  commission: number;
  paid: number;
};

export type SourceStatement = SourceStatementInput & { due: number };

export function createSourceStatement(input: SourceStatementInput): SourceStatement {
  return { ...input, due: input.commission - input.paid };
}
