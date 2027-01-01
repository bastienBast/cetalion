import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { MyGradesPage } from "./MyGradesPage";
import * as api from "./studentApi";

vi.mock("./studentApi");
const grade = (over: Partial<api.MyGrade>): api.MyGrade => ({
  assessmentId: "a",
  semester: 1,
  subject: "Comptabilité",
  subjectCoefficient: 4,
  title: "Contrôle 1",
  coefficient: 1,
  maxScore: 20,
  heldOn: "2026-11-02",
  score: 12,
  absent: false,
  comment: "",
  ...over,
});

test("regroupe par semestre et par matière, avec les moyennes", async () => {
  vi.mocked(api.loadMyGrades).mockResolvedValue([
    grade({ assessmentId: "1", score: 12 }),
    grade({ assessmentId: "2", title: "Contrôle 2", score: 8, maxScore: 10, comment: "Très bien" }),
    grade({ assessmentId: "3", subject: "Droit", subjectCoefficient: 1, score: 9 }),
    grade({ assessmentId: "4", semester: 2, score: 15 }),
  ]);
  render(<MyGradesPage />);
  const first = await screen.findByRole("region", { name: "Semestre 1" });
  expect(first).toHaveTextContent("Moyenne 13,00");
  expect(within(first).getByRole("article", { name: "Comptabilité" })).toHaveTextContent("14,00");
  expect(first).toHaveTextContent("8/10");
  expect(first).toHaveTextContent("Très bien");
  expect(screen.getByText("Moyenne du diplôme").parentElement).toHaveTextContent("14,00");
});

test("une absence n'est pas affichée comme un zéro", async () => {
  vi.mocked(api.loadMyGrades).mockResolvedValue([grade({ score: null, absent: true })]);
  render(<MyGradesPage />);
  const subject = await screen.findByRole("article", { name: "Comptabilité" });
  expect(subject).toHaveTextContent("Absent");
  expect(subject).not.toHaveTextContent("0/20");
});

test("sans note publiée, un message l'explique", async () => {
  vi.mocked(api.loadMyGrades).mockResolvedValue([]);
  render(<MyGradesPage />);
  expect(await screen.findByText("Aucune note publiée pour le moment.")).toBeInTheDocument();
});

const filters = async () => {
  vi.mocked(api.loadMyGrades).mockResolvedValue([
    grade({ assessmentId: "1", score: 12 }),
    grade({ assessmentId: "2", title: "Examen blanc", score: 16 }),
    grade({ assessmentId: "3", subject: "Économie", score: 9 }),
    grade({ assessmentId: "4", semester: 2, score: 15 }),
  ]);
  render(<MyGradesPage />);
  await screen.findByRole("region", { name: "Semestre 1" });
};

test("le choix du semestre n'affiche que ses notes", async () => {
  await filters();
  expect(screen.getByRole("button", { name: "Semestre 3" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Semestre 2" }));
  expect(screen.getByRole("region", { name: "Semestre 2" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Semestre 1" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Tous" }));
  expect(screen.getByRole("region", { name: "Semestre 1" })).toBeInTheDocument();
});

test("la recherche trouve une matière ou un contrôle, sans changer les moyennes", async () => {
  await filters();
  const search = screen.getByLabelText("Rechercher");
  await userEvent.type(search, "economie");
  expect(screen.getAllByRole("article")).toHaveLength(1);
  expect(screen.getByRole("article", { name: "Économie" })).toBeInTheDocument();
  await userEvent.clear(search);
  await userEvent.type(search, "blanc");
  const subject = screen.getByRole("article", { name: "Comptabilité" });
  expect(within(subject).getAllByRole("listitem")).toHaveLength(1);
  expect(subject).toHaveTextContent("14,00");
  await userEvent.type(search, " introuvable");
  expect(screen.getByText("Aucune note ne correspond à ta recherche.")).toBeInTheDocument();
});
