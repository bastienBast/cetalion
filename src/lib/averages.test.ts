import { diplomaAverage, formatGrade, formatScore, weightedAverage } from "./averages";

const s = (score: number | null, coefficient: number, absent = false, maxScore = 20) => ({
  score,
  coefficient,
  absent,
  maxScore,
});

test("pondère les notes par leur coefficient", () => {
  expect(formatScore(weightedAverage([s(12, 1), s(14.5, 2), s(11, 3)]))).toBe("12,33");
});

test("ignore les absences", () => {
  expect(weightedAverage([s(9, 1), s(null, 2, true), s(13, 3)])).toBe(12);
});

test("ramène chaque barème sur 20", () => {
  expect(weightedAverage([s(8, 1, false, 10), s(12, 1)])).toBe(14);
});

test("compte un zéro comme une note", () => {
  expect(weightedAverage([s(0, 1), s(10, 1)])).toBe(5);
});

test("ne donne aucune moyenne sans note", () => {
  expect(weightedAverage([s(null, 1), s(null, 2, true)])).toBeNull();
});

test("fait la moyenne simple des semestres notés", () => {
  expect(diplomaAverage([12, 14, null, null])).toBe(13);
  expect(diplomaAverage([null, null])).toBeNull();
});

test("affiche les nombres à la française", () => {
  expect(formatScore(null)).toBe("–");
  expect(formatScore(12)).toBe("12,00");
  expect(formatGrade(14.5)).toBe("14,5");
  expect(formatGrade(12)).toBe("12");
  expect(formatGrade(null)).toBe("");
});
