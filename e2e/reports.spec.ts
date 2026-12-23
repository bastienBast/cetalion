import { readFile } from "node:fs/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";

// Ce parcours utilise la classe fictive BTS CG1 des données de départ.
const PASSWORD = process.env.E2E_PASSWORD ?? "cetalion-local";
const STUDENT = "Étudiant Fictif 03";
// Des textes différents à chaque passage, pour pouvoir relancer les tests sur la même base.
const run = Date.now().toString(36);
const COMMENT = `Bon semestre (${run}).`;
const APPRECIATION = `De vrais progrès (${run}).`;

async function signIn(browser: Browser, login: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
  return page;
}
async function openReports(browser: Browser) {
  const page = await signIn(browser, "admin");
  await page.getByRole("link", { name: "Bulletins" }).click();
  await page.getByRole("combobox").selectOption({ label: "BTS CG1 (2026/2028)" });
  return { page, row: page.getByRole("row", { name: new RegExp(STUDENT) }) };
}
async function pdfOf(page: Page, button: string) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: button }).click();
  const file = await download;
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  return { name: file.suggestedFilename(), pages: bytes.toString("latin1").match(/\/Type \/Page\b/g)?.length };
}

test.describe.configure({ mode: "serial" });

test("le formateur écrit une appréciation", async ({ browser }) => {
  const page = await signIn(browser, "formateur1");
  const course = page.getByLabel("Classe et matière");
  await expect(course.locator("option").first()).toBeAttached();
  const label = (await course.locator("option").allTextContents()).find((text) => text.startsWith("BTS CG1"))!;
  await course.selectOption({ label });
  await page.getByRole("button", { name: "Appréciations" }).click();
  const field = page.getByLabel(`Appréciation de ${STUDENT}`);
  await field.fill(APPRECIATION);
  await field.blur();
  await expect(page.getByText("Enregistré", { exact: true })).toBeVisible();
  await page.reload();
  await expect(field).toHaveValue(APPRECIATION);
});

test("l'administrateur prépare, publie et télécharge les bulletins", async ({ browser }) => {
  const { page, row } = await openReports(browser);
  const reopen = row.getByRole("button", { name: "Rouvrir" });
  await expect(row.getByRole("textbox")).toBeVisible();
  if (await reopen.isVisible()) await reopen.click();
  await row.getByRole("textbox").fill(COMMENT);
  await row.getByRole("button", { name: "Publier" }).click();
  await expect(row).toContainText("Publié le");
  await expect(row.getByRole("textbox")).toBeDisabled();

  const one = await pdfOf(page, `Télécharger le bulletin de ${STUDENT}`);
  expect(one).toEqual({ name: `Bulletin S1 - ${STUDENT}.pdf`, pages: 1 });
  const all = await pdfOf(page, "PDF de la classe");
  expect(all).toEqual({ name: "Bulletin S1 - BTS CG1.pdf", pages: 12 });

  await page.getByRole("button", { name: `Aperçu du bulletin de ${STUDENT}` }).click();
  await expect(page.getByTitle("Aperçu du bulletin")).toBeVisible();
});

test("l'étudiant ne voit que son bulletin publié, puis plus rien une fois rouvert", async ({ browser }) => {
  const student = await signIn(browser, "E103");
  const reports = student.getByRole("region", { name: "Mes bulletins" });
  await expect(reports.getByRole("button")).toHaveCount(1);
  expect((await pdfOf(student, "Semestre 1")).pages).toBe(1);
  await student.goto("/bulletins");
  await expect(student.getByRole("heading", { name: "Mes notes" })).toBeVisible();

  const { row } = await openReports(browser);
  await row.getByRole("button", { name: "Rouvrir" }).click();
  await expect(row).toContainText("Projet");
  await student.reload();
  await expect(student.getByText("Moyenne du diplôme")).toBeVisible();
  await expect(reports).toHaveCount(0);
});
