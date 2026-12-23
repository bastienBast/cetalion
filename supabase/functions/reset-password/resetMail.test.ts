import { expect, test } from "vitest";
import { brevoBody } from "../send-mails/mails.ts";
import { writeResetMail } from "./resetMail.ts";

test("le mail nomme le compte et son bouton ouvre la page du nouveau mot de passe", () => {
  const app_url = "https://app.fr/accueil?x=1";
  const message = writeResetMail({ login: "E101", full_name: "Alix", email: "alix@ecole.fr" }, app_url, "abc123");
  const body = brevoBody({ enabled: false, sender_name: "CFA", sender_email: "cfa@ecole.fr", app_url }, message);
  expect(body.textContent).toContain("compte E101");
  expect(body.textContent).toContain("Choisir mon mot de passe : https://app.fr/nouveau-mot-de-passe#jeton=abc123");
  expect(body.htmlContent).toContain('href="https://app.fr/nouveau-mot-de-passe#jeton=abc123"');
  expect(body.htmlContent).not.toContain("Ouvrir mon espace");
});
