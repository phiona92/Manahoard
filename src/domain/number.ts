/** A number as people type it, with a comma or a dot, also between thousands: 1.234,50 is 1234.5 and 1.000 a thousand. Null if it is none. */
export function readNumber(s: string): number | null {
  const v = s.trim().replace(/[\s'’]|€|eur$/gi, '');
  const plain = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(v) ? v.replaceAll('.', '').replace(',', '.') : /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v) ? v.replaceAll(',', '') : v.replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}
