import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { type Role, SessionContext } from "../auth/session";
import * as dates from "../lib/dates";
import type { Lesson } from "../planning/lessons";
import * as schedule from "../planning/scheduleApi";
import { addPoint, coversBothHalves, isDrawn, signedDateTime } from "./attendance";
import { AttendancePage } from "./AttendancePage";
import * as api from "./attendanceApi";
import { MyAttendancePage } from "./MyAttendancePage";

vi.mock("./attendanceApi");
vi.mock("./attendancePdf");
vi.mock("../planning/scheduleApi");
vi.mock("../lib/dates", { spy: true });

const lesson = (over: Partial<Lesson> = {}): Lesson => ({
  id: "l1", date: "2026-12-23", startsAt: "08:30", endsAt: "10:30", subjectId: "m1", subject: "Droit", trainerId: "t1",
  trainer: "Camille Exemple", room: "B12", cancelled: false, seriesId: null,
  classes: [{ id: "c1", name: "BTS CG1", session: "2026/2028" }], ...over,
});
const answer = (id: string, over: Partial<api.Answer> = {}): api.Answer => ({
  studentId: id, studentName: `Étudiant ${id}`, className: "BTS CG1", signature: null, absent: false, onTrainerDevice: false,
  recordedAt: null, ...over,
});
const SIGNED = { signature: "M10 10 L50 60 L90 20", recordedAt: "2026-12-23T07:32:00Z" };
const OPEN: api.Sheet = { code: "012345", closedAt: null, trainerName: null, trainerSignature: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(dates.today).mockReturnValue("2026-12-23");
  vi.mocked(schedule.loadLessons).mockResolvedValue([lesson()]);
  vi.mocked(api.loadSheetStates).mockResolvedValue(new Map());
  // jsdom refuse de suivre un pointeur simulé.
  vi.spyOn(Element.prototype, "setPointerCapture").mockReturnValue(undefined);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 300, height: 100 } as DOMRect);
});

function openStaff(role: Role, path = "/") {
  const profile = { id: role === "admin" ? "a1" : "t1", login: "x", fullName: "Camille Exemple", roles: [role], mustChangePassword: false };
  render(
    <SessionContext.Provider value={{ profile, loading: false, error: null, refresh: vi.fn(), signOut: vi.fn() }}>
      <MemoryRouter initialEntries={[path]}><AttendancePage /></MemoryRouter>
    </SessionContext.Provider>,
  );
}
function draw() {
  const pad = screen.getByRole("img", { name: "Zone de signature" });
  fireEvent.pointerDown(pad, { clientX: 10, clientY: 10 });
  for (const [clientX, clientY] of [[60, 70], [120, 20], [180, 80]]) fireEvent.pointerMove(pad, { clientX, clientY });
  fireEvent.pointerUp(pad);
}

test("le tracé reste dans le cadre et un point seul ne suffit pas", () => {
  const dot = addPoint("", 10.4, 20.6, true);
  expect(dot).toBe("M10 21");
  expect(isDrawn(dot)).toBe(false);
  expect(addPoint(dot, 999, -5, false)).toBe("M10 21 L300 0");
});

test("affiche l'heure de Paris et repère les séances sur deux demi-journées", () => {
  expect(signedDateTime("2026-12-23T07:32:00Z")).toBe("23/12/2026 à 08:32");
  expect(coversBothHalves({ startsAt: "09:00", endsAt: "17:00" })).toBe(true);
  expect(coversBothHalves({ startsAt: "08:30", endsAt: "12:30" })).toBe(false);
});

test("un formateur ne voit que ses séances non annulées, avec leur état", async () => {
  vi.mocked(schedule.loadLessons).mockResolvedValue([
    lesson(), lesson({ id: "l2", subject: "Anglais", trainerId: "t2" }), lesson({ id: "l3", subject: "Gestion", cancelled: true }),
    lesson({ id: "l4", subject: "Paie", date: "2026-12-22" }),
  ]);
  openStaff("trainer");
  expect(await screen.findByRole("button", { name: /Droit.*À ouvrir/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Paie.*Non signée/ })).toBeInTheDocument();
  expect(screen.queryByText(/Anglais|Gestion/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /PDF/ })).not.toBeInTheDocument();
});

test("le formateur note les absents, puis signe en dernier", async () => {
  vi.mocked(api.loadSheet).mockResolvedValue({ sheet: OPEN, answers: [answer("1", SIGNED), answer("2")] });
  openStaff("trainer", "/?seance=l1");
  expect(await screen.findByLabelText("Code 012345")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Signer et terminer" })).toBeDisabled();

  vi.mocked(api.loadSheet).mockResolvedValue({
    sheet: OPEN, answers: [answer("1", SIGNED), answer("2", { absent: true, recordedAt: SIGNED.recordedAt })],
  });
  await userEvent.click(screen.getByRole("button", { name: "Noter absent le dernier" }));
  expect(api.markAbsent).toHaveBeenCalledWith("l1", ["2"]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Signer et terminer" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Signer et terminer" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("1 présent et 1 absent");
  expect(within(dialog).getByRole("button", { name: "Signer" })).toBeDisabled();
  draw();
  await userEvent.click(within(dialog).getByRole("button", { name: "Signer" }));
  expect(api.closeSheet).toHaveBeenCalledWith("l1", "M10 10 L60 70 L120 20 L180 80");
});

test("l'administrateur ne signe pas à la place du formateur", async () => {
  vi.mocked(api.loadSheet).mockResolvedValue({ sheet: OPEN, answers: [answer("1", SIGNED)] });
  openStaff("admin", "/?seance=l1");
  expect(await screen.findByText(/Camille Exemple doit signer/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Signer et terminer" })).not.toBeInTheDocument();
});

test("l'étudiant recopie le code et signe", async () => {
  const mine: api.MyLesson = {
    lessonId: "l1", date: "2026-12-23", startsAt: "08:30", endsAt: "10:30", subject: "Droit", trainer: "Camille Exemple", room: "B12",
    toSign: true, absent: null, recordedAt: null,
  };
  vi.mocked(api.loadMyLessons).mockResolvedValue([mine]);
  render(<MyAttendancePage />);
  const send = await screen.findByRole("button", { name: "Je certifie être présent" });
  await userEvent.type(screen.getByLabelText("Code affiché par le formateur"), "012 345");
  expect(send).toBeDisabled();
  draw();

  vi.mocked(api.signMine).mockRejectedValueOnce({ code: "P0001", message: "Ce code n'est pas le bon." });
  await userEvent.click(send);
  expect(await screen.findByRole("alert")).toHaveTextContent("Ce code n'est pas le bon.");

  vi.mocked(api.loadMyLessons).mockResolvedValue([{ ...mine, toSign: false, absent: false, recordedAt: SIGNED.recordedAt }]);
  await userEvent.click(send);
  expect(api.signMine).toHaveBeenLastCalledWith("l1", "012345", "M10 10 L60 70 L120 20 L180 80");
  expect(await screen.findByText("Ta présence en Droit est signée.")).toBeInTheDocument();
  expect(screen.getByText("Signé à 08:32")).toBeInTheDocument();
});
