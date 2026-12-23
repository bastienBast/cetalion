import type { ExportCell } from "../lib/legacyExport";

/** Lit la feuille « Notes », ou la première feuille du fichier. */
export async function readSheet(file: File): Promise<unknown[][]> {
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(file);
  const sheet = sheets.find((item) => item.sheet === "Notes") ?? sheets[0];
  return sheet?.data ?? [];
}

export async function downloadSheet(name: string, sheet: string, rows: ExportCell[][]): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(rows, { sheet }).toFile(name);
}
