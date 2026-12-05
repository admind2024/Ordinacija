/**
 * Oblik imenice uz broj: 1 odgovor, 2 odgovora, 5 odgovora (21 odgovor, 22 odgovora, 11 odgovora).
 * `nekoliko` je oblik za 2–4, `mnogo` za 5 i više.
 */
export function oblik(n: number, jedan: string, nekoliko: string, mnogo: string) {
  const d = n % 10;
  const s = n % 100;
  if (d === 1 && s !== 11) return jedan;
  if (d >= 2 && d <= 4 && (s < 12 || s > 14)) return nekoliko;
  return mnogo;
}
