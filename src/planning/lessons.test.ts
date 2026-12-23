import { expect, test } from "vitest";
import { findConflicts, type Lesson, placeLessons } from "./lessons";

let next = 0;
const lesson = (over: Partial<Lesson>): Lesson => ({
  id: `l${++next}`,
  date: "2027-01-04",
  startsAt: "08:00",
  endsAt: "10:00",
  subjectId: "m1",
  subject: "Droit",
  trainerId: `t${next}`,
  trainer: `Formateur ${next}`,
  room: "",
  cancelled: false,
  seriesId: null,
  classes: [{ id: `c${next}`, name: `Classe ${next}`, session: "s" }],
  ...over,
});
const reasons = (...lessons: Lesson[]) => findConflicts(lessons).flatMap((item) => item.reasons);

test("signale un formateur, une salle ou une classe pris deux fois", () => {
  expect(reasons(lesson({ trainerId: "t", trainer: "Camille" }), lesson({ trainerId: "t", startsAt: "09:00" }))).toEqual(["Camille"]);
  expect(reasons(lesson({ room: "B12" }), lesson({ room: " b12 " }))).toEqual(["Salle B12"]);
  const shared = { id: "c", name: "BTS CG1", session: "s" };
  expect(reasons(lesson({ classes: [shared] }), lesson({ classes: [shared] }))).toEqual(["BTS CG1"]);
});

test("ne signale ni deux séances qui se suivent, ni une séance annulée, ni deux jours différents, ni deux salles vides", () => {
  const first = { room: "B12", trainerId: "t" };
  expect(reasons(lesson(first), lesson({ ...first, startsAt: "10:00", endsAt: "12:00" }))).toEqual([]);
  expect(reasons(lesson(first), lesson({ ...first, cancelled: true }))).toEqual([]);
  expect(reasons(lesson(first), lesson({ ...first, date: "2027-01-05" }))).toEqual([]);
  expect(reasons(lesson({ trainerId: null }), lesson({ trainerId: null }))).toEqual([]);
});

test("ne rétrécit que les séances qui se chevauchent", () => {
  const placed = placeLessons([
    lesson({ id: "seule", startsAt: "14:00", endsAt: "15:00" }),
    lesson({ id: "a", startsAt: "08:00", endsAt: "10:00" }),
    lesson({ id: "b", startsAt: "09:00", endsAt: "11:00" }),
    lesson({ id: "c", startsAt: "10:00", endsAt: "12:00" }),
  ]);
  expect(placed.map(({ lesson: item, lane, lanes }) => [item.id, lane, lanes])).toEqual([
    ["a", 0, 2], ["b", 1, 2], ["c", 0, 2], ["seule", 0, 1],
  ]);
});
