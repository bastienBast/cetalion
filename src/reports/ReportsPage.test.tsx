import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import * as setup from "../admin/setupApi";
import { buildReports, type ClassRecords } from "./content";
import { ReportsPage } from "./ReportsPage";
import * as api from "./reportsApi";

vi.mock("../admin/setupApi");
vi.mock("./reportsApi");
vi.mock("./reportPdf");

const grade = (studentId: string, score: number) => ({
  studentId, courseId: "droit", semester: 1, score, absent: false, exempt: false, maxScore: 20, coefficient: 1, published: true,
});
const records: ClassRecords = {
  className: "BTS CG1",
  session: "2026/2028",
  school: { name: "CFA Exemple", address: "", postalCity: "", signingCity: "", email: "", phone: "", legal: "" },
  students: [{ id: "a", fullName: "Alix", enrolled: true }, { id: "b", fullName: "Bo", enrolled: true }, { id: "c", fullName: "Cléo", enrolled: true }],
  courses: [{ id: "droit", subject: "Droit", coefficient: 1, trainer: null }],
  grades: [grade("a", 12), grade("b", 8)],
  appreciations: [{ studentId: "a", courseId: "droit", semester: 1, comment: "Bien" }],
};
const published = (data = records) => buildReports(data, 1, { a: "Bravo" }, "2027-01-29").reports[0].content;
const row = (name: string) => screen.findByRole("row", { name: new RegExp(name) });

beforeEach(() => {
  vi.mocked(setup.listClasses).mockResolvedValue([{ id: "k", name: "BTS CG1", session: "2026/2028" }]);
  vi.mocked(api.loadClassRecords).mockResolvedValue(records);
  vi.mocked(api.loadReportCards).mockResolvedValue([]);
  vi.mocked(api.publishReports).mockResolvedValue();
  vi.mocked(api.saveGeneralComment).mockResolvedValue();
});
const open = () => render(<MemoryRouter><ReportsPage /></MemoryRouter>);

test("montre ce qui manque et n'annonce pas de bulletin sans note", async () => {
  open();
  expect(await row("Bo")).toHaveTextContent("Sans appréciation : Droit");
  expect(await row("Alix")).not.toHaveTextContent("Sans appréciation");
  expect(await row("Cléo")).toHaveTextContent("Aucune note");
  expect(screen.getByRole("button", { name: "Publier la classe (2)" })).toBeEnabled();
});

test("publie la classe après confirmation, avec le commentaire saisi et les notes du moment", async () => {
  open();
  await userEvent.type(within(await row("Alix")).getByRole("textbox"), "Bravo");
  vi.mocked(api.loadClassRecords).mockResolvedValue({ ...records, grades: [grade("a", 15), grade("b", 8)] });
  await userEvent.click(screen.getByRole("button", { name: "Publier la classe (2)" }));
  expect(api.saveGeneralComment).toHaveBeenCalledWith("k", 1, "a", "Bravo");
  expect(api.publishReports).not.toHaveBeenCalled();
  expect(screen.getByText(/2 bulletins seront visibles.*1 est incomplet/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirmer" }));
  await waitFor(() => expect(api.publishReports).toHaveBeenCalled());
  const sent = vi.mocked(api.publishReports).mock.calls[0][2];
  expect(sent.map((item) => item.studentId)).toEqual(["a", "b"]);
  expect(sent[0].content).toMatchObject({ average: 15, comment: "Bravo" });
});

test("fige un bulletin publié, et signale une note corrigée ensuite", async () => {
  vi.mocked(api.loadReportCards).mockResolvedValue([
    { studentId: "a", comment: "Bravo", content: published(), publishedAt: "2027-01-29T10:00:00Z" },
  ]);
  const { unmount } = open();
  expect(await row("Alix")).toHaveTextContent("Publié le 29/01/2027");
  expect(within(await row("Alix")).getByRole("textbox")).toBeDisabled();
  unmount();
  vi.mocked(api.loadClassRecords).mockResolvedValue({ ...records, grades: [grade("a", 5), grade("b", 8)] });
  open();
  expect(await row("Alix")).toHaveTextContent("Modifié depuis la publication");
  expect(within(await row("Alix")).getByRole("button", { name: "Republier" })).toBeInTheDocument();
});

test("un commentaire non enregistré reste à l'écran et peut être renvoyé", async () => {
  vi.mocked(api.saveGeneralComment).mockRejectedValueOnce(new Error("réseau"));
  open();
  const field = within(await row("Bo")).getByRole("textbox");
  await userEvent.type(field, "À suivre");
  await userEvent.tab();
  await userEvent.click(await screen.findByRole("button", { name: "Réessayer" }));
  expect(await screen.findByText("Enregistré")).toBeInTheDocument();
  expect(field).toHaveValue("À suivre");
  expect(api.saveGeneralComment).toHaveBeenCalledTimes(2);
});
