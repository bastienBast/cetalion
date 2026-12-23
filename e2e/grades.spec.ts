import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { readSheet } from "read-excel-file/node";
import writeXlsxFile from "write-excel-file/node";

// Données fictives, avec un suffixe pour pouvoir relancer les tests sur la même base.
const run = Date.now().toString(36).toUpperCase();
const className = `Classe ${run}`;
const logins = Array.from({ length: 12 }, (_, i) => `X${run}${String(i + 1).padStart(2, "0")}`);
const PASSWORD = process.env.E2E_PASSWORD ?? "cetalion-local";
const HEADER = ["Classe", "Identifiant", "Nom", "Semestre", "Matière", "Coef.", "Note", "Barème", "Date", "Commentaire"];

let file: string;
let passwords: Map<string, string>;

async function signIn(browser: Browser, login: string, password = PASSWORD): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  return page;
}

async function openGradebook(page: Page) {
  await page.getByRole("link", { name: "Notes", exact: true }).click();
  await page.getByRole("combobox", { name: "Classe", exact: true }).selectOption({ label: `${className} (2024/2026)` });
  await page.getByRole("combobox", { name: "Matière", exact: true }).selectOption({ label: `Matière ${run}` });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  file = join(await mkdtemp(join(tmpdir(), "cetalion-")), "notes.xlsx");
  const rows = logins.map((login, i) => [
    className, login, `Fictif ${String(i + 1).padStart(2, "0")}`, "Semestre 1", `Matière ${run}`, 3, i + 5, 20, "2026-03-12", "",
  ]);
  await writeXlsxFile([HEADER, ...rows], { sheet: "Notes" }).toFile(file);
});

test("l'administrateur importe douze étudiants et leurs notes", async ({ browser }) => {
  const page = await signIn(browser, "admin");
  await page.getByRole("button", { name: "Import et export" }).click();
  await page.getByLabel(/Fichier Excel/).setInputFiles(file);
  await expect(page.getByText("12 étudiants, dont 12 nouveaux comptes")).toBeVisible();
  await page.getByRole("button", { name: "Importer", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("row")).toHaveCount(13);
  const cells = await dialog.getByRole("cell").allTextContents();
  passwords = new Map(logins.map((login) => [login, cells[cells.indexOf(login) + 1]]));
  await dialog.getByRole("button", { name: "J'ai noté" }).click();
  await expect(page.getByText("12 notes ajoutées dans 1 nouvelle évaluation")).toBeVisible();

  // Le même fichier n'ajoute rien la seconde fois.
  await page.getByLabel(/Fichier Excel/).setInputFiles(file);
  await expect(page.getByText("dont 0 nouveau compte")).toBeVisible();
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByText("0 note ajoutée dans 0 nouvelle évaluation")).toBeVisible();

  await page.getByRole("button", { name: "Classes et matières" }).click();
  await page.getByRole("button", { name: new RegExp(className) }).click();
  await expect(page.getByText("Sans formateur")).toBeVisible();
  await page.getByLabel(`Formateur de Matière ${run}`).selectOption({ label: "Camille Exemple" });
  await expect(page.getByText("Sans formateur")).toBeHidden();
});

test("le formateur crée une évaluation, colle douze notes et publie", async ({ browser }) => {
  const page = await signIn(browser, "formateur1");
  await openGradebook(page);
  await expect(page.getByLabel("Fictif 12, Évaluation du 12/03/2026")).toHaveValue("16");

  await page.getByRole("button", { name: "Nouvelle évaluation" }).click();
  await page.getByLabel("Titre").fill("Dossier");
  await page.getByLabel("Barème").fill("10");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  const first = page.getByLabel("Fictif 01, Dossier");
  await first.focus();
  await first.evaluate((input) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text", ["8,5", "Abs", "6", "x", ...Array(8).fill("6")].join("\r\n"));
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("td.saving")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Fictif 01/ })).toContainText("11,00");

  await page.getByRole("button", { name: "Dossier : publier aux étudiants" }).click();
  await expect(page.getByRole("button", { name: "Dossier : masquer aux étudiants" })).toBeVisible();
  await page.reload();
  await expect(first).toHaveValue("8,5");
  await expect(page.getByLabel("Fictif 02, Dossier")).toHaveValue("Abs");
  await expect(page.getByLabel("Fictif 04, Dossier")).toHaveValue("Disp.");
  await expect(page.getByLabel("Fictif 04 dispensé de Dossier")).toBeChecked();
  await page.getByLabel("Fictif 05 dispensé de Dossier").check();
  await expect(page.getByLabel("Fictif 05, Dossier")).toHaveValue("Disp.");
  await expect(page.locator("td.saving")).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Fictif 05 dispensé de Dossier")).toBeChecked();
});

test("une coupure de connexion garde la note à l'écran", async ({ browser }) => {
  const page = await signIn(browser, "formateur1");
  await openGradebook(page);
  const cell = page.getByLabel("Fictif 03, Dossier");
  await expect(cell).toHaveValue("6");
  await page.context().setOffline(true);
  await cell.fill("7");
  await cell.press("Enter");
  await expect(page.getByRole("alert")).toContainText("1 note non enregistrée");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByRole("alert")).toBeHidden();
  await page.reload();
  await expect(cell).toHaveValue("7");
});

test("l'étudiant choisit son mot de passe et ne voit que sa note publiée", async ({ browser }) => {
  const page = await signIn(browser, logins[0].toLowerCase(), passwords.get(logins[0]));
  await page.setViewportSize({ width: 375, height: 700 });
  await expect(page.getByRole("heading", { name: "Choisis ton mot de passe" })).toBeVisible();
  await page.getByLabel("Nouveau mot de passe").fill("un-secret-fictif");
  await page.getByLabel("Répète le mot de passe").fill("un-secret-fictif");
  await page.getByRole("button", { name: "Enregistrer" }).click();

  await expect(page.getByRole("heading", { name: "Mes notes" })).toBeVisible();
  await expect(page.getByText("8,5/10")).toBeVisible();
  await expect(page.getByText("Évaluation du 12/03/2026")).toHaveCount(0);
  await expect(page.getByRole("listitem")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Mes notes" })).toBeVisible();
});

test("la base refuse à l'étudiant ce que l'écran ne propose pas", async ({ browser }) => {
  const page = await signIn(browser, logins[0], "un-secret-fictif");
  await expect(page.getByText("8,5/10")).toBeVisible();
  const url = process.env.VITE_SUPABASE_URL ?? (await readFile(".env.local", "utf8")).match(/URL=(.*)/)![1];
  const session = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.endsWith("-auth-token"))!;
    return JSON.parse(localStorage.getItem(key)!).access_token as string;
  });
  const apikey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? (await readFile(".env.local", "utf8")).match(/KEY=(.*)/)![1];
  const headers = { apikey, Authorization: `Bearer ${session}` };
  const grades = await page.request.get(`${url}/rest/v1/grades?select=score`, { headers });
  expect(await grades.json()).toEqual([{ score: 8.5 }]);
  const created = await page.request.post(`${url}/functions/v1/manage-accounts`, {
    headers,
    data: { action: "create", accounts: [{ login: "intrus", fullName: "Intrus", roles: ["admin"] }] },
  });
  expect(created.status()).toBe(403);
});

test("l'administrateur réinitialise un mot de passe et exporte les notes", async ({ browser }) => {
  const page = await signIn(browser, "admin");
  await page.getByRole("button", { name: "Comptes" }).click();
  await page.getByLabel("Rechercher").fill(logins[0]);
  await page.getByRole("button", { name: /Réinitialiser le mot de passe/ }).click();
  await page.getByRole("button", { name: "Confirmer" }).click();
  const password = await page.getByRole("dialog").locator("code").textContent();
  await page.getByRole("button", { name: "J'ai noté" }).click();

  await page.getByRole("button", { name: "Import et export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter toutes les notes" }).click();
  const exported = await readSheet(await (await download).path());
  expect(exported[0].slice(0, 10)).toEqual(HEADER);
  const mine = exported.filter((row) => row[0] === className);
  expect(mine).toHaveLength(24);
  expect(mine.filter((row) => row[6] === "Absent")).toHaveLength(1);
  expect(mine.filter((row) => row[6] === "Dispensé")).toHaveLength(2);

  const student = await signIn(browser, logins[0], password!);
  await expect(student.getByRole("heading", { name: "Choisis ton mot de passe" })).toBeVisible();
});
