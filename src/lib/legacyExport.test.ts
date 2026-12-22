import { buildExportRows, groupAssessments, readExportRows } from "./legacyExport";

const HEADER = ["Classe", "Identifiant", "Nom", "Semestre", "Matière", "Coef.", "Note", "Barème", "Date", "Commentaire"];
const row = (login: string, note: unknown = 12, over: Record<number, unknown> = {}) => {
  const cells: unknown[] = ["BTS CG1", login, `Élève ${login}`, "Semestre 1", "Comptabilité", 4, note, 20, "2026-03-12", ""];
  for (const [index, value] of Object.entries(over)) cells[Number(index)] = value;
  return cells;
};

test("douze notes de même date donnent une évaluation", () => {
  const rows = Array.from({ length: 12 }, (_, i) => row(`E${100 + i}`, i));
  const result = readExportRows([HEADER, ...rows]);
  expect(result.errors).toEqual([]);
  expect(result.students).toHaveLength(12);
  expect(result.courses).toEqual([{ className: "BTS CG1", subject: "Comptabilité", coefficient: 4 }]);
  const assessments = groupAssessments(result.rows);
  expect(assessments).toHaveLength(1);
  expect(assessments[0]).toMatchObject({ title: "Évaluation du 12/03/2026", semester: 1, maxScore: 20, coefficient: 1 });
  expect(assessments[0].grades).toHaveLength(12);
});

test("deux notes du même étudiant le même jour donnent deux évaluations", () => {
  const { rows } = readExportRows([HEADER, row("E101", 10), row("E101", 15), row("E102", 8)]);
  const assessments = groupAssessments(rows);
  expect(assessments.map((a) => a.grades.length)).toEqual([2, 1]);
  expect(assessments[1].title).toBe("Évaluation du 12/03/2026 (2)");
  expect(new Set(assessments.map((a) => a.importKey)).size).toBe(2);
});

test("un étudiant sans note est repris sans note", () => {
  const result = readExportRows([HEADER, ["BTS CG1", "E101", "Élève", "", "", "", "", "", "", ""]]);
  expect(result.errors).toEqual([]);
  expect(result.students).toEqual([{ login: "E101", fullName: "Élève", className: "BTS CG1" }]);
  expect(result.rows).toEqual([]);
});

test("une simple liste Classe, Identifiant, Nom suffit", () => {
  const result = readExportRows([["Identifiant", "Nom", "Classe"], ["E101", "Élève", "BTS CG1"]]);
  expect(result.students).toEqual([{ login: "E101", fullName: "Élève", className: "BTS CG1" }]);
});

test("signale les colonnes manquantes", () => {
  expect(readExportRows([["Nom"], ["Élève"]]).errors[0].message).toContain("Classe, Identifiant");
  expect(readExportRows([]).errors).toHaveLength(1);
});

test("signale les lignes incohérentes avec leur numéro", () => {
  const { errors } = readExportRows([
    HEADER,
    row("E101"),
    row("", 12),
    row("e101", 12, { 2: "Autre nom" }),
    row("E102", 12, { 5: 3 }),
    row("E103", 25),
    row("E104", 12, { 3: "Semestre 7" }),
    row("E105", 12, { 8: "pas une date" }),
    row("E106", 12, { 0: "" }),
    row("E 107", 12),
  ]);
  expect(errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  expect(errors[2].message).toContain("coefficient");
});

test("signale un étudiant présent dans deux classes", () => {
  const { errors } = readExportRows([HEADER, row("E101"), row("E101", 12, { 0: "BTS CG2" })]);
  expect(errors).toHaveLength(1);
});

test("accepte les dates Excel et françaises, et les virgules", () => {
  const { rows, errors } = readExportRows([
    HEADER,
    row("E101", "14,5", { 8: new Date(Date.UTC(2026, 2, 12)) }),
    row("E102", 12, { 8: "12/03/2026" }),
  ]);
  expect(errors).toEqual([]);
  expect(rows[0]).toMatchObject({ score: 14.5, heldOn: "2026-03-12" });
  expect(rows[1].heldOn).toBe("2026-03-12");
});

test("un export relu redonne les mêmes évaluations", () => {
  const source = {
    className: "BTS CG1",
    login: "E101",
    fullName: "Élève",
    semester: 2,
    subject: "Droit",
    subjectCoefficient: 3,
    maxScore: 10,
    heldOn: "2026-04-01",
    comment: "Bien",
    title: "Contrôle 1",
    assessmentCoefficient: 2,
  };
  const exported = buildExportRows([
    { ...source, score: 7.5, absent: false },
    { ...source, login: "E102", fullName: "Autre", score: null, absent: true, comment: "" },
  ]);
  expect(exported[0].slice(0, 10)).toEqual(HEADER);
  const { rows, errors } = readExportRows(exported);
  expect(errors).toEqual([]);
  expect(groupAssessments(rows)).toMatchObject([
    {
      title: "Contrôle 1",
      coefficient: 2,
      maxScore: 10,
      semester: 2,
      grades: [
        { login: "E101", score: 7.5, absent: false, comment: "Bien" },
        { login: "E102", score: null, absent: true, comment: "" },
      ],
    },
  ]);
});
