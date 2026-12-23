import type { PrintedReport } from "./ReportDocument";

/** L'outil PDF est lourd : il n'est chargé qu'au premier bulletin demandé. */
export async function reportPdf(reports: PrintedReport[]): Promise<Blob> {
  const [{ pdf }, { ReportDocument }] = await Promise.all([import("@react-pdf/renderer"), import("./ReportDocument")]);
  return pdf(ReportDocument({ reports })).toBlob();
}

export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** « Bulletin S1 - BTS CG1 - Alix.pdf », sans les caractères refusés par Windows. */
export function fileName(...parts: string[]): string {
  return `${parts.join(" - ").replace(/[\\/:*?"<>|]/g, "-")}.pdf`;
}
