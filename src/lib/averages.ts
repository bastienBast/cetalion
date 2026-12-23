export type WeightedScore = {
  score: number | null;
  maxScore: number;
  absent: boolean;
  coefficient: number;
};

/** Moyenne pondérée sur 20, sans arrondi. Les absences et les cases vides ne comptent pas. */
export function weightedAverage(items: WeightedScore[]): number | null {
  let total = 0;
  let coefficients = 0;
  for (const { score, maxScore, absent, coefficient } of items) {
    if (score === null || absent) continue;
    total += ((score * 20) / maxScore) * coefficient;
    coefficients += coefficient;
  }
  return coefficients > 0 ? total / coefficients : null;
}

/** Moyenne simple des semestres qui ont déjà une moyenne. */
export function diplomaAverage(semesterAverages: (number | null)[]): number | null {
  const known = semesterAverages.filter((average) => average !== null);
  return known.length > 0 ? known.reduce((sum, average) => sum + average, 0) / known.length : null;
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Affiche une moyenne avec deux décimales, par exemple « 12,33 ». */
export function formatScore(value: number | null): string {
  return value === null ? "–" : round(value).toFixed(2).replace(".", ",");
}

/** Affiche une note telle qu'on la saisit, par exemple « 14,5 ». */
export function formatGrade(value: number | null): string {
  return value === null ? "" : String(round(value)).replace(".", ",");
}
