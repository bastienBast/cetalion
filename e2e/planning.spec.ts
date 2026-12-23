import { type Browser, expect, type Page, test } from "@playwright/test";

const PASSWORD = process.env.E2E_PASSWORD ?? "cetalion-local";
// Une salle et une semaine lointaine propres à chaque lancement, pour pouvoir relancer sur la même base.
const room = `R${Date.now().toString(36).toUpperCase()}`;
const monday = new Date(Date.UTC(2040, 0, 2) + (Math.floor(Date.now() / 1000) % 2500) * 7 * 86_400_000).toISOString().slice(0, 10);

async function openPlanning(browser: Browser, login: string, path: string, title: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
  await page.goto(path);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  return page;
}

test.describe.configure({ mode: "serial" });

test("un formateur ajoute une séance répétée pour deux classes", async ({ browser }) => {
  const page = await openPlanning(browser, "formateur1", `/planning?debut=${monday}&semaines=2`, "Planning");
  await page.getByRole("button", { name: /^Ajouter une séance le lundi/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/BTS CG1/).check();
  await dialog.getByLabel(/BTS GPME1/).check();
  await dialog.getByLabel("Matière").selectOption({ label: "Droit" });
  await dialog.getByLabel("Formateur").selectOption({ label: "Camille Exemple" });
  await dialog.getByLabel("Salle").fill(room);
  await dialog.getByLabel("Répétition").selectOption("1");
  await dialog.getByLabel("Jusqu'au").fill(new Date(Date.parse(monday) + 7 * 86_400_000).toISOString().slice(0, 10));
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("2 séances ajoutées.")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(room) })).toHaveCount(2);
});

test("l'administrateur est prévenu d'un conflit, puis annule une séance", async ({ browser }) => {
  const page = await openPlanning(browser, "admin", `/planning?debut=${monday}&semaines=2`, "Planning");
  await page.getByRole("button", { name: /^Ajouter une séance le lundi/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/BTS CG1/).check();
  await dialog.getByLabel("Matière").selectOption({ label: "Anglais" });
  await dialog.getByLabel("Salle").fill(room);
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(dialog.getByRole("alert")).toContainText("la salle, la classe BTS CG1");
  await dialog.getByRole("button", { name: "Retour" }).click();

  await page.getByRole("button", { name: new RegExp(room) }).first().click();
  await dialog.getByRole("button", { name: "Annuler la séance" }).click();
  await expect(page.getByText("Séance annulée.")).toBeVisible();
});

test("l'étudiant voit le planning de sa classe sur son téléphone, sans pouvoir le modifier", async ({ browser }) => {
  const page = await openPlanning(browser, "E101", "/mon-planning", "Mon planning");
  await page.setViewportSize({ width: 375, height: 700 });
  await expect(page.getByRole("heading", { name: /Cette semaine/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Semaine prochaine/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await page.getByLabel("Aller au").fill(monday);
  await expect(page.locator(".lesson", { hasText: room })).toHaveCount(2);
  await expect(page.locator(".lesson.cancelled", { hasText: room })).toContainText("Annulé");
  await expect(page.getByRole("button", { name: /Ajouter/ })).toHaveCount(0);
  await page.goto("/planning");
  await expect(page.getByRole("heading", { name: "Mes notes" })).toBeVisible();
});

test("un formateur supprime les séances répétées", async ({ browser }) => {
  const page = await openPlanning(browser, "formateur2", `/planning?debut=${monday}&semaines=2&formateur=tous`, "Planning");
  await page.getByRole("button", { name: new RegExp(room) }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Cette séance et les suivantes").check();
  await dialog.getByRole("button", { name: "Supprimer", exact: true }).click();
  await dialog.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByText("2 séances supprimées.")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(room) })).toHaveCount(0);
});
