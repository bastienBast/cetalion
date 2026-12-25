import { ArrowLeft, Download, PenLine, RefreshCw } from "lucide-react";
import { useCallback, useState } from "react";
import { DeleteDialog } from "../admin/DeleteDialog";
import { useSession } from "../auth/session";
import { today } from "../lib/dates";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import type { Lesson } from "../planning/lessons";
import { longDay } from "../planning/weeks";
import { coversBothHalves, signedDateTime, signedTime, useRefresh } from "./attendance";
import * as api from "./attendanceApi";
import { downloadSheets } from "./attendancePdf";
import { ConfirmDialog } from "./ConfirmDialog";
import { SignDialog } from "./SignDialog";
import { Signature } from "./SignaturePad";

type Action = { kind: "student"; answer: api.Answer } | { kind: "trainer" } | { kind: "reopen" } | { kind: "delete" };

export function AttendanceSheet({ lesson, onBack }: { lesson: Lesson; onBack(): void }) {
  const profile = useSession().profile!;
  const isAdmin = profile.roles.includes("admin");
  const isLessonTrainer = lesson.trainerId === profile.id;
  const { data, error, reload } = useLoad(useCallback(() => api.loadSheet(lesson.id), [lesson.id]));
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const sheet = data?.sheet ?? null;
  const open = sheet !== null && sheet.closedAt === null;
  useRefresh(reload, 5, open);

  async function run(change: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await change();
      await reload();
    } catch (reason) {
      setMessage(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  /** Pour les fenêtres : l'erreur y reste affichée, et la fenêtre se ferme si tout va bien. */
  async function finish(change: () => Promise<void>) {
    await change();
    setAction(null);
    await reload();
  }

  const answers = data?.answers ?? [];
  const waiting = answers.filter((answer) => answer.recordedAt === null);
  const signed = answers.filter((answer) => answer.signature !== null).length;

  return (
    <>
      <button className="ghost back" onClick={onBack}><ArrowLeft size={16} aria-hidden /> Toutes les séances</button>
      <h1>{lesson.subject} <small>{lesson.classes.map((item) => item.name).join(" + ")}</small></h1>
      <p className="period">
        {longDay(lesson.date)}, {lesson.startsAt} – {lesson.endsAt}{lesson.room && `, salle ${lesson.room}`}
        {", "}{lesson.trainer ?? "formateur à définir"}
      </p>
      {(message || error) && <p className="error" role="alert">{message || error}</p>}
      {!data && !error && <p role="status">Chargement…</p>}

      {data && !sheet && (
        <div className="card">
          {lesson.date !== today() ? (
            <p>{lesson.date > today() ? "La signature s'ouvrira le jour de la séance." : "Cette séance n'a pas été signée. On ne peut signer que le jour même."}</p>
          ) : (
            <>
              <p>
                Un code s'affichera ici. Les {answers.length} étudiants le recopient sur leur téléphone, dans « Ma présence », puis
                signent.
              </p>
              {coversBothHalves(lesson) && (
                <p className="error">
                  Cette séance couvre le matin et l'après-midi. Les financeurs attendent une signature par demi-journée : partage-la
                  en deux séances dans le planning avant d'ouvrir la feuille.
                </p>
              )}
              <button className="primary" disabled={busy} onClick={() => void run(() => api.openSheet(lesson.id))}>
                Ouvrir la signature
              </button>
            </>
          )}
        </div>
      )}

      {open && (
        <div className="card code-card">
          <div>
            <p className="hint">Code à recopier dans « Ma présence »</p>
            <p className="code" aria-label={`Code ${sheet.code}`}>{sheet.code ? `${sheet.code.slice(0, 3)} ${sheet.code.slice(3)}` : "Aucun"}</p>
            <button className="ghost" disabled={busy} onClick={() => void run(() => api.openSheet(lesson.id))}>
              <RefreshCw size={16} aria-hidden /> Changer le code
            </button>
          </div>
          <p className="tally" role="status"><strong>{signed}</strong> sur {answers.length} ont signé</p>
        </div>
      )}

      {sheet?.closedAt && (
        <div className="card">
          <p className="status published">Feuille signée par {sheet.trainerName} le {signedDateTime(sheet.closedAt)}</p>
          <Signature path={sheet.trainerSignature!} label={`Signature de ${sheet.trainerName}`} />
          {isAdmin && (
            <button disabled={busy} onClick={() => void run(async () => downloadSheets([{ lesson, sheet, answers }]))}>
              <Download size={16} aria-hidden /> Télécharger en PDF
            </button>
          )}
        </div>
      )}

      {sheet && (
        <div className="table-scroll roster">
          <table>
            <thead><tr><th>Étudiant</th><th>Présence</th>{open && <th>Actions</th>}</tr></thead>
            <tbody>
              {answers.map((answer) => (
                <tr key={answer.studentId}>
                  <th scope="row">{answer.studentName}{lesson.classes.length > 1 && <small>{answer.className}</small>}</th>
                  <td>
                    {answer.signature && (
                      <div className="signed">
                        <Signature path={answer.signature} label={`Signature de ${answer.studentName}`} />
                        <small>{signedTime(answer.recordedAt!)}{answer.onTrainerDevice && ", sur l'appareil du formateur"}</small>
                      </div>
                    )}
                    {answer.absent && <strong className="absent">Absent</strong>}
                    {answer.recordedAt === null && <span className="hint">En attente</span>}
                  </td>
                  {open && (
                    <td>
                      <div className="row-actions">
                        {answer.recordedAt === null ? (
                          <>
                            <button disabled={busy} aria-label={`Faire signer ${answer.studentName} ici`} onClick={() => setAction({ kind: "student", answer })}>
                              Signer ici
                            </button>
                            <button disabled={busy} aria-label={`Noter ${answer.studentName} absent`} onClick={() => void run(() => api.markAbsent(lesson.id, [answer.studentId]))}>
                              Absent
                            </button>
                          </>
                        ) : (
                          <button className="ghost" disabled={busy} aria-label={`Effacer la réponse de ${answer.studentName}`} onClick={() => void run(() => api.clearAnswer(lesson.id, answer.studentId))}>
                            Effacer
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <div className="actions">
          {isLessonTrainer && (
            <button className="primary" disabled={busy || waiting.length > 0 || answers.length === 0} onClick={() => setAction({ kind: "trainer" })}>
              <PenLine size={16} aria-hidden /> Signer et terminer
            </button>
          )}
          {waiting.length > 0 && (
            <button disabled={busy} onClick={() => void run(() => api.markAbsent(lesson.id, waiting.map((answer) => answer.studentId)))}>
              {waiting.length > 1 ? `Noter absents les ${waiting.length} restants` : "Noter absent le dernier"}
            </button>
          )}
          <p className="hint">
            {isLessonTrainer
              ? "Compte les présents dans la salle avant de signer. La feuille ne changera plus ensuite."
              : `${lesson.trainer ?? "Le formateur"} doit signer la feuille pour la terminer.`}
          </p>
        </div>
      )}
      {isAdmin && sheet && (
        <div className="actions">
          {sheet.closedAt && <button onClick={() => setAction({ kind: "reopen" })}>Rouvrir la feuille</button>}
          <button className="danger" onClick={() => setAction({ kind: "delete" })}>Supprimer la feuille</button>
        </div>
      )}

      {action?.kind === "student" && (
        <SignDialog
          title={`Signature de ${action.answer.studentName}`}
          onClose={() => setAction(null)}
          onSign={(path) => finish(() => api.signHere(lesson.id, action.answer.studentId, path))}
        >
          <p>Passe ton appareil à {action.answer.studentName}. En signant, l'étudiant certifie être présent à cette séance.</p>
        </SignDialog>
      )}
      {action?.kind === "trainer" && (
        <SignDialog
          title="Signer la feuille de présence"
          onClose={() => setAction(null)}
          onSign={(path) => finish(() => api.closeSheet(lesson.id, path))}
        >
          <p>
            Je certifie avoir animé cette séance, avec {signed} {signed > 1 ? "présents" : "présent"} et{" "}
            {answers.length - signed} {answers.length - signed > 1 ? "absents" : "absent"}.
          </p>
        </SignDialog>
      )}
      {action?.kind === "reopen" && (
        <ConfirmDialog
          title="Rouvrir la feuille"
          text="La signature du formateur sera effacée, et il devra signer de nouveau. Un étudiant ne peut signer que le jour de la séance."
          label="Rouvrir"
          onConfirm={() => finish(() => api.reopenSheet(lesson.id))}
          onClose={() => setAction(null)}
        />
      )}
      {action?.kind === "delete" && (
        <DeleteDialog
          title="Supprimer la feuille de présence"
          ready
          retype={signed > 0 ? lesson.subject : undefined}
          onClose={() => setAction(null)}
          onDelete={() => finish(() => api.deleteSheet(lesson.id))}
        >
          <p>C'est irréversible : les signatures de cette séance seront perdues. La séance reste au planning.</p>
        </DeleteDialog>
      )}
    </>
  );
}
