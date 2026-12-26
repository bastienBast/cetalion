import { supabase, unwrap } from "../lib/supabase";

export type SchoolClass = { id: string; name: string; session: string };
export type Course = {
  id: string;
  classId: string;
  subjectId: string;
  subject: string;
  coefficient: number;
  trainerId: string | null;
};
export type Subject = { id: string; name: string };

export async function listClasses(): Promise<SchoolClass[]> {
  return unwrap(await supabase.from("classes").select("id, name, session").order("name").order("session"));
}

export async function saveClass(value: { id?: string; name: string; session: string }): Promise<void> {
  unwrap(await supabase.from("classes").upsert(value).select("id"));
}

export type ClassUsage = {
  students: number;
  courses: number;
  assessments: number;
  grades: number;
  reports: number;
  lessons: number;
  attendance: number;
};
export type CourseUsage = { assessments: number; grades: number; appreciations: number };

export async function loadClassUsage(id: string): Promise<ClassUsage> {
  return unwrap(await supabase.rpc("class_usage", { target: id }));
}

/** Supprime la classe et tout ce qu'elle contient, sauf les comptes des étudiants. */
export async function deleteClass(id: string): Promise<void> {
  unwrap(await supabase.rpc("delete_class", { target: id }));
}

export async function listSubjects(): Promise<Subject[]> {
  return unwrap(await supabase.from("subjects").select("id, name").order("name"));
}

export async function listCourses(classId?: string): Promise<Course[]> {
  let query = supabase.from("courses").select("id, class_id, subject_id, coefficient, trainer_id, subjects(name)");
  if (classId) query = query.eq("class_id", classId);
  const rows = unwrap(await query);
  return rows
    .map((row) => ({
      id: row.id as string,
      classId: row.class_id as string,
      subjectId: row.subject_id as string,
      subject: (row.subjects as unknown as { name: string }).name,
      coefficient: row.coefficient as number,
      trainerId: row.trainer_id as string | null,
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject, "fr"));
}

/** Ajoute une matière à une classe. La matière est créée si son nom est nouveau. */
export async function addCourse(value: {
  classId: string;
  subject: string;
  coefficient: number;
  trainerId: string | null;
}): Promise<void> {
  const name = value.subject.trim();
  const known = (await listSubjects()).find((subject) => subject.name.toLowerCase() === name.toLowerCase());
  const subjectId = known?.id ?? unwrap(await supabase.from("subjects").insert({ name }).select("id").single()).id;
  unwrap(
    await supabase
      .from("courses")
      .insert({
        class_id: value.classId,
        subject_id: subjectId,
        coefficient: value.coefficient,
        trainer_id: value.trainerId,
      })
      .select("id"),
  );
}

export async function updateCourse(id: string, value: { coefficient?: number; trainerId?: string | null }) {
  const change: Record<string, unknown> = {};
  if (value.coefficient !== undefined) change.coefficient = value.coefficient;
  if (value.trainerId !== undefined) change.trainer_id = value.trainerId;
  unwrap(await supabase.from("courses").update(change).eq("id", id).select("id"));
}

export async function loadCourseUsage(id: string): Promise<CourseUsage> {
  return unwrap(await supabase.rpc("course_usage", { target: id }));
}

/** Retire la matière de la classe, avec ses évaluations et ses notes. */
export async function deleteCourse(id: string): Promise<void> {
  unwrap(await supabase.rpc("delete_course", { target: id }));
}

export async function countSubjectLessons(id: string): Promise<number> {
  const { count, error } = await supabase.from("lessons").select("id", { count: "exact", head: true }).eq("subject_id", id);
  if (error) throw error;
  return count ?? 0;
}

/** Supprime une matière qu'aucune classe n'utilise, avec ses séances au planning. */
export async function deleteSubject(id: string): Promise<void> {
  unwrap(await supabase.rpc("delete_subject", { target: id }));
}
