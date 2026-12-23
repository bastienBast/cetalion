import { parseGrade, parsePastedColumn } from "./gradeInput";

test("lit une note avec une virgule ou un point", () => {
  expect(parseGrade("14,5", 20)).toEqual({ ok: true, value: { score: 14.5, absent: false, exempt: false } });
  expect(parseGrade("14.5", 20)).toEqual({ ok: true, value: { score: 14.5, absent: false, exempt: false } });
});

test("lit une absence et une cellule vide", () => {
  expect(parseGrade(" ABS ", 20)).toEqual({ ok: true, value: { score: null, absent: true, exempt: false } });
  expect(parseGrade("absent", 20)).toEqual({ ok: true, value: { score: null, absent: true, exempt: false } });
  expect(parseGrade("", 20)).toEqual({ ok: true, value: { score: null, absent: false, exempt: false } });
});

test("lit une dispense, comme dans les anciens fichiers", () => {
  for (const text of ["x", "X", "disp", "DISP.", "Dispensé", "dispensée", "dispense"]) {
    expect(parseGrade(text, 20)).toEqual({ ok: true, value: { score: null, absent: false, exempt: true } });
  }
});

test("refuse une note hors du barème", () => {
  expect(parseGrade("25", 20)).toEqual({ ok: false, message: "La note doit être entre 0 et 20." });
  expect(parseGrade("-1", 20)).toEqual({ ok: false, message: "La note doit être entre 0 et 20." });
  expect(parseGrade("25", 40).ok).toBe(true);
});

test("refuse trois décimales et du texte", () => {
  expect(parseGrade("12,345", 20).ok).toBe(false);
  expect(parseGrade("douze", 20).ok).toBe(false);
  expect(parseGrade("1e1", 20).ok).toBe(false);
});

test("lit une colonne copiée depuis Excel", () => {
  expect(parsePastedColumn("12\r\n\r\nabs\r\n", 3, 20)).toEqual({
    ok: true,
    value: [
      { score: 12, absent: false, exempt: false },
      { score: null, absent: false, exempt: false },
      { score: null, absent: true, exempt: false },
    ],
  });
});

test("refuse une colonne plus longue que la classe", () => {
  expect(parsePastedColumn("12\n13\n14", 2, 20)).toEqual({
    ok: false,
    message: "3 notes collées pour 2 étudiants.",
  });
});

test("désigne la ligne fautive", () => {
  expect(parsePastedColumn("12\n25", 2, 20)).toEqual({
    ok: false,
    message: "Ligne 2 : La note doit être entre 0 et 20.",
  });
});

test("refuse plusieurs colonnes", () => {
  expect(parsePastedColumn("12\t13", 2, 20)).toEqual({
    ok: false,
    message: "Copie une seule colonne de notes à la fois.",
  });
});
