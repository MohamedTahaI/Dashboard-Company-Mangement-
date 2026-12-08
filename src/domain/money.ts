const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
const persianDigits = '۰۱۲۳۴۵۶۷۸۹';

function westernizeDigits(input: string): string {
  return Array.from(input, (character) => {
    const arabicIndex = arabicDigits.indexOf(character);
    if (arabicIndex >= 0) return String(arabicIndex);
    const persianIndex = persianDigits.indexOf(character);
    return persianIndex >= 0 ? String(persianIndex) : character;
  }).join('');
}

export function parseEgp(input: string): number | null {
  const normalized = westernizeDigits(input)
    .replace(/[٬,]/g, '')
    .replace(/[٫]/g, '.')
    .replace(/\s|جنيه|ج\.م|EGP/gi, '');
  if (!/^-?\d+(?:\.\d{0,2})?$/.test(normalized)) return null;

  const negative = normalized.startsWith('-');
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [whole = '0', fraction = ''] = unsigned.split('.');
  const piasters = Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
  if (!Number.isSafeInteger(piasters)) return null;
  return negative ? -piasters : piasters;
}

export function formatEgp(piasters: number): string {
  if (!Number.isSafeInteger(piasters)) throw new RangeError('Amount must be an integer number of piasters.');
  const negative = piasters < 0 ? '-' : '';
  const amount = Math.abs(piasters);
  const pounds = Math.floor(amount / 100);
  const fraction = String(amount % 100).padStart(2, '0');
  const formattedPounds = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(pounds);
  return `${negative}${formattedPounds}.${fraction} ج.م`;
}

export function roundHalfAwayFromZero(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    throw new RangeError('A finite numerator and positive denominator are required.');
  }
  const value = numerator / denominator;
  return Math.sign(value) * Math.floor(Math.abs(value) + 0.5);
}
