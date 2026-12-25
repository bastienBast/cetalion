import { expect, test } from "vitest";
import { buildReports, type ClassRecords, sameContent } from "./content";

const grade = (studentId: string, courseId: string, score: number | null, over = {}) => ({
  studentId, courseId, score, semester: 1, absent: score === null, exempt: false, maxScore: 20, coefficient: 1, published: true, ...over,
});
const records = (over: Partial<ClassRecords> = {}): ClassRecords => ({
  className: "BTS CG1",
  session: "2026/2028",
  school: { name: "CFA Exemple", address: "", postalCity: "", signingCity: "Clermont-Ferrand", email: "", phone: "", legal: "" },
  students: [{ id: "a", fullName: "Alix", enrolled: true }, { id: "b", fullName: "Bo", enrolled: true }],
  courses: [
    { id: "compta", subject: "Comptabilité", coefficient: 4, trainer: "Camille Exemple" },
    { id: "droit", subject: "Droit", coefficient: 1, trainer: null },
    { id: "sport", subject: "Sport", coefficient: 1, trainer: null },
  ],
  grades: [
    grade("a", "compta", 12), grade("a", "compta", 9, { maxScore: 10, coefficient: 2 }), grade("a", "droit", 10),
    grade("b", "compta", 8), grade("b", "droit", null),
  ],
  appreciations: [{ studentId: "a", courseId: "compta", semester: 1, comment: "Bien" }],
  ...over,
});
const build = (data: ClassRecords, semester = 1) => buildReports(data, semester, { a: "Bon semestre" }, "2027-01-29");

test("calcule les moyennes de l'étudiant et de la classe", () => {
  const { reports } = build(records());
  const { content } = reports[0];
  // Comptabilité : (12 + 18 × 2) / 3 = 16. Générale : (16 × 4 + 10) / 5 = 14,8.
  expect(content.subjects).toEqual([
    { name: "Comptabilité", trainer: "Camille Exemple", coefficient: 4, average: 16, classAverage: 12, comment: "Bien" },
    { name: "Droit", trainer: null, coefficient: 1, average: 10, classAverage: 10, comment: "" },
  ]);
  expect(content.average).toBeCloseTo(14.8);
  expect(content.classAverage).toBeCloseTo((14.8 + 8) / 2);
  expect(content.comment).toBe("Bon semestre");
  expect(content.issuedOn).toBe("2027-01-29");
});

test("une absence laisse la matière sans moyenne, sans compter zéro", () => {
  const { content } = build(records()).reports[1];
  expect(content.subjects[1]).toMatchObject({ name: "Droit", average: null, absent: true, classAverage: 10 });
  expect(content.average).toBe(8);
});

const exempt = (studentId: string, courseId: string, over = {}) =>
  grade(studentId, courseId, null, { absent: false, exempt: true, ...over });

test("un examen dispensé ne compte pas dans la moyenne de la matière", () => {
  const { content } = build(records({ grades: [...records().grades, exempt("b", "compta", { coefficient: 3 })] })).reports[1];
  expect(content.subjects[0]).toMatchObject({ name: "Comptabilité", average: 8 });
  expect(content.average).toBe(8);
});

test("une matière entièrement dispensée disparaît du bulletin de cet étudiant seulement", () => {
  const { reports } = build(records({ grades: [grade("a", "compta", 12), grade("a", "droit", 10), grade("b", "compta", 8), exempt("b", "droit")] }));
  expect(reports[0].content.subjects.map((subject) => subject.name)).toEqual(["Comptabilité", "Droit"]);
  expect(reports[1].content.subjects.map((subject) => subject.name)).toEqual(["Comptabilité"]);
  expect(reports[1].missing).toEqual(["Comptabilité"]);
  expect(reports[1].content.average).toBe(8);
});

test("une absence à un autre examen garde la matière sur le bulletin", () => {
  const { content } = build(records({ grades: [...records().grades, exempt("b", "droit")] })).reports[1];
  expect(content.subjects[1]).toMatchObject({ name: "Droit", average: null });
});

test("une absence n'est pas signalée quand la matière a une moyenne ou n'a rien de saisi", () => {
  const { reports } = build(records({ grades: [grade("a", "compta", 12), grade("a", "compta", null), grade("b", "droit", 9)] }));
  expect(reports[0].content.subjects[0]).not.toHaveProperty("absent");
  expect(reports[0].content.subjects[1]).toMatchObject({ name: "Droit", average: null });
  expect(reports[0].content.subjects[1]).not.toHaveProperty("absent");
});

test("signale ce qui manque : appréciations, notes non publiées, matières sans note", () => {
  const data = records({ grades: [...records().grades, grade("b", "droit", 4, { published: false })] });
  const result = build(data);
  expect(result.unpublished).toEqual(["Droit"]);
  expect(result.emptySubjects).toEqual(["Sport"]);
  expect(result.reports[0].missing).toEqual(["Droit"]);
  expect(result.reports[1].missing).toEqual(["Comptabilité", "Droit"]);
  expect(result.reports[1].content.average).toBe(8);
});

test("ne garde que les notes et les appréciations du semestre demandé", () => {
  const data = records({
    grades: [grade("a", "compta", 10), grade("a", "compta", 14, { semester: 2 })],
  });
  const { content } = build(data, 2).reports[0];
  expect(content.subjects).toMatchObject([{ name: "Comptabilité", average: 14, comment: "" }]);
  expect(content.average).toBe(14);
});

test("un étudiant sans aucune note a un bulletin vide, sans erreur", () => {
  const { content } = build(records({ grades: [grade("a", "compta", 10)] })).reports[1];
  expect(content.average).toBeNull();
});

test("compare deux contenus sans tenir compte de la date ni de l'ordre des clés", () => {
  const { content } = build(records()).reports[0];
  const stored = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(content).reverse())));
  expect(sameContent(content, { ...stored, issuedOn: "2027-02-01" })).toBe(true);
  expect(sameContent(content, { ...stored, average: 3 })).toBe(false);
});

test("un étudiant parti compte seulement pour le semestre où il a été noté", () => {
  const before = build(records());
  const data = records({
    students: [{ id: "a", fullName: "Alix", enrolled: true }, { id: "b", fullName: "Bo", enrolled: false }],
  });
  const { reports } = build(data);
  expect(reports.map((report) => [report.studentId, report.enrolled])).toEqual([["a", true], ["b", false]]);
  // Le bulletin déjà publié des autres ne change pas après un départ.
  expect(sameContent(reports[0].content, before.reports[0].content)).toBe(true);
  expect(build(data, 2).reports.map((report) => report.studentId)).toEqual(["a"]);
});
