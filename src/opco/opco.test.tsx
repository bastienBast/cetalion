import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as accounts from "../admin/accountsApi";
import { today } from "../lib/dates";
import { OpcoPage } from "./OpcoPage";
import * as api from "./opcoApi";
import { readEuros, toRow } from "./payments";

vi.mock("../admin/accountsApi");
vi.mock("./opcoApi");

const file: api.OpcoFile = {
  id: "f1", studentId: "p1", studentName: "Alix Fictif", company: "Entreprise", opcoId: "o1", reference: "D-1",
  startsOn: "2026-01-01", endsOn: "2027-12-31", annualAmount: 7500, note: "", remindersPaused: false,
};
const payment = (change: Partial<api.Payment>): api.Payment => ({
  id: "e1", fileId: "f1", label: "Avance", amount: 3000, dueOn: "2026-01-01", invoicedOn: null, invoiceNumber: "", paidOn: null, ...change,
});
const data: api.OpcoData = {
  opcos: [{ id: "o1", name: "AKTO", email: "akto@opco.fr" }, { id: "o2", name: "ATLAS", email: "" }],
  files: [file],
  payments: [
    payment({ id: "e1", invoicedOn: "2026-01-05", invoiceNumber: "F-1" }),
    payment({ id: "e2", label: "7e mois", amount: 2250 }),
  ],
  settings: { paymentDays: 30, automatic: false, repeatDays: 15, maxReminders: 3, replyTo: "compta@ecole.fr" },
  reminders: [],
  schoolName: "CFA Exemple",
};

beforeEach(() => {
  vi.mocked(api.loadOpcoData).mockResolvedValue(data);
  vi.mocked(api.savePayment).mockResolvedValue();
  vi.mocked(api.createFile).mockResolvedValue();
  vi.mocked(accounts.listAccounts).mockResolvedValue([
    { id: "p1", login: "E101", fullName: "Alix Fictif", roles: ["student"], classId: "c1", closed: false },
    { id: "p2", login: "formateur1", fullName: "Camille Exemple", roles: ["trainer"], classId: null, closed: false },
  ]);
});

test("une facture est en retard le lendemain du délai", () => {
  const sent = payment({ invoicedOn: "2026-11-01" });
  expect(toRow(sent, file, 30, "2026-12-01").state).toBe("waiting");
  expect(toRow(sent, file, 30, "2026-12-02")).toMatchObject({ state: "late", daysLate: 1 });
  expect(toRow(payment({}), file, 30, "2025-12-31").state).toBe("upcoming");
  expect(toRow({ ...sent, paidOn: "2026-12-20" }, file, 30, "2026-12-25").state).toBe("paid");
});

test("lit les montants tels qu'on les écrit", () => {
  expect(readEuros("7 500,50 €")).toBe(7500.5);
  expect(readEuros("7500")).toBe(7500);
  for (const text of ["", "0", "-5", "7,555", "abc"]) expect(readEuros(text)).toBeNull();
});

test("marque une facture en retard comme payée aujourd'hui", async () => {
  render(<OpcoPage />);
  const row = await screen.findByRole("row", { name: /F-1/ });
  expect(row).toHaveTextContent("En retard de");
  await userEvent.click(within(row).getByRole("button", { name: "Marquer payée" }));
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  expect(api.savePayment).toHaveBeenCalledWith(expect.objectContaining({ id: "e1", amount: 3000, paidOn: today() }));
  expect(await screen.findByText("Échéance enregistrée.")).toBeInTheDocument();
});

test("un nouveau dossier montre ses échéances avant de les créer", async () => {
  render(<OpcoPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Dossiers" }));
  await userEvent.click(screen.getByRole("button", { name: "Nouveau dossier" }));
  await screen.findByRole("option", { name: "Alix Fictif" });
  expect(screen.queryByRole("option", { name: "Camille Exemple" })).not.toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Élève"), "p1");
  await userEvent.selectOptions(screen.getByLabelText("OPCO"), "o2");
  await userEvent.type(screen.getByLabelText("Début du contrat"), "2026-09-01");
  await userEvent.type(screen.getByLabelText("Fin du contrat"), "2028-08-31");
  await userEvent.type(screen.getByLabelText(/Montant pris en charge/), "7 500");
  expect(screen.getByText(/Année 2, solde/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  const [saved, schedule] = vi.mocked(api.createFile).mock.calls[0];
  expect(saved).toMatchObject({ studentId: "p1", studentName: "Alix Fictif", opcoId: "o2", annualAmount: 7500 });
  expect(schedule).toHaveLength(7);
});

test("une relance ne part qu'après l'aperçu", async () => {
  vi.mocked(api.sendReminder).mockResolvedValue(null);
  render(<OpcoPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Relances" }));
  await userEvent.click(screen.getByRole("button", { name: "Préparer la relance" }));
  expect(screen.getByText(/Facture F-1 du 05\/01\/2026/)).toBeInTheDocument();
  expect(api.sendReminder).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Envoyer la relance" }));
  expect(api.sendReminder).toHaveBeenCalledWith("o1");
  expect(await screen.findByText(/Relance envoyée à AKTO/)).toBeInTheDocument();
});

test("un dossier suspendu ou un OPCO sans adresse n'est pas relancé", async () => {
  vi.mocked(api.loadOpcoData).mockResolvedValueOnce({ ...data, files: [{ ...file, opcoId: "o2" }] });
  const { unmount } = render(<OpcoPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Relances" }));
  expect(screen.getByText(/Indique l'adresse de l'OPCO/)).toBeInTheDocument();
  unmount();
  vi.mocked(api.loadOpcoData).mockResolvedValueOnce({ ...data, files: [{ ...file, remindersPaused: true }] });
  render(<OpcoPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Relances" }));
  expect(screen.getByText("Aucune facture à relancer.")).toBeInTheDocument();
});
