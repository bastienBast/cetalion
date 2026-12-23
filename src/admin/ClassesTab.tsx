import { Pencil, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useState } from "react";
import { formatGrade } from "../lib/averages";
import { positiveNumber } from "../lib/numbers";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import { type Account, listAccounts } from "./accountsApi";
import { DeleteClassDialog, DeleteCourseDialog, DeleteSubjectDialog } from "./DeleteSetupDialogs";
import { EditClassDialog } from "./EditClassDialog";
import * as api from "./setupApi";

type Run = (action: () => Promise<void>) => Promise<boolean>;

function CourseRow({ course, trainers, run, onDelete }: {
  course: api.Course;
  trainers: Account[];
  run: Run;
  onDelete(): void;
}) {
  const [coefficient, setCoefficient] = useState(formatGrade(course.coefficient));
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
        <button className="ghost icon" aria-label={`Retirer ${course.subject}`} onClick={onDelete}>
          <Trash2 size={16} aria-hidden />
        </button>
      </td>
    </tr>
  );
}

function ClassDetail({ schoolClass, accounts, onEdit, onDeleted }: {
  schoolClass: api.SchoolClass;
  accounts: Account[];
  onEdit(): void;
  onDeleted(): void;
}) {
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
  const [deleting, setDeleting] = useState<api.Course | "class" | null>(null);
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
              {data.courses.map((course) => (
                <CourseRow key={course.id} course={course} trainers={trainers} run={run} onDelete={() => setDeleting(course)} />
              ))}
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
      <div className="actions">
        <button onClick={onEdit}><Pencil size={16} aria-hidden /> Modifier la classe</button>
        <button className="danger" onClick={() => setDeleting("class")}><Trash2 size={16} aria-hidden /> Supprimer la classe</button>
      </div>
      {deleting === "class" && (
        <DeleteClassDialog schoolClass={schoolClass} onClose={() => setDeleting(null)} onDeleted={onDeleted} />
      )}
      {deleting !== null && deleting !== "class" && (
        <DeleteCourseDialog
          course={deleting}
          className={schoolClass.name}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            void reload();
          }}
        />
      )}
    </section>
  );
}

/** Les matières communes à toutes les classes, proposées aussi au planning. */
function SubjectsCard() {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [subjects, courses, classes] = await Promise.all([api.listSubjects(), api.listCourses(), api.listClasses()]);
      return subjects.map((subject) => ({
        ...subject,
        classes: classes.filter((item) => courses.some((course) => course.subjectId === subject.id && course.classId === item.id)),
      }));
    }, []),
  );
  const [deleting, setDeleting] = useState<api.Subject | null>(null);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data || data.length === 0) return null;
  return (
    <section className="card">
      <h2>Toutes les matières</h2>
      <p className="hint">Une matière se supprime ici quand plus aucune classe ne l'utilise.</p>
      <div className="table-scroll">
        <table>
          <thead><tr><th scope="col">Matière</th><th scope="col">Classes</th><th /></tr></thead>
          <tbody>
            {data.map((subject) => (
              <tr key={subject.id}>
                <th scope="row">{subject.name}</th>
                <td>{subject.classes.map((item) => `${item.name} (${item.session})`).join(", ") || "Aucune"}</td>
                <td>
                  {subject.classes.length === 0 && (
                    <button className="ghost icon" aria-label={`Supprimer la matière ${subject.name}`} onClick={() => setDeleting(subject)}>
                      <Trash2 size={16} aria-hidden />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {deleting && (
        <DeleteSubjectDialog
          subject={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            void reload();
          }}
        />
      )}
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
  const [done, setDone] = useState("");
  const [editing, setEditing] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setDone("");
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
      {done && <p className="success" role="status">{done}</p>}
      <div className="chips">
        {data.classes.map((item) => (
          <button key={item.id} aria-pressed={item.id === selectedId} onClick={() => setSelectedId(item.id === selectedId ? null : item.id)}>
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
      {selected ? (
        <ClassDetail
          key={selected.id}
          schoolClass={selected}
          accounts={data.accounts}
          onEdit={() => {
            setDone("");
            setEditing(true);
          }}
          onDeleted={() => {
            setSelectedId(null);
            setDone(`La classe ${selected.name} est supprimée.`);
            void reload();
          }}
        />
      ) : (
        <SubjectsCard />
      )}
      {selected && editing && (
        <EditClassDialog
          schoolClass={selected}
          classes={data.classes}
          onClose={() => setEditing(false)}
          onSaved={(value) => {
            setEditing(false);
            setDone(`La classe s'appelle maintenant ${value.name} (${value.session}).`);
            void reload();
          }}
        />
      )}
    </>
  );
}
