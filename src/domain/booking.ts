export function calculateBalance(totalPrice: number, clientPayments: number): number {
  return totalPrice - clientPayments;
}

export function validateClientPayment(totalPrice: number, paidAlready: number, amount: number): string | null {
  if (!Number.isSafeInteger(amount) || amount <= 0) return 'أدخل مبلغاً صحيحاً أكبر من صفر.';
  if (paidAlready + amount > totalPrice) return 'المبلغ يتجاوز الرصيد المستحق من العميل.';
  return null;
}
