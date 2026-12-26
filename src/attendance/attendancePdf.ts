import { formatDate } from "../lib/dates";
import { fileName, saveFile } from "../reports/reportPdf";
import { loadSchool } from "../reports/reportsApi";
import type { SignedSheet } from "./attendanceApi";

// Sans accent dans le nom : certains navigateurs refusent les lettres accentuées.
/** Une page ou plus par séance. L'outil PDF, lourd, n'est chargé qu'à ce moment. */
export async function downloadSheets(sheets: SignedSheet[]): Promise<void> {
  const [school, { pdf }, { AttendanceDocument }] = await Promise.all([
    loadSchool(),
    import("@react-pdf/renderer"),
    import("./AttendanceDocument"),
  ]);
  const blob = await pdf(AttendanceDocument({ school, sheets })).toBlob();
  const dates = sheets.map(({ lesson }) => lesson.date).sort();
  const [first, last] = [formatDate(dates[0]), formatDate(dates[dates.length - 1])];
  saveFile(
    blob,
    sheets.length === 1
      ? fileName("Emargement", first, sheets[0].lesson.subject)
      : fileName("Emargements", first === last ? first : `${first} au ${last}`),
  );
}
