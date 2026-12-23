import { Download, Eye } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { listClasses } from "../admin/setupApi";
import { formatScore } from "../lib/averages";
import { formatDate, today } from "../lib/dates";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import { CommentField } from "./CommentField";
import { buildReports, type Report, sameContent } from "./content";
import type { PrintedReport } from "./ReportDocument";
import { ReportPreview } from "./ReportPreview";
import { fileName, reportPdf, saveFile } from "./reportPdf";
import * as api from "./reportsApi";

type Status = "empty" | "draft" | "published" | "changed";

function ClassReports({ classId, semester }: { classId: string; semester: number }) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [records, cards] = await Promise.all([api.loadClassRecords(classId), api.loadReportCards(classId, semester)]);
      return { records, cards: new Map(cards.map((card) => [card.studentId, card])) };
    }, [classId, semester]),
  );
  const [comments, setComments] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<PrintedReport | null>(null);

  // Un rechargement ne doit pas effacer un texte en cours de saisie.
  useEffect(() => {
    if (!data) return;
    setComments((typed) => ({ ...Object.fromEntries([...data.cards].map(([id, card]) => [id, card.comment])), ...typed }));
    setReady(true);
  }, [data]);

  const built = useMemo(() => data && buildReports(data.records, semester, comments, today()), [data, semester, comments]);

  if (!data || !built || !ready) {
    return error ? (
      <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>
    ) : (
      <p role="status">Chargement…</p>
    );
  }
  if (built.reports.length === 0) return <p className="empty">Cette classe n'a encore aucun étudiant.</p>;

  const statusOf = ({ studentId, content }: Report): Status => {
    const card = data.cards.get(studentId);
    if (card?.content) return sameContent(card.content, content) ? "published" : "changed";
    return content.average === null ? "empty" : "draft";
  };
  /** Le bulletin publié tel quel, ou le projet en cours. */
  const printed = ({ studentId, content }: Report): PrintedReport => {
    const stored = data.cards.get(studentId)?.content;
    return stored ? { content: stored, draft: false } : { content, draft: true };
  };
  const waiting = built.reports.filter((report) => ["draft", "changed"].includes(statusOf(report)));
  const printable = built.reports.filter((report) => statusOf(report) !== "empty");
  const incomplete = waiting.filter((report) => report.missing.length > 0 || !report.content.comment);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (reason) {
      setMessage(errorMessage(reason));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }
  const publish = (studentIds: string[]) =>
    run(async () => {
      // Les notes ont pu changer depuis l'ouverture de la page.
      const fresh = buildReports(await api.loadClassRecords(classId), semester, comments, today());
      const chosen = fresh.reports.filter((item) => studentIds.includes(item.studentId) && item.content.average !== null);
      if (chosen.length > 0) await api.publishReports(classId, semester, chosen);
      await reload();
    });
  const download = (reports: Report[], name: string) =>
    run(async () => saveFile(await reportPdf(reports.map(printed)), fileName(`Bulletin S${semester}`, name)));

  return (
    <>
      {(message || error) && <p className="error" role="alert">{message || error}</p>}
      {data.records.school.name === "" && (
        <p className="error">Les coordonnées de l'établissement sont vides. Remplis-les dans Administration, onglet Établissement.</p>
      )}
      {built.unpublished.length > 0 && (
        <p className="preview">
          Des évaluations ne sont pas publiées, leurs notes ne comptent pas dans les bulletins : {built.unpublished.join(", ")}.
        </p>
      )}
      {built.emptySubjects.length > 0 && (
        <p className="hint">Sans note publiée ce semestre, donc absentes des bulletins : {built.emptySubjects.join(", ")}.</p>
      )}
      <div className="toolbar">
        {confirming ? (
          <>
            <p className="hint">
              {waiting.length === 1 ? "1 bulletin sera visible" : `${waiting.length} bulletins seront visibles`} par les étudiants.
              {incomplete.length > 0 && ` ${incomplete.length === 1 ? "1 est incomplet" : `${incomplete.length} sont incomplets`}.`}
            </p>
            <button className="primary" disabled={busy} onClick={() => void publish(waiting.map((item) => item.studentId))}>Confirmer</button>
            <button disabled={busy} onClick={() => setConfirming(false)}>Annuler</button>
          </>
        ) : (
          <button className="primary" disabled={busy || waiting.length === 0} onClick={() => setConfirming(true)}>
            Publier la classe ({waiting.length})
          </button>
        )}
        <button disabled={busy || printable.length === 0} onClick={() => void download(printable, data.records.className)}>
          <Download size={16} aria-hidden /> PDF de la classe
        </button>
      </div>
      <div className="table-scroll">
        <table className="comments">
          <thead>
            <tr><th scope="col">Étudiant</th><th scope="col">Moyenne</th><th scope="col">Appréciation générale</th><th scope="col">Bulletin</th></tr>
          </thead>
          <tbody>
            {built.reports.map((report) => {
              const { studentId, content, missing, enrolled } = report;
              const status = statusOf(report);
              const card = data.cards.get(studentId);
              const published = status === "published" || status === "changed";
              return (
                <tr key={studentId}>
                  <th scope="row">
                    {content.studentName}
                    {!enrolled && <small>A quitté la classe</small>}
                    {missing.length > 0 && <small>Sans appréciation : {missing.join(", ")}</small>}
                  </th>
                  <td className="average">{formatScore(content.average)}</td>
                  <td>
                    <CommentField
                      label={`Appréciation générale de ${content.studentName}`}
                      value={comments[studentId] ?? ""}
                      maxLength={800}
                      disabled={published}
                      onChange={(text) => setComments((typed) => ({ ...typed, [studentId]: text }))}
                      onSave={(text) => api.saveGeneralComment(classId, semester, studentId, text)}
                    />
                  </td>
                  <td>
                    <p className={`status ${status}`}>
                      {status === "empty" && "Aucune note"}
                      {status === "draft" && "Projet"}
                      {status === "published" && `Publié le ${formatDate(card!.content!.issuedOn)}`}
                      {status === "changed" && "Modifié depuis la publication"}
                    </p>
                    {status !== "empty" && (
                      <div className="row-actions">
                        <button className="ghost icon" aria-label={`Aperçu du bulletin de ${content.studentName}`} onClick={() => setPreview(printed(report))}>
                          <Eye size={18} aria-hidden />
                        </button>
                        <button
                          className="ghost icon"
                          disabled={busy}
                          aria-label={`Télécharger le bulletin de ${content.studentName}`}
                          onClick={() => void download([report], content.studentName)}
                        >
                          <Download size={18} aria-hidden />
                        </button>
                        {status !== "published" && (
                          <button disabled={busy} onClick={() => void publish([studentId])}>{status === "changed" ? "Republier" : "Publier"}</button>
                        )}
                        {published && (
                          <button
                            disabled={busy}
                            onClick={() => void run(async () => {
                              await api.reopenReport(classId, semester, studentId);
                              await reload();
                            })}
                          >
                            Rouvrir
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {preview && <ReportPreview report={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

export function ReportsPage() {
  const { data: classes, error, reload } = useLoad(listClasses);
  const [params, setParams] = useSearchParams();
  if (error) return <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>;
  if (!classes) return <p role="status">Chargement…</p>;
  if (classes.length === 0) return <p className="empty">Aucune classe. Crée la première dans Administration.</p>;

  const selected = classes.find((item) => item.id === params.get("classe")) ?? classes[0];
  const semester = [1, 2, 3, 4].find((item) => String(item) === params.get("semestre")) ?? 1;
  const select = (classId: string, next: number) => setParams({ classe: classId, semestre: String(next) });
  return (
    <>
      <h1>Bulletins</h1>
      <div className="toolbar">
        <label>
          Classe
          <select value={selected.id} onChange={(event) => select(event.target.value, semester)}>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
          </select>
        </label>
        <div className="tabs" role="group" aria-label="Semestre">
          {[1, 2, 3, 4].map((item) => (
            <button key={item} aria-pressed={item === semester} onClick={() => select(selected.id, item)}>Semestre {item}</button>
          ))}
        </div>
      </div>
      <ClassReports key={`${selected.id}-${semester}`} classId={selected.id} semester={semester} />
    </>
  );
}
