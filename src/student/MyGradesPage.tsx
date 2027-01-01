import { useCallback, useContext, useState } from "react";
import { SessionContext } from "../auth/session";
import { diplomaAverage, formatGrade, formatScore, weightedAverage } from "../lib/averages";
import { formatDate } from "../lib/dates";
import { matches } from "../lib/search";
import { useLoad } from "../lib/useLoad";
import { MyReports } from "../reports/MyReports";
import { loadMyGrades, type MyGrade } from "./studentApi";

function bySubject(grades: MyGrade[]) {
  const subjects = new Map<string, MyGrade[]>();
  for (const grade of grades) subjects.set(grade.subject, [...(subjects.get(grade.subject) ?? []), grade]);
  return [...subjects]
    .map(([subject, list]) => ({
      subject,
      list,
      coefficient: list[0].subjectCoefficient,
      average: weightedAverage(list),
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject, "fr"));
}

function bySemester(grades: MyGrade[]) {
  return [1, 2, 3, 4].map((semester) => {
    const subjects = bySubject(grades.filter((grade) => grade.semester === semester));
    const average = weightedAverage(
      subjects.map((item) => ({ score: item.average, maxScore: 20, absent: false, coefficient: item.coefficient })),
    );
    return { semester, subjects, average };
  });
}

/** Les notes trouvées. Les moyennes ne changent pas : elles portent toujours sur toutes les notes. */
function filterSemesters(semesters: ReturnType<typeof bySemester>, chosen: number | null, search: string) {
  return semesters
    .filter((item) => chosen === null || item.semester === chosen)
    .map((item) => ({
      ...item,
      subjects: item.subjects
        .map((entry) => ({ ...entry, list: entry.list.filter((grade) => matches(search, entry.subject, grade.title)) }))
        .filter((entry) => entry.list.length > 0),
    }))
    .filter((item) => item.subjects.length > 0);
}

export function MyGradesPage() {
  const studentId = useContext(SessionContext)?.profile?.id ?? "";
  const { data, error, reload } = useLoad(useCallback(() => loadMyGrades(studentId), [studentId]));
  const [chosen, setChosen] = useState<number | null>(null);
  const [search, setSearch] = useState("");

  if (error) {
    return <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>;
  }
  if (!data) return <p role="status">Chargement…</p>;

  const semesters = bySemester(data);
  const diploma = diplomaAverage(semesters.map((item) => item.average));
  const shown = filterSemesters(semesters, chosen, search);
  return (
    <div className="narrow">
      <h1>Mes notes</h1>
      <MyReports studentId={studentId} />
      {data.length === 0 && <p className="empty">Aucune note publiée pour le moment.</p>}
      {diploma !== null && (
        <p className="headline"><span>Moyenne du diplôme</span> <strong>{formatScore(diploma)}</strong></p>
      )}
      {data.length > 0 && (
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="Semestre">
            <button aria-pressed={chosen === null} onClick={() => setChosen(null)}>Tous</button>
            {semesters.map(({ semester, subjects }) => (
              <button
                key={semester}
                aria-pressed={chosen === semester}
                disabled={subjects.length === 0}
                onClick={() => setChosen(semester)}
              >
                Semestre {semester}
              </button>
            ))}
          </div>
          <label className="search">
            Rechercher
            <input
              type="search"
              placeholder="Matière ou contrôle"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
      )}
      {data.length > 0 && shown.length === 0 && <p className="empty" role="status">Aucune note ne correspond à ta recherche.</p>}
      {shown.map(({ semester, subjects, average }) => (
        <section key={semester} aria-label={`Semestre ${semester}`}>
          <h2>Semestre {semester} <span className="average">Moyenne {formatScore(average)}</span></h2>
          {subjects.map(({ subject, list, coefficient, average: subjectAverage }) => (
            <article className="card" key={subject} aria-label={subject}>
              <h3>
                <span>{subject} <small>coef. {formatGrade(coefficient)}</small></span>
                <strong>{formatScore(subjectAverage)}</strong>
              </h3>
              <ul className="grades">
                {list.map((grade) => (
                  <li key={grade.assessmentId}>
                    <span>
                      {grade.title}
                      <small>{formatDate(grade.heldOn)} · coef. {formatGrade(grade.coefficient)}</small>
                      {grade.comment && <small className="comment">{grade.comment}</small>}
                    </span>
                    <span className="score">
                      {grade.absent ? "Absent" : `${formatGrade(grade.score)}/${formatGrade(grade.maxScore)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      ))}
    </div>
  );
}
