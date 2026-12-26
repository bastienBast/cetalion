import { expect, test } from "vitest";
import { brevoBody } from "../send-mails/mails.ts";
import { type LateInvoice, type Reminder, writeReminder } from "./reminder.ts";

const invoice = (change: Partial<LateInvoice> = {}): LateInvoice => ({
  number: "F-1", label: "Avance (40 %)", amount: 1000.1, invoicedOn: "2026-11-02", student: "Alix Fictif",
  company: "Entreprise", reference: "D-1", ...change,
});
const reminder = (invoices: LateInvoice[]): Reminder =>
  ({ opco: "AKTO", email: "akto@opco.fr", reply_to: "compta@ecole.fr", school: "CFA Exemple", invoices });
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

test("une relance groupe les factures et donne le total", () => {
  const mail = writeReminder(reminder([invoice(), invoice({ number: "", reference: "", company: "", amount: 2000.2 })]));
  expect(mail.subject).toBe("Relance : 2 factures en attente de paiement");
  const text = plain(mail.lines.join("\n"));
  expect(text).toContain("- Facture F-1 du 02/11/2026 : 1 000,10 €, dossier D-1, apprenti : Alix Fictif, entreprise : Entreprise, Avance (40 %)");
  expect(text).toContain("- Facture du 02/11/2026 : 2 000,20 €, apprenti : Alix Fictif, Avance (40 %)");
  expect(text).toContain("Total : 3 000,30 €");
});

test("les réponses vont à l'établissement, et le mail ne propose pas d'ouvrir l'application", () => {
  const settings = { enabled: true, sender_name: "CFA", sender_email: "notes@ecole.fr", app_url: "" };
  const body = brevoBody(settings, writeReminder(reminder([invoice()])));
  expect(body).toMatchObject({ replyTo: { email: "compta@ecole.fr" }, to: [{ email: "akto@opco.fr", name: "AKTO" }] });
  expect(body.htmlContent).not.toContain("href");
});
