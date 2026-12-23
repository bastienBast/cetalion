import { Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useState } from "react";
import { formatGrade } from "../lib/averages";
import { positiveNumber } from "../lib/numbers";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import { type Account, listAccounts } from "./accountsApi";
import * as api from "./setupApi";

type Run = (action: () => Promise<void>) => Promise<boolean>;

function CourseRow({ course, trainers, run }: { course: api.Course; trainers: Account[]; run: Run }) {
  const [coefficient, setCoefficient] = useState(formatGrade(course.coefficient));
  const [confirming, setConfirming] = useState(false);
  const current = trainers.find((trainer) => trainer.id === course.trainerId);

  function saveCoefficient() {
    const value = positiveNumber(coefficient);
    if (value === course.coefficient) return;
    if (value === null) return setCoefficient(formatGrade(course.coefficient));
    void run(() => api.updateCourse(course.id, { coefficient: value }));
  }

  return (
    <tr>
      <th scope="row">{course.subject}</th>
      <td>
        <input
          className="small"
          inputMode="decimal"
          aria-label={`Coefficient de ${course.subject}`}
          value={coefficient}
          onChange={(event) => setCoefficient(event.target.value)}
          onBlur={saveCoefficient}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        />
      </td>
      <td>
        <select
          aria-label={`Formateur de ${course.subject}`}
          value={course.trainerId ?? ""}
          onChange={(event) => {
            const trainerId = event.target.value || null;
            void run(() => api.updateCourse(course.id, { trainerId }));
          }}
        >
          <option value="">Choisir…</option>
          {trainers
            .filter((trainer) => !trainer.closed || trainer === current)
            .map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.fullName}</option>)}
        </select>
        {!course.trainerId && <span className="warning">Sans formateur</span>}
        {current?.closed && <span className="warning">Compte fermé</span>}
      </td>
      <td>
        {confirming ? (
          <button className="danger" onClick={() => void run(() => api.deleteCourse(course.id)).then(() => setConfirming(false))}>
            Confirmer
          </button>
        ) : (
          <button className="ghost icon" aria-label={`Retirer ${course.subject}`} onClick={() => setConfirming(true)}>
            <Trash2 size={16} aria-hidden />
          </button>
        )}
      </td>
    </tr>
  );
}

function ClassDetail({ schoolClass, accounts }: { schoolClass: api.SchoolClass; accounts: Account[] }) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [courses, subjects] = await Promise.all([api.listCourses(schoolClass.id), api.listSubjects()]);
      return { courses, subjects };
    }, [schoolClass.id]),
  );
  const [subject, setSubject] = useState("");
  const [coefficient, setCoefficient] = useState("1");
  const [trainerId, setTrainerId] = useState("");
  const [message, setMessage] = useState("");
  const trainers = accounts.filter((account) => account.roles.includes("trainer"));
  const students = accounts.filter((account) => account.classId === schoolClass.id);

  const run: Run = async (action) => {
    setMessage("");
    try {
      await action();
      await reload();
      return true;
    } catch (reason) {
      setMessage(errorMessage(reason));
      return false;
    }
  };

  async function add(event: FormEvent) {
    event.preventDefault();
    const name = subject.trim();
    const value = positiveNumber(coefficient);
    if (!name) return setMessage("Indique le nom de la matière.");
    if (value === null) return setMessage("Le coefficient doit être un nombre positif.");
    if (data?.courses.some((course) => course.subject.toLowerCase() === name.toLowerCase())) {
      return setMessage("Cette matière existe déjà pour cette classe.");
    }
    const added = await run(() =>
      api.addCourse({ classId: schoolClass.id, subject: name, coefficient: value, trainerId: trainerId || null }),
    );
    if (added) {
      setSubject("");
      setCoefficient("1");
    }
  }

  return (
    <section className="card">
      <h2>{schoolClass.name} <small>{schoolClass.session}</small></h2>
      {(message || error) && <p className="error" role="alert">{message || error}</p>}
      {data && data.courses.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead><tr><th scope="col">Matière</th><th scope="col">Coef.</th><th scope="col">Formateur</th><th /></tr></thead>
            <tbody>
              {data.courses.map((course) => <CourseRow key={course.id} course={course} trainers={trainers} run={run} />)}
            </tbody>
          </table>
        </div>
      )}
      <form className="inline" aria-label="Ajouter une matière" onSubmit={(event) => void add(event)}>
        <label>
          Matière
          <input list="matieres" value={subject} onChange={(event) => setSubject(event.target.value)} />
        </label>
        <datalist id="matieres">{data?.subjects.map((item) => <option key={item.id} value={item.name} />)}</datalist>
        <label>
          Coefficient
          <input className="small" inputMode="decimal" value={coefficient} onChange={(event) => setCoefficient(event.target.value)} />
        </label>
        <label>
          Formateur
          <select value={trainerId} onChange={(event) => setTrainerId(event.target.value)}>
            <option value="">Plus tard</option>
            {trainers.filter((trainer) => !trainer.closed).map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.fullName}</option>)}
          </select>
        </label>
        <button>Ajouter</button>
      </form>
      <h3>{students.length} {students.length > 1 ? "étudiants" : "étudiant"}</h3>
      <p className="hint">{students.map((student) => student.fullName).join(", ") || "Ajoute des étudiants dans Comptes ou par import."}</p>
    </section>
  );
}

export function ClassesTab() {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [classes, accounts] = await Promise.all([api.listClasses(), listAccounts()]);
      return { classes, accounts };
    }, []),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [session, setSession] = useState("");
  const [message, setMessage] = useState("");

  async function add(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    try {
      await api.saveClass({ name: name.trim(), session: session.trim() });
      setName("");
      await reload();
    } catch (reason) {
      setMessage(errorMessage(reason));
    }
  }

  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">Chargement…</p>;
  const selected = data.classes.find((item) => item.id === selectedId);
  return (
    <>
      {message && <p className="error" role="alert">{message}</p>}
      <div className="chips">
        {data.classes.map((item) => (
          <button key={item.id} aria-pressed={item.id === selectedId} onClick={() => setSelectedId(item.id)}>
            {item.name} <small>{item.session}</small>
          </button>
        ))}
      </div>
      {data.classes.length === 0 && <p className="empty">Aucune classe. Ajoute la première, ou importe un fichier Excel.</p>}
      <form className="inline" aria-label="Ajouter une classe" onSubmit={(event) => void add(event)}>
        <label>
          Nouvelle classe
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex. BTS CG1" required />
        </label>
        <label>
          Session
          <input value={session} onChange={(event) => setSession(event.target.value)} placeholder="Ex. 2026/2028" required />
        </label>
        <button>Ajouter la classe</button>
      </form>
      {selected && <ClassDetail key={selected.id} schoolClass={selected} accounts={data.accounts} />}
    </>
  );
}
