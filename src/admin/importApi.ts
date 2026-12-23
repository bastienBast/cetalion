import type { ExportRow, ImportedAssessment, ImportedCourse, ImportedStudent } from "../lib/legacyExport";
import { fetchAll, supabase, unwrap } from "../lib/supabase";
import { listAccounts } from "./accountsApi";
import { listClasses, listCourses } from "./setupApi";

export async function importGrades(value: {
  session: string;
  students: ImportedStudent[];
  courses: ImportedCourse[];
  assessments: ImportedAssessment[];
}): Promise<{ assessments: number; grades: number }> {
  return unwrap(await supabase.rpc("import_grades", { payload: value }));
}

export async function loadExport(): Promise<{ rows: ExportRow[]; students: ImportedStudent[] }> {
  const [accounts, classes, courses, assessments, grades] = await Promise.all([
    listAccounts(),
    listClasses(),
    listCourses(),
    fetchAll((from, to) =>
      supabase
        .from("assessments")
        .select("id, course_id, semester, title, coefficient, max_score, held_on")
        .order("held_on")
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase
        .from("grades")
        .select("assessment_id, student_id, score, absent, exempt, comment")
        .order("assessment_id")
        .order("student_id")
        .range(from, to),
    ),
  ]);
  const classById = new Map(classes.map((item) => [item.id, item]));
  const courseById = new Map(courses.map((item) => [item.id, item]));
  const assessmentById = new Map(assessments.map((item) => [item.id, item]));
  const accountById = new Map(accounts.map((item) => [item.id, item]));

  const rows: ExportRow[] = [];
  for (const grade of grades) {
    const assessment = assessmentById.get(grade.assessment_id);
    const course = assessment && courseById.get(assessment.course_id);
    const student = accountById.get(grade.student_id);
    if (!assessment || !course || !student || (grade.score === null && !grade.absent && !grade.exempt)) continue;
    rows.push({
      className: classById.get(course.classId)?.name ?? "",
      session: classById.get(course.classId)?.session,
      login: student.login,
      fullName: student.fullName,
      semester: assessment.semester,
      subject: course.subject,
      subjectCoefficient: course.coefficient,
      score: grade.score,
      absent: grade.absent,
      exempt: grade.exempt,
      maxScore: assessment.max_score,
      heldOn: assessment.held_on,
      comment: grade.comment,
      title: assessment.title,
      assessmentCoefficient: assessment.coefficient,
    });
  }
  rows.sort(
    (a, b) =>
      a.className.localeCompare(b.className, "fr") ||
      a.fullName.localeCompare(b.fullName, "fr") ||
      a.semester - b.semester ||
      a.subject.localeCompare(b.subject, "fr"),
  );
  const students = accounts
    .filter((account) => account.roles.includes("student"))
    .map((account) => {
      const current = account.classId ? classById.get(account.classId) : undefined;
      return {
        login: account.login,
        fullName: account.fullName,
        className: current?.name ?? null,
        session: current?.session,
      };
    });
  return { rows, students };
}
