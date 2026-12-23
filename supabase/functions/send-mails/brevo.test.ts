import { expect, test, vi } from "vitest";
import { findProblem } from "./brevo.ts";

const settings = { enabled: true, sender_name: "CFA", sender_email: "notes@ecole.fr", app_url: "" };

function brevoAnswers(status: number, authenticated: boolean) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    Response.json(
      url.endsWith("/domains") ? { domains: [{ domain_name: "ecole.fr", authenticated }] } : { senders: [] },
      { status },
    )));
}

test("ne laisse partir les mails que si Brevo connaît l'expéditeur", async () => {
  brevoAnswers(200, true);
  expect(await findProblem("cle", settings)).toBeNull();
  brevoAnswers(200, false);
  expect(await findProblem("cle", settings)).toContain("pas encore validé");
  brevoAnswers(401, true);
  expect(await findProblem("cle", settings)).toContain("Brevo refuse la clé");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("réseau"); }));
  expect(await findProblem("cle", settings)).toBe("Brevo ne répond pas.");
  expect(await findProblem(undefined, settings)).toContain("clé Brevo");
});
