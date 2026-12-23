import type { GradeValue } from "../lib/gradeInput";
import { fetchAll, supabase, unwrap } from "../lib/supabase";

export type TaughtCourse = { id: string; classId: string; className: string; session: string; subject: string };
export type Assessment = {
  id: string;
  title: string;
  coefficient: number;
  maxScore: number;
  heldOn: string;
  publishedAt: string | null;
};
export type StoredGrade = { assessmentId: string; studentId: string } & GradeValue;
export type GradebookStudent = { id: string; login: string; fullName: string };
export type Gradebook = { assessments: Assessment[]; students: GradebookStudent[]; grades: StoredGrade[] };
export type AssessmentInput = { title: string; coefficient: number; maxScore: number; heldOn: string };

/** Les cours que la personne peut noter : tous pour l'administrateur, les siens pour un formateur. */
export async function listTaughtCourses(profileId: string, isAdmin: boolean): Promise<TaughtCourse[]> {
  let query = supabase.from("courses").select("id, class_id, classes(name, session), subjects(name)");
  if (!isAdmin) query = query.eq("trainer_id", profileId);
  const rows = unwrap(await query);
  return rows
    .map((row) => {
      const schoolClass = row.classes as unknown as { name: string; session: string };
      const subject = row.subjects as unknown as { name: string };
      return {
        id: row.id as string,
        classId: row.class_id as string,
        className: schoolClass.name,
        session: schoolClass.session,
        subject: subject.name,
      };
    })
    .sort((a, b) => a.className.localeCompare(b.className, "fr") || a.subject.localeCompare(b.subject, "fr"));
}

export async function loadGradebook(courseId: string, semester: number): Promise<Gradebook> {
  const [course, assessments] = await Promise.all([
    supabase.from("courses").select("class_id").eq("id", courseId).single(),
    supabase
      .from("assessments")
      .select("id, title, coefficient, max_score, held_on, published_at")
      .eq("course_id", courseId)
      .eq("semester", semester)
      .order("held_on")
      .order("title"),
  ]);
  const assessmentRows = unwrap(assessments);
  const ids = assessmentRows.map((row) => row.id as string);
  const [enrolments, grades] = await Promise.all([
    supabase.from("enrolments").select("student_id").eq("class_id", unwrap(course).class_id),
    ids.length === 0
      ? []
      : fetchAll((from, to) =>
          supabase
            .from("grades")
            .select("assessment_id, student_id, score, absent, exempt")
            .in("assessment_id", ids)
            .order("assessment_id")
            .order("student_id")
            .range(from, to),
        ),
  ]);
  // Un étudiant qui a quitté la classe garde sa ligne tant qu'il a une note ici.
  const studentIds = [
    ...new Set([...unwrap(enrolments).map((row) => row.student_id), ...grades.map((row) => row.student_id)]),
  ];
  const students =
    studentIds.length === 0
      ? []
      : unwrap(await supabase.from("profiles").select("id, login, full_name").in("id", studentIds));
  return {
    assessments: assessmentRows.map((row) => ({
      id: row.id,
      title: row.title,
      coefficient: row.coefficient,
      maxScore: row.max_score,
      heldOn: row.held_on,
      publishedAt: row.published_at,
    })),
    students: students
      .map((row) => ({ id: row.id as string, login: row.login as string, fullName: row.full_name as string }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, "fr") || a.login.localeCompare(b.login)),
    grades: grades.map((row) => ({
      assessmentId: row.assessment_id,
      studentId: row.student_id,
      score: row.score,
      absent: row.absent,
      exempt: row.exempt,
    })),
  };
}

export async function saveGrades(changes: StoredGrade[]): Promise<void> {
  unwrap(
    await supabase
      .from("grades")
      .upsert(
        changes.map((change) => ({
          assessment_id: change.assessmentId,
          student_id: change.studentId,
          score: change.score,
          absent: change.absent,
          exempt: change.exempt,
        })),
      )
      .select("student_id"),
  );
}

export async function saveAssessment(
  target: { id: string } | { courseId: string; semester: number },
  input: AssessmentInput,
): Promise<void> {
  const row = {
    title: input.title,
    coefficient: input.coefficient,
    max_score: input.maxScore,
    held_on: input.heldOn,
  };
  const query =
    "id" in target
      ? supabase.from("assessments").update(row).eq("id", target.id)
      : supabase.from("assessments").insert({ ...row, course_id: target.courseId, semester: target.semester });
  unwrap(await query.select("id").single());
}

export async function deleteAssessment(id: string): Promise<void> {
  unwrap(await supabase.from("assessments").delete().eq("id", id).select("id").single());
}

export async function setPublished(id: string, published: boolean): Promise<void> {
  unwrap(
    await supabase
      .from("assessments")
      .update({ published_at: published ? new Date().toISOString() : null })
      .eq("id", id)
      .select("id")
      .single(),
  );
}
