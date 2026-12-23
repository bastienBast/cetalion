/** Lit un nombre positif avec une virgule ou un point, ou renvoie null. */
export function positiveNumber(text: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(value) && value > 0 && value < 1000 ? value : null;
}
