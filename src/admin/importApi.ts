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
  const classes = [...new Set(value.students.map((student) => student.className))];
  return unwrap(await supabase.rpc("import_grades", { payload: { ...value, classes } }));
}

export async function loadExport(): Promise<{ rows: ExportRow[]; studentsWithoutGrade: ImportedStudent[] }> {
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
        .select("assessment_id, student_id, score, absent, comment")
        .order("assessment_id")
        .order("student_id")
        .range(from, to),
    ),
  ]);
  const className = new Map(classes.map((item) => [item.id, item.name]));
  const courseById = new Map(courses.map((item) => [item.id, item]));
  const assessmentById = new Map(assessments.map((item) => [item.id, item]));
  const accountById = new Map(accounts.map((item) => [item.id, item]));

  const rows: ExportRow[] = [];
  const graded = new Set<string>();
  for (const grade of grades) {
    const assessment = assessmentById.get(grade.assessment_id);
    const course = assessment && courseById.get(assessment.course_id);
    const student = accountById.get(grade.student_id);
    if (!assessment || !course || !student || (grade.score === null && !grade.absent)) continue;
    graded.add(student.id);
    rows.push({
      className: className.get(course.classId) ?? "",
      login: student.login,
      fullName: student.fullName,
      semester: assessment.semester,
      subject: course.subject,
      subjectCoefficient: course.coefficient,
      score: grade.score,
      absent: grade.absent,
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
  const studentsWithoutGrade = accounts
    .filter((account) => account.classId && !graded.has(account.id))
    .map((account) => ({
      login: account.login,
      fullName: account.fullName,
      className: className.get(account.classId!) ?? "",
    }));
  return { rows, studentsWithoutGrade };
}
