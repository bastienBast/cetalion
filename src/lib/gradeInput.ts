import { formatGrade } from "./averages";

export type GradeValue = { score: number | null; absent: boolean; exempt: boolean };
export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

export function parseGrade(text: string, maxScore: number): Parsed<GradeValue> {
  const clean = text.trim().toLowerCase();
  if (clean === "") return { ok: true, value: { score: null, absent: false, exempt: false } };
  if (clean === "abs" || clean === "absent") return { ok: true, value: { score: null, absent: true, exempt: false } };
  // « x » est la notation des anciens fichiers Excel.
  if (/^(x|disp\.?|dispens(e|é|ée))$/.test(clean)) return { ok: true, value: { score: null, absent: false, exempt: true } };
  if (!/^-?\d+([.,]\d+)?$/.test(clean)) {
    return { ok: false, message: "Saisis un nombre, « abs » (absence) ou « disp » (dispense)." };
  }
  const score = Number(clean.replace(",", "."));
  if (score < 0 || score > maxScore) {
    return { ok: false, message: `La note doit être entre 0 et ${formatGrade(maxScore)}.` };
  }
  if (/[.,]\d{3,}$/.test(clean)) return { ok: false, message: "Deux décimales au maximum." };
  return { ok: true, value: { score, absent: false, exempt: false } };
}

export function parsePastedColumn(text: string, expectedRows: number, maxScore: number): Parsed<GradeValue[]> {
  if (text.includes("\t")) return { ok: false, message: "Copie une seule colonne de notes à la fois." };
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  if (lines.length > expectedRows) {
    const students = expectedRows > 1 ? "étudiants" : "étudiant";
    return { ok: false, message: `${lines.length} notes collées pour ${expectedRows} ${students}.` };
  }
  const values: GradeValue[] = [];
  for (const [index, line] of lines.entries()) {
    const parsed = parseGrade(line, maxScore);
    if (!parsed.ok) return { ok: false, message: `Ligne ${index + 1} : ${parsed.message}` };
    values.push(parsed.value);
  }
  return { ok: true, value: values };
}
