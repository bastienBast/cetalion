import { fetchAll, supabase, unwrap } from "../lib/supabase";
import type { Lesson } from "../planning/lessons";

export type SheetState = { closedAt: string | null; code: string | null; signed: number; absent: number };
export type Answer = {
  studentId: string;
  studentName: string;
  className: string;
  signature: string | null;
  absent: boolean;
  onTrainerDevice: boolean;
  /** Vide tant que l'étudiant n'a pas répondu. */
  recordedAt: string | null;
};
export type Sheet = {
  code: string | null;
  closedAt: string | null;
  trainerName: string | null;
  trainerSignature: string | null;
};
export type SheetDetails = { sheet: Sheet | null; answers: Answer[] };
export type SignedSheet = { lesson: Lesson; sheet: Sheet; answers: Answer[] };
export type MyLesson = {
  lessonId: string;
  date: string;
  startsAt: string;
  endsAt: string;
  subject: string;
  trainer: string | null;
  room: string;
  toSign: boolean;
  absent: boolean | null;
  recordedAt: string | null;
};

type AnswerRow = {
  student_id: string;
  student_name: string;
  class_name: string;
  signature: string | null;
  absent: boolean;
  on_trainer_device: boolean;
  recorded_at: string | null;
};
const toAnswer = (row: AnswerRow): Answer => ({
  studentId: row.student_id,
  studentName: row.student_name,
  className: row.class_name,
  signature: row.signature,
  absent: row.absent,
  onTrainerDevice: row.on_trainer_device,
  recordedAt: row.recorded_at,
});
const SHEET_COLUMNS = "code, closed_at, trainer_name, trainer_signature";
type SheetRow = { code: string | null; closed_at: string | null; trainer_name: string | null; trainer_signature: string | null };
const toSheet = (row: SheetRow): Sheet => ({
  code: row.code,
  closedAt: row.closed_at,
  trainerName: row.trainer_name,
  trainerSignature: row.trainer_signature,
});

/** L'état des feuilles de la période, par séance. Une séance absente de la liste n'a pas encore de feuille. */
export async function loadSheetStates(from: string, to: string): Promise<Map<string, SheetState>> {
  const rows = await fetchAll<unknown>((first, last) =>
    supabase
      .from("attendance_sheets")
      .select("lesson_id, code, closed_at, lessons!inner(held_on), attendance(absent)")
      .gte("lessons.held_on", from)
      .lte("lessons.held_on", to)
      .order("lesson_id")
      .range(first, last),
  );
  return new Map(
    (rows as { lesson_id: string; code: string | null; closed_at: string | null; attendance: { absent: boolean }[] }[]).map((row) => {
      const absent = row.attendance.filter((item) => item.absent).length;
      return [row.lesson_id, { closedAt: row.closed_at, code: row.code, absent, signed: row.attendance.length - absent }];
    }),
  );
}

export async function loadSheet(lessonId: string): Promise<SheetDetails> {
  const [sheet, answers] = await Promise.all([
    supabase.from("attendance_sheets").select(SHEET_COLUMNS).eq("lesson_id", lessonId).maybeSingle(),
    supabase.rpc("attendance_roster", { target: lessonId }),
  ]);
  if (sheet.error) throw sheet.error;
  return { sheet: sheet.data && toSheet(sheet.data), answers: (unwrap(answers) as AnswerRow[]).map(toAnswer) };
}

/** Les feuilles signées, avec les signatures, pour le PDF. */
export async function loadSignedSheets(lessons: Lesson[]): Promise<SignedSheet[]> {
  const sheets: SignedSheet[] = [];
  // Par petits groupes : les signatures pèsent plus lourd que le reste.
  for (let start = 0; start < lessons.length; start += 10) {
    const loaded = await Promise.all(
      lessons.slice(start, start + 10).map(async (lesson) => ({ lesson, ...(await loadSheet(lesson.id)) })),
    );
    for (const { lesson, sheet, answers } of loaded) if (sheet?.closedAt) sheets.push({ lesson, sheet, answers });
  }
  return sheets;
}

async function call(name: string, values: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc(name, values);
  if (error) throw error;
}

export const openSheet = (lessonId: string) => call("open_attendance", { target: lessonId });
export const signHere = (lessonId: string, studentId: string, drawing: string) =>
  call("sign_attendance_here", { target: lessonId, student: studentId, drawing });
export const markAbsent = (lessonId: string, studentIds: string[]) =>
  call("mark_absent", { target: lessonId, students: studentIds });
export const clearAnswer = (lessonId: string, studentId: string) =>
  call("clear_attendance", { target: lessonId, student: studentId });
export const closeSheet = (lessonId: string, drawing: string) => call("close_attendance", { target: lessonId, drawing });
export const reopenSheet = (lessonId: string) => call("reopen_attendance", { target: lessonId });
export const deleteSheet = (lessonId: string) => call("delete_attendance", { target: lessonId });
export const signMine = (lessonId: string, code: string, drawing: string) =>
  call("sign_attendance", { target: lessonId, room_code: code, drawing });

export async function loadMyLessons(): Promise<MyLesson[]> {
  const rows = unwrap(await supabase.rpc("my_attendance")) as {
    lesson_id: string;
    held_on: string;
    starts_at: string;
    ends_at: string;
    subject: string;
    trainer: string | null;
    room: string;
    to_sign: boolean;
    absent: boolean | null;
    recorded_at: string | null;
  }[];
  return rows.map((row) => ({
    lessonId: row.lesson_id,
    date: row.held_on,
    startsAt: row.starts_at.slice(0, 5),
    endsAt: row.ends_at.slice(0, 5),
    subject: row.subject,
    trainer: row.trainer,
    room: row.room,
    toSign: row.to_sign,
    absent: row.absent,
    recordedAt: row.recorded_at,
  }));
}
