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
        ...(a.trainerId && a.trainerId === b.trainerId ? [a.trainer ?? "Même formateur"] : []),
        ...(sameRoom(a, b) ? [`Salle ${a.room.trim()}`] : []),
        ...a.classes.filter((item) => b.classes.some((other) => other.id === item.id)).map((item) => item.name),
      ];
      if (reasons.length > 0) conflicts.push({ a, b, reasons });
    }
  });
  return conflicts;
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
