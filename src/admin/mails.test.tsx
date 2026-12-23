import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as accounts from "./accountsApi";
import { MailsTab } from "./MailsTab";
import * as mails from "./mailsApi";
import * as setup from "./setupApi";

vi.mock("./accountsApi");
vi.mock("./mailsApi");
vi.mock("./setupApi");

beforeEach(() => {
  vi.mocked(setup.listClasses).mockResolvedValue([{ id: "c1", name: "BTS CG1", session: "2026/2028" }]);
  vi.mocked(accounts.listAccounts).mockResolvedValue([
    { id: "p1", login: "formateur1", fullName: "Camille Exemple", roles: ["trainer"], classId: null, closed: false },
    { id: "p2", login: "E101", fullName: "Alix Fictif", roles: ["student"], classId: "c1", closed: false },
    { id: "p4", login: "E099", fullName: "Compte Fermé", roles: ["student"], classId: null, closed: true },
    { id: "p3", login: "E102", fullName: "Bo Fictif", roles: ["student"], classId: "c1", closed: false },
  ]);
  vi.mocked(mails.loadMailing).mockResolvedValue({
    settings: { enabled: false, senderName: "", senderEmail: "", appUrl: "" },
    emails: new Map([["p2", "alix@example.com"]]),
    notices: [{ studentId: "p2", status: "pending", sentAt: null, error: "Limite atteinte." }],
  });
  vi.mocked(mails.loadProblem).mockResolvedValue({ problem: "L'expéditeur n'est pas encore validé." });
  vi.mocked(mails.saveEmail).mockResolvedValue();
  vi.mocked(mails.saveMailSettings).mockResolvedValue();
});

test("signale ce qui bloque l'envoi et l'état du dernier mail, sans lister les comptes fermés", async () => {
  render(<MailsTab />);
  expect(await screen.findByText(/pas encore validé/)).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Alix Fictif/ })).toHaveTextContent("En attente : Limite atteinte.");
  expect(screen.queryByText("Compte Fermé")).not.toBeInTheDocument();
});

test("enregistre une adresse valide, refuse une adresse invalide et permet de la retirer", async () => {
  render(<MailsTab />);
  const field = await screen.findByLabelText("Adresse de Bo Fictif");
  await userEvent.type(field, "bo@");
  await userEvent.tab();
  expect(await screen.findByText(/Adresse invalide/)).toBeInTheDocument();
  expect(mails.saveEmail).not.toHaveBeenCalled();
  await userEvent.type(field, "ecole.fr");
  await userEvent.tab();
  expect(mails.saveEmail).toHaveBeenLastCalledWith("p3", "bo@ecole.fr");
  await userEvent.clear(screen.getByLabelText("Adresse de Alix Fictif"));
  await userEvent.tab();
  expect(mails.saveEmail).toHaveBeenLastCalledWith("p2", "");
});

test("un formateur a aussi une adresse, pour retrouver son mot de passe", async () => {
  render(<MailsTab />);
  await userEvent.selectOptions(await screen.findByLabelText("Afficher"), "Formateurs et administrateurs");
  expect(screen.queryByText("Alix Fictif")).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Adresse de Camille Exemple"), "camille@ecole.fr");
  await userEvent.tab();
  expect(mails.saveEmail).toHaveBeenLastCalledWith("p1", "camille@ecole.fr");
});

test("n'active pas les mails sans expéditeur", async () => {
  render(<MailsTab />);
  await userEvent.click(await screen.findByLabelText("Prévenir les étudiants par mail"));
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("expéditeur");
  await userEvent.type(screen.getByLabelText("Nom de l'expéditeur"), "CFA Exemple");
  await userEvent.type(screen.getByLabelText("Adresse de l'expéditeur"), "cfa@ecole.fr");
  await userEvent.click(screen.getByRole("button", { name: "Enregistrer" }));
  expect(mails.saveMailSettings).toHaveBeenCalledWith({
    enabled: true, senderName: "CFA Exemple", senderEmail: "cfa@ecole.fr", appUrl: "",
  });
});

test("montre pourquoi un mail d'essai a échoué", async () => {
  vi.mocked(mails.sendTestMail).mockResolvedValue("Brevo refuse la clé.");
  render(<MailsTab />);
  await userEvent.type(await screen.findByLabelText("Envoyer un mail d'essai à"), "moi@ecole.fr");
  await userEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Brevo refuse la clé.");
});
