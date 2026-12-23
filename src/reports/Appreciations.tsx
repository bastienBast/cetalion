import { useCallback } from "react";
import { loadGradebook } from "../grades/gradesApi";
import { formatScore, weightedAverage } from "../lib/averages";
import { useLoad } from "../lib/useLoad";
import { CommentField } from "./CommentField";
import { loadAppreciations, saveAppreciation } from "./reportsApi";

/** Les appréciations d'une matière, imprimées sur le bulletin du semestre. */
export function Appreciations({ courseId, semester }: { courseId: string; semester: number }) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [gradebook, comments] = await Promise.all([loadGradebook(courseId, semester), loadAppreciations(courseId, semester)]);
      return { ...gradebook, comments };
    }, [courseId, semester]),
  );
  if (error) return <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>;
  if (!data) return <p role="status">Chargement…</p>;
  if (data.students.length === 0) return <p className="empty">Cette classe n'a encore aucun étudiant.</p>;

  const averageOf = (studentId: string) =>
    weightedAverage(
      data.assessments.map((assessment) => {
        const grade = data.grades.find((item) => item.assessmentId === assessment.id && item.studentId === studentId);
        return {
          score: grade?.score ?? null,
          absent: grade?.absent ?? false,
          maxScore: assessment.maxScore,
          coefficient: assessment.coefficient,
        };
      }),
    );
  return (
    <>
      <p className="hint">
        Chaque texte s'enregistre quand tu quittes la case. Il apparaît sur le bulletin du semestre {semester}, une fois celui-ci publié.
      </p>
      <div className="table-scroll">
        <table className="comments">
          <thead><tr><th scope="col">Étudiant</th><th scope="col">Moyenne</th><th scope="col">Appréciation</th></tr></thead>
          <tbody>
            {data.students.map((student) => (
              <tr key={student.id}>
                <th scope="row">{student.fullName}<small>{student.login}</small></th>
                <td className="average">{formatScore(averageOf(student.id))}</td>
                <td>
                  <CommentField
                    label={`Appréciation de ${student.fullName}`}
                    value={data.comments[student.id] ?? ""}
                    maxLength={180}
                    onSave={(text) => saveAppreciation(courseId, semester, student.id, text)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
