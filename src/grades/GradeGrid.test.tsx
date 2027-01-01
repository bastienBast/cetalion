import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { GradeGrid } from "./GradeGrid";
import type { Gradebook } from "./gradesApi";

const book = (students: number, assessments = 1): Gradebook => ({
  assessments: Array.from({ length: assessments }, (_, i) => ({
    id: `a${i}`,
    title: `Contrôle ${i + 1}`,
    coefficient: i + 1,
    maxScore: 20,
    heldOn: "2026-11-02",
    publishedAt: null,
  })),
  students: Array.from({ length: students }, (_, i) => ({ id: `s${i}`, login: `E${i}`, fullName: `Élève ${i + 1}` })),
  grades: [],
});
const setup = (gradebook: Gradebook, onSave = vi.fn().mockResolvedValue(undefined)) => {
  render(
    <GradeGrid gradebook={gradebook} onSave={onSave} onEdit={vi.fn()} onTogglePublished={vi.fn()} onDirtyChange={vi.fn()} />,
  );
  return onSave;
};
const cell = (student: number, assessment = 1) => screen.getByLabelText(`Élève ${student}, Contrôle ${assessment}`);
const paste = (target: HTMLElement, text: string) => fireEvent.paste(target, { clipboardData: { getData: () => text } });

test("Entrée enregistre et passe à l'étudiant suivant", async () => {
  const onSave = setup(book(2));
  await userEvent.type(cell(1), "14,5{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith([{ assessmentId: "a0", studentId: "s0", score: 14.5, absent: false, exempt: false }]);
  expect(cell(2)).toHaveFocus();
});

test("quitter une cellule inchangée n'enregistre rien", async () => {
  const onSave = setup({ ...book(2), grades: [{ assessmentId: "a0", studentId: "s0", score: 12, absent: false, exempt: false }] });
  await userEvent.click(cell(1));
  await userEvent.click(cell(2));
  await userEvent.click(cell(1));
  await userEvent.type(cell(1), "{Backspace}2");
  await userEvent.tab();
  expect(onSave).not.toHaveBeenCalled();
});

test("coller douze notes remplit douze lignes en un seul envoi", async () => {
  const onSave = setup(book(12));
  paste(cell(1), Array.from({ length: 12 }, (_, i) => i + 5).join("\r\n"));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toHaveLength(12);
  expect(cell(12)).toHaveValue("16");
});

test("une ligne vide collée n'efface pas la note existante", async () => {
  const onSave = setup({ ...book(3), grades: [{ assessmentId: "a0", studentId: "s1", score: 9, absent: false, exempt: false }] });
  paste(cell(1), "12\n\n14");
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(onSave.mock.calls[0][0]).toHaveLength(2);
  expect(cell(2)).toHaveValue("9");
});

test("une note invalide annule tout le collage et désigne la ligne", () => {
  const onSave = setup(book(3));
  paste(cell(1), "12\n25\n14");
  expect(screen.getByRole("alert")).toHaveTextContent("Ligne 2");
  expect(onSave).not.toHaveBeenCalled();
  expect(cell(1)).toHaveValue("");
});

test("coller plus de notes que d'étudiants est refusé", () => {
  const onSave = setup(book(2));
  paste(cell(1), "12\n13\n14");
  expect(screen.getByRole("alert")).toHaveTextContent("3 notes collées pour 2 étudiants.");
  expect(onSave).not.toHaveBeenCalled();
});

test("saisir 25 affiche l'erreur sans rien envoyer", async () => {
  const onSave = setup(book(2));
  await userEvent.type(cell(1), "25{Enter}");
  expect(screen.getByText("La note doit être entre 0 et 20.")).toBeInTheDocument();
  expect(cell(1)).toHaveAttribute("aria-invalid", "true");
  expect(cell(1)).toHaveFocus();
  expect(onSave).not.toHaveBeenCalled();
});

test("la moyenne change dès la saisie", async () => {
  setup({ ...book(1, 2), grades: [{ assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false }] });
  expect(screen.getByRole("row", { name: /Élève 1/ })).toHaveTextContent("9,00");
  await userEvent.type(cell(1, 2), "12");
  expect(screen.getByRole("row", { name: /Élève 1/ })).toHaveTextContent("11,00");
});

test("un échec garde la valeur et propose de réessayer", async () => {
  const onSave = vi.fn().mockRejectedValueOnce(new Error("réseau")).mockResolvedValue(undefined);
  setup(book(2), onSave);
  await userEvent.type(cell(1), "14{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("1 note non enregistrée");
  expect(cell(1)).toHaveValue("14");
  await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(onSave).toHaveBeenCalledTimes(2);
});

test("une absence s'affiche et ne compte pas", async () => {
  setup(book(1));
  await userEvent.type(cell(1), "absent{Enter}");
  expect(cell(1)).toHaveValue("Abs");
  expect(screen.getByRole("row", { name: /Élève 1/ })).toHaveTextContent("–");
});

const exemption = (student: number, assessment = 1) =>
  screen.getByRole("checkbox", { name: `Élève ${student} dispensé de Contrôle ${assessment}` });

test("cocher la dispense l'enregistre, et la note ne compte plus", async () => {
  const onSave = setup({
    ...book(1, 2),
    grades: [
      { assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false },
      { assessmentId: "a1", studentId: "s0", score: 12, absent: false, exempt: false },
    ],
  });
  await userEvent.click(exemption(1));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    { assessmentId: "a0", studentId: "s0", score: null, absent: false, exempt: true },
  ]);
  expect(exemption(1)).toBeChecked();
  expect(cell(1)).toHaveValue("Disp.");
  expect(screen.getByRole("row", { name: /Élève 1/ })).toHaveTextContent("12,00");
});

test("décocher une dispense cochée par erreur remet la note", async () => {
  const onSave = setup({ ...book(1), grades: [{ assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false }] });
  await userEvent.click(exemption(1));
  await userEvent.click(exemption(1));
  expect(onSave).toHaveBeenLastCalledWith([{ assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false }]);
  expect(cell(1)).toHaveValue("9");
});

test("décocher une dispense déjà enregistrée laisse la case vide", async () => {
  const onSave = setup({ ...book(1), grades: [{ assessmentId: "a0", studentId: "s0", score: null, absent: false, exempt: true }] });
  expect(exemption(1)).toBeChecked();
  await userEvent.click(exemption(1));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    { assessmentId: "a0", studentId: "s0", score: null, absent: false, exempt: false },
  ]);
  expect(cell(1)).toHaveValue("");
});

test("cocher la dispense pendant une saisie n'envoie que la dispense", async () => {
  const onSave = setup(book(1));
  await userEvent.type(cell(1), "14");
  await userEvent.click(exemption(1));
  await userEvent.tab();
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    { assessmentId: "a0", studentId: "s0", score: null, absent: false, exempt: true },
  ]);
});

test("une dispense collée depuis Excel est enregistrée", async () => {
  const onSave = setup(book(3));
  paste(cell(1), "12\nx\n14");
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(onSave.mock.calls[0][0]).toHaveLength(3);
  expect(exemption(2)).toBeChecked();
});

const absence = (student: number, assessment = 1) =>
  screen.getByRole("checkbox", { name: `Élève ${student} absent à Contrôle ${assessment}` });

test("cocher l'absence l'enregistre, et la note ne compte plus", async () => {
  const onSave = setup({
    ...book(1, 2),
    grades: [
      { assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false },
      { assessmentId: "a1", studentId: "s0", score: 12, absent: false, exempt: false },
    ],
  });
  await userEvent.click(absence(1));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    { assessmentId: "a0", studentId: "s0", score: null, absent: true, exempt: false },
  ]);
  expect(absence(1)).toBeChecked();
  expect(cell(1)).toHaveValue("Abs");
  expect(screen.getByRole("row", { name: /Élève 1/ })).toHaveTextContent("12,00");
});

test("une absence et une dispense s'excluent, et décocher remet la note", async () => {
  const onSave = setup({ ...book(1), grades: [{ assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false }] });
  await userEvent.click(absence(1));
  await userEvent.click(exemption(1));
  expect(onSave).toHaveBeenLastCalledWith([{ assessmentId: "a0", studentId: "s0", score: null, absent: false, exempt: true }]);
  expect(absence(1)).not.toBeChecked();
  await userEvent.click(exemption(1));
  expect(onSave).toHaveBeenLastCalledWith([{ assessmentId: "a0", studentId: "s0", score: 9, absent: false, exempt: false }]);
});

test("décocher une absence déjà enregistrée laisse la case vide", async () => {
  const onSave = setup({ ...book(1), grades: [{ assessmentId: "a0", studentId: "s0", score: null, absent: true, exempt: false }] });
  expect(absence(1)).toBeChecked();
  await userEvent.click(absence(1));
  expect(onSave).toHaveBeenCalledExactlyOnceWith([
    { assessmentId: "a0", studentId: "s0", score: null, absent: false, exempt: false },
  ]);
  expect(cell(1)).toHaveValue("");
});

const searchable = (search: string, onSave = vi.fn().mockResolvedValue(undefined)) => {
  const gradebook = book(12);
  const grid = (text: string) => (
    <GradeGrid gradebook={gradebook} search={text} onSave={onSave} onEdit={vi.fn()} onTogglePublished={vi.fn()} onDirtyChange={vi.fn()} />
  );
  const { rerender } = render(grid(search));
  return { onSave, search: (text: string) => rerender(grid(text)) };
};

test("avec une recherche, la note va bien à l'étudiant affiché", async () => {
  const { onSave } = searchable("eleve 12");
  expect(screen.getAllByRole("row")).toHaveLength(2);
  await userEvent.type(cell(12), "14{Enter}");
  expect(onSave).toHaveBeenCalledExactlyOnceWith([{ assessmentId: "a0", studentId: "s11", score: 14, absent: false, exempt: false }]);
});

test("avec une recherche, coller une colonne est refusé", () => {
  const { onSave } = searchable("eleve 1");
  paste(cell(1), "12\n13");
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Efface la recherche");
});

test("une note refusée reste visible pendant une recherche", async () => {
  const { search } = searchable("");
  await userEvent.type(cell(3), "25");
  await userEvent.tab();
  search("eleve 12");
  expect(screen.getAllByRole("row")).toHaveLength(3);
  expect(cell(3)).toHaveValue("25");
});
