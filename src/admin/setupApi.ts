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

export async function deleteClass(id: string): Promise<void> {
  unwrap(await supabase.from("classes").delete().eq("id", id).select("id"));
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

export async function deleteCourse(id: string): Promise<void> {
  unwrap(await supabase.from("courses").delete().eq("id", id).select("id"));
}
