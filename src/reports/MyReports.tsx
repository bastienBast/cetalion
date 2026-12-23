import { Download } from "lucide-react";
import { useCallback, useState } from "react";
import { formatDate } from "../lib/dates";
import { useLoad } from "../lib/useLoad";
import { fileName, reportPdf, saveFile } from "./reportPdf";
import { loadMyReports, type MyReport } from "./reportsApi";

export function MyReports({ studentId }: { studentId: string }) {
  const { data, error } = useLoad(useCallback(() => loadMyReports(studentId), [studentId]));
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (error) return <p className="error" role="alert">Tes bulletins n'ont pas pu être chargés.</p>;
  if (!data || data.length === 0) return null;

  async function download({ content, semester }: MyReport) {
    setBusy(true);
    setFailed(false);
    try {
      saveFile(await reportPdf([{ content, draft: false }]), fileName(`Bulletin S${semester}`, content.studentName));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Mes bulletins">
      <h2>Mes bulletins</h2>
      {failed && <p className="error" role="alert">Le bulletin n'a pas pu être préparé. Vérifie ta connexion internet.</p>}
      <div className="chips">
        {data.map((report) => (
          <button key={`${report.className}-${report.semester}`} disabled={busy} onClick={() => void download(report)}>
            <Download size={16} aria-hidden /> Semestre {report.semester}{" "}
            <small>{report.className}, {formatDate(report.content.issuedOn)}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
