import { type FormEvent, useState } from "react";
import { formatDate } from "../lib/dates";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import { isDrawn, signedTime, useRefresh } from "./attendance";
import "./attendance.css";
import { loadMyLessons, type MyLesson, signMine } from "./attendanceApi";
import { SignaturePad } from "./SignaturePad";

function SignForm({ lesson, onSigned }: { lesson: MyLesson; onSigned(): Promise<void> }) {
  const [code, setCode] = useState("");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      await signMine(lesson.lessonId, code, path);
      await onSigned();
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <form className="card sign-form" onSubmit={(event) => void submit(event)} aria-label={`Signer ${lesson.subject}`}>
      <h2>{lesson.subject}</h2>
      <p>
        Aujourd'hui, {lesson.startsAt} – {lesson.endsAt}{lesson.room && `, salle ${lesson.room}`}{lesson.trainer && `, ${lesson.trainer}`}
      </p>
      <label>
        Code affiché par le formateur
        <input
          className="code-input"
          inputMode="numeric"
          autoComplete="off"
          placeholder="000 000"
          value={code.replace(/^(\d{3})(\d)/, "$1 $2")}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
        />
      </label>
      <div>
        <p className="pad-title">Ta signature</p>
        <SignaturePad value={path} onChange={setPath} />
      </div>
      {message && <p className="error" role="alert">{message}</p>}
      <button className="primary" disabled={busy || code.length !== 6 || !isDrawn(path)}>Je certifie être présent</button>
      <p className="hint">
        L'établissement garde ta signature, la date et l'heure pour justifier ta présence en formation.
      </p>
    </form>
  );
}

/** L'étudiant signe les séances ouvertes par le formateur, et retrouve ses présences passées. */
export function MyAttendancePage() {
  const { data, error, reload } = useLoad(loadMyLessons);
  const [signed, setSigned] = useState("");
  useRefresh(reload, 10, true);

  if (!data) {
    return error ? (
      <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>
    ) : (
      <p role="status">Chargement…</p>
    );
  }
  const toSign = data.filter((lesson) => lesson.toSign);
  const answered = data.filter((lesson) => !lesson.toSign && lesson.recordedAt !== null);
  return (
    <div className="narrow">
      <h1>Ma présence</h1>
      {signed && <p className="success" role="status">Ta présence en {signed} est signée.</p>}
      {toSign.map((lesson) => (
        <SignForm
          key={lesson.lessonId}
          lesson={lesson}
          onSigned={async () => {
            setSigned(lesson.subject);
            await reload();
          }}
        />
      ))}
      {toSign.length === 0 && (
        <p className="empty">Rien à signer pour le moment. La séance apparaît ici dès que le formateur ouvre la signature.</p>
      )}
      {answered.length > 0 && (
        <section className="card" aria-label="Mes séances passées">
          <h2>Mes séances</h2>
          <ul className="grades">
            {answered.map((lesson) => (
              <li key={lesson.lessonId}>
                <span>{lesson.subject}<small>{formatDate(lesson.date)}, {lesson.startsAt} – {lesson.endsAt}</small></span>
                <span className={lesson.absent ? "absent" : ""}>
                  {lesson.absent ? "Absent" : `Signé à ${signedTime(lesson.recordedAt!)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
