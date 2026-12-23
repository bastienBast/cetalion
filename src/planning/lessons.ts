import { longDay } from "./weeks";

export type LessonClass = { id: string; name: string; session: string };
export type Lesson = {
  id: string;
  date: string;
  startsAt: string;
  endsAt: string;
  subjectId: string;
  subject: string;
  trainerId: string | null;
  trainer: string | null;
  room: string;
  cancelled: boolean;
  seriesId: string | null;
  classes: LessonClass[];
};
export type Conflict = { a: Lesson; b: Lesson; reasons: string[] };

export function minutes(time: string): number {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

const overlap = (a: Lesson, b: Lesson) => a.date === b.date && a.startsAt < b.endsAt && b.startsAt < a.endsAt;
const sameRoom = (a: Lesson, b: Lesson) => a.room.trim() !== "" && a.room.trim().toLowerCase() === b.room.trim().toLowerCase();

/** Séances prévues au même moment avec le même formateur, la même salle ou une même classe. */
export function findConflicts(lessons: Lesson[]): Conflict[] {
  const active = lessons.filter((lesson) => !lesson.cancelled);
  const conflicts: Conflict[] = [];
  active.forEach((a, index) => {
    for (const b of active.slice(index + 1)) {
      if (!overlap(a, b)) continue;
      const reasons = [
        ...(a.trainerId && a.trainerId === b.trainerId ? [a.trainer ?? "le même formateur"] : []),
        ...(sameRoom(a, b) ? [`la salle ${a.room.trim()}`] : []),
        ...a.classes.filter((item) => b.classes.some((other) => other.id === item.id)).map((item) => `la classe ${item.name}`),
      ];
      if (reasons.length > 0) conflicts.push({ a, b, reasons });
    }
  });
  return conflicts;
}

/** « 08:30 » devient « 8 h 30 », et « 09:00 » devient « 9 h ». */
function spokenTime(time: string): string {
  const [hours, mins] = time.split(":");
  return `${Number(hours)} h${mins === "00" ? "" : ` ${mins}`}`;
}

const list = new Intl.ListFormat("fr", { type: "conjunction" });

/** Dit qui ou quoi est pris deux fois, quand, et par quels cours. */
export function conflictSentence({ a, b, reasons }: Conflict): string {
  const who = list.format(reasons);
  const roomOnly = reasons.length === 1 && sameRoom(a, b);
  const what = roomOnly ? "est prise par deux cours" : `${reasons.length > 1 ? "ont" : "a"} deux cours`;
  const hours = (lesson: Lesson) => `de ${spokenTime(lesson.startsAt)} à ${spokenTime(lesson.endsAt)}`;
  // Deux cours de la même matière se distinguent par leurs classes.
  const name = (lesson: Lesson) =>
    a.subject === b.subject ? `${lesson.subject} (${lesson.classes.map((item) => item.name).join(" + ")})` : lesson.subject;
  const sameHours = a.startsAt === b.startsAt && a.endsAt === b.endsAt;
  const when = `en même temps ${longDay(a.date)}`;
  const courses = sameHours
    ? `, ${hours(a)} : ${name(a)} et ${name(b)}`
    : ` : ${name(a)} ${hours(a)} et ${name(b)} ${hours(b)}`;
  return `${who.charAt(0).toUpperCase()}${who.slice(1)} ${what} ${when}${courses}.`;
}

export type Placed = { lesson: Lesson; lane: number; lanes: number };

/** Place côte à côte les séances d'un même jour qui se chevauchent. Les autres gardent toute la largeur. */
export function placeLessons(lessons: Lesson[]): Placed[] {
  const sorted = [...lessons].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || b.endsAt.localeCompare(a.endsAt));
  const placed: Placed[] = [];
  let group: Placed[] = [];
  let ends: string[] = [];
  const close = () => {
    for (const item of group) item.lanes = ends.length;
    placed.push(...group);
    group = [];
    ends = [];
  };
  for (const lesson of sorted) {
    if (ends.every((end) => end <= lesson.startsAt)) close();
    const free = ends.findIndex((end) => end <= lesson.startsAt);
    const lane = free === -1 ? ends.length : free;
    ends[lane] = lesson.endsAt;
    group.push({ lesson, lane, lanes: 1 });
  }
  close();
  return placed;
}
