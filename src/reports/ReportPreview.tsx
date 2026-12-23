import { useEffect, useState } from "react";
import { Dialog } from "../lib/Dialog";
import type { PrintedReport } from "./ReportDocument";
import { reportPdf } from "./reportPdf";

export function ReportPreview({ report, onClose }: { report: PrintedReport; onClose(): void }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = "";
    let closed = false;
    reportPdf([report]).then(
      (blob) => {
        if (closed) return;
        current = URL.createObjectURL(blob);
        setUrl(current);
      },
      () => setFailed(true),
    );
    return () => {
      closed = true;
      if (current) URL.revokeObjectURL(current);
    };
  }, [report]);

  return (
    <Dialog title={`Bulletin de ${report.content.studentName}`} onClose={onClose}>
      {failed && <p className="error" role="alert">L'aperçu n'a pas pu être préparé. Vérifie ta connexion internet.</p>}
      {!failed && !url && <p role="status">Préparation du bulletin…</p>}
      {url && <iframe className="pdf" title="Aperçu du bulletin" src={url} />}
    </Dialog>
  );
}
