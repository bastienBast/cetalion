import { expect, test, vi } from "vitest";
import { brevoBody, deliver, type Delivery, isFictional, type Outcome, readReply, senderProblem, type StudentMail, writeMail } from "./mails.ts";

const mail = (change: Partial<StudentMail> = {}): StudentMail => ({
  notice_ids: [1], full_name: "Alix <b>", email: "alix@ecole.fr", subjects: ["Droit"], semesters: [], ...change,
});
const settings = { enabled: true, sender_name: "CFA & Co", sender_email: "cfa@ecole.fr", app_url: "https://app.fr/?a=1&b=2" };

test("reconnaît les adresses fictives sans bloquer les vraies", () => {
  for (const email of ["a@example.com", "a@sous.example.org", "a@comptes.cetalion.invalid", "a@x.test"]) {
    expect(isFictional(email)).toBe(true);
  }
  for (const email of ["a@monexample.com", "a@contest.fr", "example.com@ecole.fr"]) expect(isFictional(email)).toBe(false);
});

test("un seul mail regroupe les matières et les bulletins", () => {
  const { subject, lines } = writeMail(mail({ subjects: ["Anglais", "Droit"], semesters: [1] }));
  expect(subject).toBe("Nouvelle note et bulletin disponibles");
  expect(lines[1]).toContain("Anglais et Droit");
  expect(lines[2]).toBe("Ton bulletin du semestre 1 est disponible.");
  expect(writeMail(mail({ subjects: [], semesters: [1, 2] })).lines[1]).toContain("semestres 1 et 2");
});

test("le contenu HTML est protégé et porte l'expéditeur réglé", () => {
  const body = brevoBody(settings, writeMail(mail()));
  expect(body.sender).toEqual({ name: "CFA & Co", email: "cfa@ecole.fr" });
  expect(body.htmlContent).toContain("Alix &lt;b&gt;");
  expect(body.htmlContent).toContain("?a=1&amp;b=2");
  expect(body.textContent).toContain("https://app.fr/?a=1&b=2");
  expect(brevoBody({ ...settings, app_url: "" }, writeMail(mail())).htmlContent).not.toContain("href");
});

test("n'accepte qu'un expéditeur validé, par son domaine ou par son adresse", () => {
  const domains = [{ domain_name: "ecole.fr", authenticated: false }, { domain_name: "valide.fr", authenticated: true }];
  const senders = [{ email: "seul@ecole.fr", active: true }, { email: "inactif@ecole.fr", active: false }];
  expect(senderProblem("notes@Valide.fr", senders, domains)).toBeNull();
  expect(senderProblem("Seul@ecole.fr", senders, domains)).toBeNull();
  for (const email of ["notes@ecole.fr", "inactif@ecole.fr", "notes@sous.valide.fr"]) {
    expect(senderProblem(email, senders, domains)).toContain("pas encore validé");
  }
});

test("distingue un refus isolé d'un blocage général", () => {
  expect(readReply(201, null).result).toBe("sent");
  expect(readReply(400, { code: "invalid_parameter" }).result).toBe("retry");
  expect(readReply(400, { code: "not_enough_credits" }).result).toBe("stop");
  for (const status of [401, 402, 429, 500]) expect(readReply(status, null).result).toBe("stop");
});

test("n'envoie rien aux adresses fictives et s'arrête quand Brevo bloque tout", async () => {
  const replies: Delivery[] = [
    { result: "sent" }, { result: "retry", error: "refus" }, { result: "stop", error: "limite" },
  ];
  const post = vi.fn(async () => replies.shift()!);
  const outcomes: Outcome[] = [];
  const ids = [1, 2, 3, 4, 5, 6];
  const mails = ids.map((id) => mail({ notice_ids: [id], email: id === 1 ? "a@example.com" : `e${id}@ecole.fr` }));
  await deliver(mails, post, async (outcome) => void outcomes.push(outcome));
  expect(post).toHaveBeenCalledTimes(3);
  expect(outcomes.map(({ status, error }) => [status, error])).toEqual([
    ["skipped", null], ["sent", null], ["pending", "refus"], ["pending", "limite"], ["pending", "limite"], ["pending", "limite"],
  ]);
});
