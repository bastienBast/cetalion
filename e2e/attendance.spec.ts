import { readFile } from "node:fs/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";

const PASSWORD = process.env.E2E_PASSWORD ?? "cetalion-local";
const room = `P${Date.now().toString(36).toUpperCase()}`;
const today = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());

async function signIn(browser: Browser, login: string, path: string, phone = false): Promise<Page> {
  const context = await browser.newContext({ timezoneId: "Europe/Paris", viewport: phone ? { width: 375, height: 750 } : undefined });
  const page = await context.newPage();
  await page.goto("/");
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
  await page.goto(path);
  return page;
}

async function draw(page: Page) {
  const pad = page.getByRole("img", { name: "Zone de signature" });
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6);
  await page.mouse.down();
  for (const [x, y] of [[0.3, 0.2], [0.35, 0.7], [0.5, 0.3], [0.6, 0.65], [0.8, 0.4]]) {
    await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 4 });
  }
  await page.mouse.up();
}

test("une séance est signée par un étudiant, puis par le formateur, et donne un PDF", async ({ browser }) => {
  test.setTimeout(90_000);
  const trainer = await signIn(browser, "formateur1", "/planning");
  await trainer.getByRole("button", { name: "Ajouter une séance", exact: true }).click();
  const form = trainer.getByRole("dialog");
  await form.getByLabel(/BTS CG1/).check();
  await form.getByLabel("Matière").selectOption({ label: "Droit" });
  await form.getByLabel("Formateur").selectOption({ label: "Camille Exemple" });
  await form.getByLabel("Date").fill(today);
  await form.getByLabel("Début").fill("00:00");
  await form.getByLabel("Fin", { exact: true }).fill("23:59");
  await form.getByLabel("Salle").fill(room);
  await form.getByRole("button", { name: "Enregistrer" }).click();
  // Les séances fictives du jour peuvent se chevaucher : l'alerte de conflit n'empêche pas d'enregistrer.
  const anyway = form.getByRole("button", { name: "Enregistrer quand même" });
  await expect(anyway.or(trainer.getByText("Séance ajoutée."))).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(trainer.getByText("Séance ajoutée.")).toBeVisible();

  await trainer.goto("/presence");
  await trainer.getByRole("button", { name: /00:00 – 23:59.*Droit.*À ouvrir/ }).click();
  await trainer.getByRole("button", { name: "Ouvrir la signature" }).click();
  const code = (await trainer.getByLabel(/^Code \d{6}$/).getAttribute("aria-label"))!.slice(5);

  const student = await signIn(browser, "E101", "/ma-presence", true);
  const card = student.getByRole("form", { name: "Signer Droit" }).filter({ hasText: room });
  await card.getByLabel("Code affiché par le formateur").fill(code === "000000" ? "111111" : "000000");
  await draw(student);
  await card.getByRole("button", { name: "Je certifie être présent" }).click();
  await expect(card.getByRole("alert")).toContainText("Ce code n'est pas le bon");
  await card.getByLabel("Code affiché par le formateur").fill(code);
  if (process.env.SHOTS) await student.screenshot({ path: `${process.env.SHOTS}/etudiant.png`, fullPage: true });
  await card.getByRole("button", { name: "Je certifie être présent" }).click();
  await expect(student.getByText("Ta présence en Droit est signée.")).toBeVisible();
  expect(await student.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // La feuille du formateur se met à jour toute seule.
  await expect(trainer.getByRole("img", { name: "Signature de Étudiant Fictif 01" })).toBeVisible({ timeout: 15_000 });
  await trainer.getByRole("button", { name: "Faire signer Étudiant Fictif 02 ici" }).click();
  await draw(trainer);
  await trainer.getByRole("button", { name: "Signer", exact: true }).click();
  await expect(trainer.getByText("sur l'appareil du formateur")).toBeVisible();
  if (process.env.SHOTS) await trainer.screenshot({ path: `${process.env.SHOTS}/formateur.png`, fullPage: true });
  await trainer.getByRole("button", { name: /Noter absents les \d+ restants/ }).click();
  await trainer.getByRole("button", { name: "Signer et terminer" }).click();
  await draw(trainer);
  await trainer.getByRole("button", { name: "Signer", exact: true }).click();
  await expect(trainer.getByText(/Feuille signée par Camille Exemple/)).toBeVisible();

  const admin = await signIn(browser, "admin", trainer.url());
  const [download] = await Promise.all([
    admin.waitForEvent("download"),
    admin.getByRole("button", { name: "Télécharger en PDF" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^Emargement - .*Droit\.pdf$/);
  expect((await readFile(await download.path())).subarray(0, 4).toString()).toBe("%PDF");
  if (process.env.SHOTS) await download.saveAs(`${process.env.SHOTS}/feuille.pdf`);

  // Une séance signée ne se supprime plus depuis le planning, tant que sa feuille existe.
  await admin.goto(`/planning?debut=${today}&formateur=tous`);
  await admin.getByRole("button", { name: new RegExp(room) }).click();
  await admin.getByRole("button", { name: "Supprimer", exact: true }).click();
  await admin.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(admin.getByRole("alert")).toContainText("a une feuille de présence");
  await admin.goto(trainer.url());
  await admin.getByRole("button", { name: "Supprimer la feuille" }).click();
  await admin.getByLabel(/écris « Droit »/).fill("Droit");
  await admin.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(admin.getByRole("button", { name: "Ouvrir la signature" })).toBeVisible();
  await admin.goto(`/planning?debut=${today}&formateur=tous`);
  await admin.getByRole("button", { name: new RegExp(room) }).click();
  await admin.getByRole("button", { name: "Supprimer", exact: true }).click();
  await admin.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(admin.getByText("Séance supprimée.")).toBeVisible();
});
