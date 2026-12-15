/** Geçerli (sağlaması tutan) T.C. numarası. */
export function tc(n: number): string {
  const h = [...String(100000000 + n)].map(Number);
  const tek = h[0]! + h[2]! + h[4]! + h[6]! + h[8]!;
  const cift = h[1]! + h[3]! + h[5]! + h[7]!;
  h.push((((tek * 7 - cift) % 10) + 10) % 10);
  h.push(h.reduce((a, b) => a + b, 0) % 10);
  return h.join('');
}
