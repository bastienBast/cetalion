import { render, screen, within } from "@testing-library/react";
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
