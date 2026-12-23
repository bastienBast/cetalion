import { fetchAll, supabase, unwrap } from "../lib/supabase";
import type { Lesson, LessonClass } from "./lessons";

export type Trainer = { id: string; fullName: string; active: boolean };
export type TaughtSubject = { classId: string; subjectId: string; trainerId: string | null };
export type ScheduleOptions = {
  classes: LessonClass[];
  subjects: { id: string; name: string }[];
  trainers: Trainer[];
  taught: TaughtSubject[];
};
export type LessonInput = {
  dates: string[];
  startsAt: string;
  endsAt: string;
  subjectId: string;
  trainerId: string | null;
  classIds: string[];
  room: string;
};
/** La séance modifiée, seule ou avec les suivantes de la même répétition. */
export type Target = { lesson: Lesson; following: boolean };
export type Busy = {
  date: string;
  startsAt: string;
  endsAt: string;
  subject: string;
  sameTrainer: boolean;
  sameRoom: boolean;
  sameClasses: string[];
};

async function listTrainers(): Promise<Trainer[]> {
  const rows = unwrap(await supabase.rpc("schedule_trainers")) as { id: string; full_name: string; active: boolean }[];
  return rows.map((row) => ({ id: row.id, fullName: row.full_name, active: row.active }));
}

/** Les séances que la personne a le droit de voir : celles de sa classe, ou toutes pour l'équipe. */
export async function loadLessons(from: string, to: string): Promise<Lesson[]> {
  const [rows, trainers] = await Promise.all([
    fetchAll((first, last) =>
      supabase
        .from("lessons")
        .select(
          "id, held_on, starts_at, ends_at, subject_id, trainer_id, room, cancelled, series_id, subjects(name), lesson_classes(classes(id, name, session))",
        )
        .gte("held_on", from)
        .lte("held_on", to)
        .order("held_on")
        .order("starts_at")
        .order("id")
        .range(first, last),
    ),
    listTrainers(),
  ]);
  const names = new Map(trainers.map((trainer) => [trainer.id, trainer.fullName]));
  return rows.map((row) => ({
    id: row.id,
    date: row.held_on,
    startsAt: row.starts_at.slice(0, 5),
    endsAt: row.ends_at.slice(0, 5),
    subjectId: row.subject_id,
    subject: (row.subjects as unknown as { name: string }).name,
    trainerId: row.trainer_id,
    trainer: names.get(row.trainer_id) ?? null,
    room: row.room,
    cancelled: row.cancelled,
    seriesId: row.series_id,
    classes: (row.lesson_classes as unknown as { classes: LessonClass }[])
      .map((item) => item.classes)
      .sort((a, b) => a.name.localeCompare(b.name, "fr")),
  }));
}

export async function loadOptions(): Promise<ScheduleOptions> {
  const [classes, subjects, trainers, courses] = await Promise.all([
    supabase.from("classes").select("id, name, session").order("name").order("session"),
    supabase.from("subjects").select("id, name").order("name"),
    listTrainers(),
    supabase.from("courses").select("class_id, subject_id, trainer_id"),
  ]);
  return {
    classes: unwrap(classes),
    subjects: unwrap(subjects),
    trainers,
    taught: unwrap(courses).map((row) => ({ classId: row.class_id, subjectId: row.subject_id, trainerId: row.trainer_id })),
  };
}

export async function findBusy(input: LessonInput, target: Target | null): Promise<Busy[]> {
  const rows = unwrap(
    await supabase.rpc("lesson_conflicts", {
      on_dates: input.dates,
      from_time: input.startsAt,
      to_time: input.endsAt,
      by_trainer: input.trainerId,
      for_classes: input.classIds,
      in_room: input.room,
      moving: target?.lesson.id ?? null,
      following: target?.following ?? false,
    }),
  ) as {
    held_on: string;
    starts_at: string;
    ends_at: string;
    subject: string;
    same_trainer: boolean;
    same_room: boolean;
    same_classes: string[];
  }[];
  return rows.map((row) => ({
    date: row.held_on,
    startsAt: row.starts_at.slice(0, 5),
    endsAt: row.ends_at.slice(0, 5),
    subject: row.subject,
    sameTrainer: row.same_trainer,
    sameRoom: row.same_room,
    sameClasses: row.same_classes,
  }));
}

/** Ajoute une séance par date, ou modifie la séance visée. Renvoie le nombre de séances enregistrées. */
export async function saveLesson(input: LessonInput, target: Target | null): Promise<number> {
  const details = {
    from_time: input.startsAt,
    to_time: input.endsAt,
    for_subject: input.subjectId,
    by_trainer: input.trainerId,
    for_classes: input.classIds,
    in_room: input.room,
  };
  return unwrap(
    target
      ? await supabase.rpc("update_lesson", {
          ...details,
          target: target.lesson.id,
          following: target.following,
          on_date: input.dates[0],
        })
      : await supabase.rpc("create_lessons", { ...details, on_dates: input.dates }),
  ) as number;
}

export async function setCancelled({ lesson, following }: Target, cancelled: boolean): Promise<number> {
  const query = supabase.from("lessons").update({ cancelled });
  return unwrap(
    await (following && lesson.seriesId
      ? query.eq("series_id", lesson.seriesId).gte("held_on", lesson.date)
      : query.eq("id", lesson.id)
    ).select("id"),
  ).length;
}

export async function deleteLessons({ lesson, following }: Target): Promise<number> {
  const query = supabase.from("lessons").delete();
  return unwrap(
    await (following && lesson.seriesId
      ? query.eq("series_id", lesson.seriesId).gte("held_on", lesson.date)
      : query.eq("id", lesson.id)
    ).select("id"),
  ).length;
}
