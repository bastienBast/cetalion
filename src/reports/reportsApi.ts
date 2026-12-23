import { fetchAll, supabase, unwrap } from "../lib/supabase";
import type { ClassRecords, ReportContent, School } from "./content";

export type ReportCard = { studentId: string; comment: string; content: ReportContent | null; publishedAt: string | null };
export type MyReport = { semester: number; className: string; content: ReportContent };

const SCHOOL_COLUMNS = "name, address, postal_city, signing_city, email, phone, legal";

export async function loadSchool(): Promise<School> {
  const row = unwrap(await supabase.from("school").select(SCHOOL_COLUMNS).single());
  return {
    name: row.name,
    address: row.address,
    postalCity: row.postal_city,
    signingCity: row.signing_city,
    email: row.email,
    phone: row.phone,
    legal: row.legal,
  };
}

export async function saveSchool({ postalCity, signingCity, ...rest }: School): Promise<void> {
  const row = { ...rest, postal_city: postalCity, signing_city: signingCity };
  unwrap(await supabase.from("school").update(row).eq("only_row", true).select("name").single());
}

/** Tout ce qui sert aux bulletins d'une classe. */
export async function loadClassRecords(classId: string): Promise<ClassRecords> {
  const [school, schoolClass, enrolments, courses, grades, appreciations] = await Promise.all([
    loadSchool(),
    supabase.from("classes").select("name, session").eq("id", classId).single(),
    supabase.from("enrolments").select("student_id").eq("class_id", classId),
    supabase.from("courses").select("id, coefficient, subjects(name), profiles!trainer_id(full_name)").eq("class_id", classId),
    fetchAll<unknown>((from, to) =>
      supabase
        .from("grades")
        .select(
          "student_id, score, absent, exempt, assessments!inner(course_id, semester, coefficient, max_score, published_at, courses!inner(class_id))",
        )
        .eq("assessments.courses.class_id", classId)
        .order("assessment_id")
        .order("student_id")
        .range(from, to),
    ),
    fetchAll<unknown>((from, to) =>
      supabase
        .from("appreciations")
        .select("student_id, course_id, semester, comment, courses!inner(class_id)")
        .eq("courses.class_id", classId)
        .order("course_id")
        .order("student_id")
        .order("semester")
        .range(from, to),
    ),
  ]);
  const { name, session } = unwrap(schoolClass);
  // Un étudiant noté ici reste dans les bulletins de la classe après l'avoir quittée.
  const enrolled = new Set(unwrap(enrolments).map((row) => row.student_id as string));
  const studentIds = [...new Set([...enrolled, ...(grades as { student_id: string }[]).map((row) => row.student_id)])];
  const students =
    studentIds.length === 0 ? [] : unwrap(await supabase.from("profiles").select("id, full_name").in("id", studentIds));
  return {
    className: name,
    session,
    school,
    students: students
      .map((row) => ({ id: row.id as string, fullName: row.full_name as string, enrolled: enrolled.has(row.id) }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName, "fr")),
    courses: (
      unwrap(courses) as unknown as {
        id: string;
        coefficient: number;
        subjects: { name: string };
        profiles: { full_name: string } | null;
      }[]
    )
      .map((row) => ({
        id: row.id,
        subject: row.subjects.name,
        coefficient: row.coefficient,
        trainer: row.profiles?.full_name ?? null,
      }))
      .sort((a, b) => a.subject.localeCompare(b.subject, "fr")),
    grades: (
      grades as {
        student_id: string;
        score: number | null;
        absent: boolean;
        exempt: boolean;
        assessments: {
          course_id: string;
          semester: number;
          coefficient: number;
          max_score: number;
          published_at: string | null;
        };
      }[]
    ).map(({ assessments: assessment, ...row }) => ({
      studentId: row.student_id,
      courseId: assessment.course_id,
      semester: assessment.semester,
      score: row.score,
      absent: row.absent,
      exempt: row.exempt,
      maxScore: assessment.max_score,
      coefficient: assessment.coefficient,
      published: assessment.published_at !== null,
    })),
    appreciations: (
      appreciations as { student_id: string; course_id: string; semester: number; comment: string }[]
    ).map((row) => ({
      studentId: row.student_id,
      courseId: row.course_id,
      semester: row.semester,
      comment: row.comment,
    })),
  };
}

export async function loadReportCards(classId: string, semester: number): Promise<ReportCard[]> {
  const rows = unwrap(
    await supabase
      .from("report_cards")
      .select("student_id, comment, content, published_at")
      .eq("class_id", classId)
      .eq("semester", semester),
  );
  return rows.map((row) => ({
    studentId: row.student_id,
    comment: row.comment,
    content: row.content as ReportContent | null,
    publishedAt: row.published_at,
  }));
}

export async function saveGeneralComment(
  classId: string,
  semester: number,
  studentId: string,
  comment: string,
): Promise<void> {
  const row = { class_id: classId, semester, student_id: studentId, comment };
  unwrap(await supabase.from("report_cards").upsert(row).select("student_id"));
}

export async function publishReports(
  classId: string,
  semester: number,
  reports: { studentId: string; content: ReportContent }[],
): Promise<void> {
  const publishedAt = new Date().toISOString();
  const rows = reports.map(({ studentId, content }) => ({
    class_id: classId,
    semester,
    student_id: studentId,
    comment: content.comment,
    content,
    published_at: publishedAt,
  }));
  unwrap(await supabase.from("report_cards").upsert(rows).select("student_id"));
}

/** Retire le bulletin de l'espace de l'étudiant pour pouvoir le corriger. */
export async function reopenReport(classId: string, semester: number, studentId: string): Promise<void> {
  unwrap(
    await supabase
      .from("report_cards")
      .update({ content: null, published_at: null })
      .match({ class_id: classId, semester, student_id: studentId })
      .select("student_id")
      .single(),
  );
}

/** Appréciations d'un cours pour un semestre, par étudiant. */
export async function loadAppreciations(courseId: string, semester: number): Promise<Record<string, string>> {
  const rows = unwrap(
    await supabase.from("appreciations").select("student_id, comment").eq("course_id", courseId).eq("semester", semester),
  );
  return Object.fromEntries(rows.map((row) => [row.student_id, row.comment]));
}

export async function saveAppreciation(
  courseId: string,
  semester: number,
  studentId: string,
  comment: string,
): Promise<void> {
  const row = { course_id: courseId, semester, student_id: studentId, comment };
  unwrap(await supabase.from("appreciations").upsert(row).select("student_id"));
}

/** Le filtre sur l'étudiant sert aux personnes qui sont aussi administrateur. */
export async function loadMyReports(studentId: string): Promise<MyReport[]> {
  const rows = unwrap(
    await supabase
      .from("report_cards")
      .select("semester, content")
      .eq("student_id", studentId)
      .not("published_at", "is", null)
      .order("semester"),
  );
  return rows.map((row) => {
    const content = row.content as ReportContent;
    return { semester: row.semester, className: content.className, content };
  });
}
