import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useSession } from "../auth/session";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import { Appreciations } from "../reports/Appreciations";
import { AssessmentForm } from "./AssessmentForm";
import { GradeGrid } from "./GradeGrid";
import * as api from "./gradesApi";

function CourseGrades({ courseId, semester, search, onSearch, onDirtyChange }: {
  courseId: string;
  semester: number;
  search: string;
  onSearch(search: string): void;
  onDirtyChange(dirty: boolean): void;
}) {
  const { data, error, reload } = useLoad(useCallback(() => api.loadGradebook(courseId, semester), [courseId, semester]));
  const [editing, setEditing] = useState<api.Assessment | "new" | null>(null);
  const [message, setMessage] = useState("");

  async function togglePublished(assessment: api.Assessment) {
    setMessage("");
    try {
      await api.setPublished(assessment.id, assessment.publishedAt === null);
      await reload();
    } catch (reason) {
      setMessage(errorMessage(reason));
    }
  }

  if (!data) {
    return error ? (
      <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>
    ) : (
      <p role="status">Chargement…</p>
    );
  }
  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={() => setEditing("new")}><Plus size={16} aria-hidden /> Nouvelle évaluation</button>
        {data.students.length > 0 && data.assessments.length > 0 && (
          <label className="search">
            Rechercher un étudiant
            <input type="search" placeholder="Nom ou identifiant" value={search} onChange={(event) => onSearch(event.target.value)} />
          </label>
        )}
        <p className="hint">Entrée passe à l'étudiant suivant. Tu peux coller une colonne d'Excel. Coche « Abs. » pour une absence, « Disp. » pour une dispense.</p>
      </div>
      {(message || error) && <p className="error" role="alert">{message || error}</p>}
      {data.students.length === 0 && <p className="empty">Cette classe n'a encore aucun étudiant.</p>}
      {data.students.length > 0 && data.assessments.length === 0 && (
        <p className="empty">Aucune évaluation pour ce semestre. Crée la première pour saisir des notes.</p>
      )}
      {data.students.length > 0 && data.assessments.length > 0 && (
        <GradeGrid
          gradebook={data}
          search={search}
          onSave={api.saveGrades}
          onEdit={setEditing}
          onTogglePublished={(assessment) => void togglePublished(assessment)}
          onDirtyChange={onDirtyChange}
        />
      )}
      {editing && (
        <AssessmentForm
          assessment={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSubmit={async (input) => {
            await api.saveAssessment(editing === "new" ? { courseId, semester } : { id: editing.id }, input);
            setEditing(null);
            await reload();
          }}
          onDelete={async () => {
            if (editing !== "new") await api.deleteAssessment(editing.id);
            setEditing(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

export function GradesPage() {
  const profile = useSession().profile!;
  const isAdmin = profile.roles.includes("admin");
  const { data: courses, error, reload } = useLoad(
    useCallback(() => api.listTaughtCourses(profile.id, isAdmin), [profile.id, isAdmin]),
  );
  const [params, setParams] = useSearchParams();
  const [dirty, setDirty] = useState(false);
  // Gardée d'une matière et d'un semestre à l'autre, pour suivre le même étudiant.
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (error) return <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>;
  if (!courses) return <p role="status">Chargement…</p>;
  if (courses.length === 0) return <p className="empty">Aucune matière ne t'est encore attribuée. Préviens l'administrateur.</p>;

  const course = courses.find((item) => item.id === params.get("cours")) ?? courses[0];
  const classes = [...new Map(courses.map((item) => [item.classId, item])).values()];
  const subjects = courses.filter((item) => item.classId === course.classId);
  const semester = [1, 2, 3, 4].find((item) => String(item) === params.get("semestre")) ?? 1;
  const view = params.get("vue") === "appreciations" ? "appreciations" : "notes";
  const select = (courseId: string, nextSemester: number, nextView = view) => {
    if (dirty && !window.confirm("Des notes ne sont pas enregistrées. Changer de page quand même ?")) return false;
    setDirty(false);
    setParams({ cours: courseId, semestre: String(nextSemester), vue: nextView });
    return true;
  };

  const selectClass = (classId: string) => {
    const offered = courses.filter((item) => item.classId === classId);
    if (select((offered.find((item) => item.subject === course.subject) ?? offered[0]).id, semester)) setSearch("");
  };

  return (
    <>
      <h1>Notes</h1>
      <div className="toolbar">
        <label>
          Classe
          <select value={course.classId} onChange={(event) => selectClass(event.target.value)}>
            {classes.map((item) => (
              <option key={item.classId} value={item.classId}>{item.className} ({item.session})</option>
            ))}
          </select>
        </label>
        <label>
          Matière
          <select value={course.id} onChange={(event) => select(event.target.value, semester)}>
            {subjects.map((item) => <option key={item.id} value={item.id}>{item.subject}</option>)}
          </select>
        </label>
        <div className="tabs" role="group" aria-label="Semestre">
          {[1, 2, 3, 4].map((item) => (
            <button key={item} aria-pressed={item === semester} onClick={() => select(course.id, item)}>
              Semestre {item}
            </button>
          ))}
        </div>
        <div className="tabs" role="group" aria-label="Affichage">
          <button aria-pressed={view === "notes"} onClick={() => select(course.id, semester, "notes")}>Notes</button>
          <button aria-pressed={view === "appreciations"} onClick={() => select(course.id, semester, "appreciations")}>Appréciations</button>
        </div>
      </div>
      {view === "notes" ? (
        <CourseGrades
          key={`${course.id}-${semester}`}
          courseId={course.id}
          semester={semester}
          search={search}
          onSearch={setSearch}
          onDirtyChange={setDirty}
        />
      ) : (
        <Appreciations key={`${course.id}-${semester}`} courseId={course.id} semester={semester} />
      )}
    </>
  );
}
