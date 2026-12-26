import { useCallback } from "react";
import { useLoad } from "../lib/useLoad";
import { DeleteDialog, listCounts } from "./DeleteDialog";
import * as api from "./setupApi";

type Actions = { onClose(): void; onDeleted(): void };
const EXPORT_HINT = "Exporte d'abord les notes si tu veux en garder une copie.";

function Pending({ error }: { error: string | null }) {
  return error ? <p className="error" role="alert">{error}</p> : <p role="status">Chargement…</p>;
}

export function DeleteClassDialog({ schoolClass, onClose, onDeleted }: Actions & { schoolClass: api.SchoolClass }) {
  const { data: usage, error } = useLoad(useCallback(() => api.loadClassUsage(schoolClass.id), [schoolClass.id]));
  const lost =
    usage &&
    listCounts(usage, {
      courses: ["matière", "matières"],
      assessments: ["évaluation", "évaluations"],
      grades: ["note", "notes"],
      reports: ["bulletin publié", "bulletins publiés"],
      lessons: ["séance au planning", "séances au planning"],
      attendance: ["feuille de présence", "feuilles de présence"],
    });
  return (
    <DeleteDialog
      title={`Supprimer la classe ${schoolClass.name}`}
      ready={usage !== null}
      retype={lost ? schoolClass.name : undefined}
      onClose={onClose}
      onDelete={async () => {
        await api.deleteClass(schoolClass.id);
        onDeleted();
      }}
    >
      {!usage && <Pending error={error} />}
      {usage && !lost && <p>Cette classe est vide. Elle sera supprimée définitivement.</p>}
      {usage && lost && <p>C'est irréversible. Sera perdu : {lost}. {usage.grades > 0 && EXPORT_HINT}</p>}
      {usage && usage.students > 0 && (
        <p>
          {usage.students > 1 ? `Les comptes de ses ${usage.students} étudiants restent` : "Le compte de son étudiant reste"}, sans
          classe.
        </p>
      )}
    </DeleteDialog>
  );
}

export function DeleteCourseDialog({ course, className, onClose, onDeleted }: Actions & { course: api.Course; className: string }) {
  const { data: usage, error } = useLoad(useCallback(() => api.loadCourseUsage(course.id), [course.id]));
  const lost =
    usage &&
    listCounts(usage, {
      assessments: ["évaluation", "évaluations"],
      grades: ["note", "notes"],
      appreciations: ["appréciation", "appréciations"],
    });
  return (
    <DeleteDialog
      title={`Retirer ${course.subject} de ${className}`}
      ready={usage !== null}
      retype={lost ? course.subject : undefined}
      onClose={onClose}
      onDelete={async () => {
        await api.deleteCourse(course.id);
        onDeleted();
      }}
    >
      {!usage && <Pending error={error} />}
      {usage && !lost && <p>Cette matière n'a encore aucune évaluation dans cette classe.</p>}
      {usage && lost && (
        <p>C'est irréversible. Sera perdu : {lost}. {usage.grades > 0 && EXPORT_HINT} Les bulletins déjà publiés ne changent pas.</p>
      )}
    </DeleteDialog>
  );
}

export function DeleteSubjectDialog({ subject, onClose, onDeleted }: Actions & { subject: api.Subject }) {
  const { data: lessons, error } = useLoad(useCallback(() => api.countSubjectLessons(subject.id), [subject.id]));
  return (
    <DeleteDialog
      title={`Supprimer la matière ${subject.name}`}
      ready={lessons !== null}
      retype={lessons ? subject.name : undefined}
      onClose={onClose}
      onDelete={async () => {
        await api.deleteSubject(subject.id);
        onDeleted();
      }}
    >
      {lessons === null && <Pending error={error} />}
      {lessons === 0 && <p>Aucune classe ni aucune séance n'utilise cette matière.</p>}
      {lessons !== null && lessons > 0 && (
        <p>C'est irréversible. Sera perdu : {listCounts({ lessons }, { lessons: ["séance au planning", "séances au planning"] })}, avec leurs feuilles de présence.</p>
      )}
    </DeleteDialog>
  );
}
