import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { SessionContext } from "../auth/session";
import { GradesPage } from "./GradesPage";
import * as api from "./gradesApi";

vi.mock("./gradesApi");

const course = (id: string, classId: string, className: string, subject: string) => ({
  id, classId, className, session: "2026/2028", subject,
});

beforeEach(() => {
  vi.mocked(api.listTaughtCourses).mockResolvedValue([
    course("cg-anglais", "cg", "BTS CG1", "Anglais"),
    course("cg-droit", "cg", "BTS CG1", "Droit"),
    course("gpme-droit", "gpme", "BTS GPME1", "Droit"),
    course("gpme-gestion", "gpme", "BTS GPME1", "Gestion"),
  ]);
  vi.mocked(api.loadGradebook).mockResolvedValue({ assessments: [], students: [], grades: [] });
});

function open(path = "/notes") {
  const profile = { id: "t1", roles: ["trainer"] };
  render(
    <SessionContext value={{ profile } as never}>
      <MemoryRouter initialEntries={[path]}><GradesPage /></MemoryRouter>
    </SessionContext>,
  );
}
const classes = () => screen.findByLabelText("Classe");
const subjects = () => screen.getByLabelText("Matière");
const options = (list: HTMLElement) => within(list).getAllByRole("option").map((option) => option.textContent);

test("chaque classe apparaît une fois, avec ses seules matières", async () => {
  open();
  expect(options(await classes())).toEqual(["BTS CG1 (2026/2028)", "BTS GPME1 (2026/2028)"]);
  expect(options(subjects())).toEqual(["Anglais", "Droit"]);
});

test("changer de classe propose ses matières et ouvre la première", async () => {
  open();
  await userEvent.selectOptions(await classes(), "BTS GPME1 (2026/2028)");
  expect(options(subjects())).toEqual(["Droit", "Gestion"]);
  expect(api.loadGradebook).toHaveBeenLastCalledWith("gpme-droit", 1);
});

test("changer de classe garde la matière et le semestre quand c'est possible", async () => {
  vi.mocked(api.listTaughtCourses).mockResolvedValue([
    course("cg-droit", "cg", "BTS CG1", "Droit"),
    course("gpme-anglais", "gpme", "BTS GPME1", "Anglais"),
    course("gpme-droit", "gpme", "BTS GPME1", "Droit"),
  ]);
  open("/notes?cours=cg-droit&semestre=2");
  await userEvent.selectOptions(await classes(), "BTS GPME1 (2026/2028)");
  expect(subjects()).toHaveDisplayValue("Droit");
  expect(api.loadGradebook).toHaveBeenLastCalledWith("gpme-droit", 2);
});

test("la recherche d'un étudiant reste en place quand on change de semestre", async () => {
  vi.mocked(api.loadGradebook).mockResolvedValue({
    assessments: [{ id: "a", title: "Contrôle", coefficient: 1, maxScore: 20, heldOn: "2026-11-02", publishedAt: null }],
    students: [{ id: "s1", login: "E1", fullName: "Zoé Fictive" }, { id: "s2", login: "E2", fullName: "Marc Fictif" }],
    grades: [],
  });
  open();
  await userEvent.type(await screen.findByLabelText("Rechercher un étudiant"), "zoe");
  expect(screen.queryByText("Marc Fictif")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Semestre 2" }));
  expect(await screen.findByLabelText("Rechercher un étudiant")).toHaveValue("zoe");
  expect(screen.queryByText("Marc Fictif")).not.toBeInTheDocument();
  await userEvent.selectOptions(await classes(), "BTS GPME1 (2026/2028)");
  expect(await screen.findByText("Marc Fictif")).toBeInTheDocument();
});
