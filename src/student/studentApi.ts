import { fetchAll, supabase } from "../lib/supabase";

export type MyGrade = {
  assessmentId: string;
  semester: number;
  subject: string;
  subjectCoefficient: number;
  title: string;
  coefficient: number;
  maxScore: number;
  heldOn: string;
  score: number | null;
  absent: boolean;
  comment: string;
};

type Row = {
  score: number | null;
  absent: boolean;
  comment: string;
  assessments: {
    id: string;
    semester: number;
    title: string;
    coefficient: number;
    max_score: number;
    held_on: string;
    courses: { coefficient: number; subjects: { name: string } };
  };
};

/** Le filtre sur l'étudiant sert aux personnes qui ont aussi un autre rôle. */
export async function loadMyGrades(studentId: string): Promise<MyGrade[]> {
  const rows = await fetchAll<unknown>((from, to) =>
    supabase
      .from("grades")
      .select(
        "score, absent, comment, assessments!inner(id, semester, title, coefficient, max_score, held_on, published_at, courses(coefficient, subjects(name)))",
      )
      .eq("student_id", studentId)
      .not("assessments.published_at", "is", null)
      .order("assessment_id")
      .range(from, to),
  );
  return (rows as Row[])
    .filter((row) => row.absent || row.score !== null)
    .map(({ assessments: assessment, ...row }) => ({
      ...row,
      assessmentId: assessment.id,
      semester: assessment.semester,
      subject: assessment.courses.subjects.name,
      subjectCoefficient: assessment.courses.coefficient,
      title: assessment.title,
      coefficient: assessment.coefficient,
      maxScore: assessment.max_score,
      heldOn: assessment.held_on,
    }))
    .sort((a, b) => a.heldOn.localeCompare(b.heldOn));
}
