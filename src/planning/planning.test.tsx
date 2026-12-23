import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { type Role, SessionContext } from "../auth/session";
import * as dates from "../lib/dates";
import type { Lesson } from "./lessons";
import { MySchedulePage } from "./MySchedulePage";
import { SchedulePage } from "./SchedulePage";
import * as api from "./scheduleApi";

vi.mock("./scheduleApi");
vi.mock("../lib/dates", { spy: true });

const CG1 = { id: "c1", name: "BTS CG1", session: "2026/2028" };
const GPME1 = { id: "c2", name: "BTS GPME1", session: "2026/2028" };
const lesson = (over: Partial<Lesson>): Lesson => ({
  id: "l1",
  date: "2026-12-21",
  startsAt: "08:30",
  endsAt: "10:30",
  subjectId: "m1",
  subject: "Droit",
  trainerId: "t1",
  trainer: "Camille Exemple",
  room: "B12",
  cancelled: false,
  seriesId: null,
  classes: [CG1],
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(dates.today).mockReturnValue("2026-12-23");
  vi.mocked(api.loadOptions).mockResolvedValue({
    classes: [CG1, GPME1],
    subjects: [{ id: "m1", name: "Droit" }, { id: "m2", name: "Anglais" }],
    trainers: [{ id: "t1", fullName: "Camille Exemple", active: true }, { id: "t2", fullName: "Dominique Modèle", active: true }],
    taught: [{ classId: "c1", subjectId: "m1", trainerId: "t2" }],
  });
  vi.mocked(api.loadLessons).mockResolvedValue([]);
  vi.mocked(api.findBusy).mockResolvedValue([]);
  vi.mocked(api.saveLesson).mockResolvedValue(1);
});

function openStudent(path = "/") {
  render(<MemoryRouter initialEntries={[path]}><MySchedulePage /></MemoryRouter>);
}
function openStaff(role: Role, path = "/") {
  const profile = { id: "t1", login: "x", fullName: "Camille Exemple", roles: [role], mustChangePassword: false };
  render(
    <SessionContext.Provider value={{ profile, loading: false, error: null, refresh: vi.fn(), signOut: vi.fn() }}>
      <MemoryRouter initialEntries={[path]}><SchedulePage /></MemoryRouter>
    </SessionContext.Provider>,
  );
}

test("l'étudiant voit la semaine en cours et la suivante, sans pouvoir les modifier", async () => {
  vi.mocked(api.loadLessons).mockResolvedValue([lesson({}), lesson({ id: "l2", date: "2026-12-28", cancelled: true })]);
  openStudent();
  expect(await screen.findByRole("heading", { name: /Cette semaine/ })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: /Semaine prochaine/ })).toBeInTheDocument();
  expect(api.loadLessons).toHaveBeenCalledWith("2026-12-21", "2027-01-03");
  expect(screen.getByRole("region", { name: "lundi 21 décembre" })).toHaveTextContent("Camille Exemple");
  expect(screen.getByRole("region", { name: "lundi 28 décembre" })).toHaveTextContent("Annulé");
  expect(screen.queryByRole("button", { name: /Droit|Ajouter/ })).not.toBeInTheDocument();
});

test("l'étudiant navigue vers la période de son choix", async () => {
  openStudent("/?debut=2027-02-03");
  await waitFor(() => expect(api.loadLessons).toHaveBeenLastCalledWith("2027-02-01", "2027-02-14"));
  await userEvent.click(screen.getByRole("button", { name: "Semaine suivante" }));
  await waitFor(() => expect(api.loadLessons).toHaveBeenLastCalledWith("2027-02-08", "2027-02-21"));
  await userEvent.selectOptions(screen.getByLabelText("Durée"), "8");
  await waitFor(() => expect(api.loadLessons).toHaveBeenLastCalledWith("2027-02-08", "2027-04-04"));
  await userEvent.click(screen.getByRole("button", { name: "Aujourd'hui" }));
  await waitFor(() => expect(api.loadLessons).toHaveBeenLastCalledWith("2026-12-21", "2027-02-14"));
});

test("un formateur arrive sur ses séances, puis peut tout afficher et tout modifier", async () => {
  vi.mocked(api.loadLessons).mockResolvedValue([lesson({}), lesson({ id: "l2", trainerId: "t2", subject: "Anglais", date: "2026-12-22" })]);
  openStaff("trainer");
  expect(await screen.findByRole("button", { name: /Droit/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Anglais/ })).not.toBeInTheDocument();
  expect(screen.getByText(/1 autre séance masquée/)).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Formateur"), "tous");
  await userEvent.click(await screen.findByRole("button", { name: /Anglais/ }));
  expect(screen.getByRole("dialog", { name: "Modifier la séance" })).toBeInTheDocument();
});

test("ajoute une séance répétée sans les vacances, avec le formateur habituel", async () => {
  openStaff("admin");
  await userEvent.click(await screen.findByRole("button", { name: "Ajouter une séance le lundi 21 décembre" }));
  const form = within(screen.getByRole("dialog"));
  await userEvent.click(form.getByLabelText(/BTS CG1/));
  await userEvent.selectOptions(form.getByLabelText("Matière"), "m1");
  expect(form.getByLabelText("Formateur")).toHaveValue("t2");
  await userEvent.selectOptions(form.getByLabelText("Répétition"), "1");
  await userEvent.type(form.getByLabelText("Jusqu'au"), "2027-01-04");
  await userEvent.click(form.getByLabelText(/28 déc/));
  await userEvent.click(form.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() => expect(api.saveLesson).toHaveBeenCalled());
  expect(vi.mocked(api.saveLesson).mock.calls[0][0]).toMatchObject({
    dates: ["2026-12-21", "2027-01-04"], classIds: ["c1"], subjectId: "m1", trainerId: "t2",
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("n'affiche que les conflits des séances visibles", async () => {
  const dominique = { trainerId: "t2", trainer: "Dominique Modèle", classes: [GPME1], room: "" };
  vi.mocked(api.loadLessons).mockResolvedValue([
    lesson({ id: "l1", ...dominique }),
    lesson({ id: "l2", ...dominique, subject: "Anglais" }),
    lesson({ id: "l3", date: "2026-12-22" }),
  ]);
  openStaff("trainer");
  expect(await screen.findByRole("button", { name: /Droit/ })).toBeInTheDocument();
  expect(screen.queryByText(/conflit/)).not.toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Formateur"), "tous");
  expect(await screen.findByText(/1 conflit sur cette période/)).toBeInTheDocument();
  expect(screen.getByText(/^Dominique Modèle et la classe BTS GPME1 ont deux cours en même temps lundi 21 décembre/)).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Classe"), "c1");
  await waitFor(() => expect(screen.queryByText(/conflit/)).not.toBeInTheDocument());
});

test("affiche un conflit dont l'autre séance est masquée", async () => {
  vi.mocked(api.loadLessons).mockResolvedValue([
    lesson({}),
    lesson({ id: "l2", trainerId: "t2", subject: "Anglais", classes: [GPME1] }),
  ]);
  openStaff("trainer");
  expect(await screen.findByText(/^La salle B12 est prise par deux cours .* : Droit et Anglais\.$/)).toBeInTheDocument();
});

test("prévient d'un conflit avant d'enregistrer, et laisse décider", async () => {
  vi.mocked(api.loadLessons).mockResolvedValue([lesson({ seriesId: "s1" })]);
  vi.mocked(api.findBusy).mockResolvedValue([
    { date: "2026-12-21", startsAt: "09:00", endsAt: "11:00", subject: "Anglais", sameTrainer: true, sameRoom: false, sameClasses: ["BTS CG1"] },
  ]);
  openStaff("admin");
  await userEvent.click(await screen.findByRole("button", { name: /Droit/ }));
  const form = within(screen.getByRole("dialog"));
  await userEvent.click(form.getByLabelText("Cette séance et les suivantes"));
  await userEvent.click(form.getByRole("button", { name: "Enregistrer" }));
  expect(await form.findByRole("alert")).toHaveTextContent("Anglais : le formateur, la classe BTS CG1");
  expect(api.saveLesson).not.toHaveBeenCalled();
  await userEvent.click(form.getByRole("button", { name: "Enregistrer quand même" }));
  await waitFor(() => expect(api.saveLesson).toHaveBeenCalled());
  expect(vi.mocked(api.saveLesson).mock.calls[0][1]).toMatchObject({ following: true });
});

test("refuse une séance incomplète ou qui finit avant de commencer", async () => {
  openStaff("admin");
  await userEvent.click(await screen.findByRole("button", { name: "Ajouter une séance" }));
  const form = within(screen.getByRole("dialog"));
  const submit = () => userEvent.click(form.getByRole("button", { name: "Enregistrer" }));
  await submit();
  expect(form.getByRole("alert")).toHaveTextContent("au moins une classe");
  await userEvent.click(form.getByLabelText(/BTS CG1/));
  await userEvent.selectOptions(form.getByLabelText("Matière"), "m2");
  await userEvent.clear(form.getByLabelText("Fin"));
  await userEvent.type(form.getByLabelText("Fin"), "07:00");
  await submit();
  expect(form.getByRole("alert")).toHaveTextContent("heure de fin");
  expect(api.findBusy).not.toHaveBeenCalled();
});

test("annule une séance sans la supprimer", async () => {
  vi.mocked(api.loadLessons).mockResolvedValue([lesson({})]);
  vi.mocked(api.setCancelled).mockResolvedValue(1);
  openStaff("admin");
  await userEvent.click(await screen.findByRole("button", { name: /Droit/ }));
  await userEvent.click(screen.getByRole("button", { name: "Annuler la séance" }));
  expect(await screen.findByText("Séance annulée.")).toBeInTheDocument();
  expect(vi.mocked(api.setCancelled).mock.calls[0][1]).toBe(true);
  expect(api.deleteLessons).not.toHaveBeenCalled();
});
