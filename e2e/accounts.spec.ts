import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { readSheet } from "read-excel-file/node";
import writeXlsxFile from "write-excel-file/node";
import { openCourse } from "./gradebook";

// Données fictives, avec un suffixe pour pouvoir relancer les tests sur la même base.
const run = Date.now().toString(36).toUpperCase();
const [oldClass, newClass] = [`Avant ${run}`, `Après ${run}`];
const [moved, unused] = [`M${run}`, `V${run}`];
const PASSWORD = process.env.E2E_PASSWORD ?? "cetalion-local";
const HEADER = [
  "Classe", "Identifiant", "Nom", "Semestre", "Matière", "Coef.", "Note", "Barème", "Date", "Commentaire",
  "Évaluation", "Coef. évaluation", "Session", "Classe actuelle", "Session actuelle",
];

let password: string;

async function signIn(browser: Browser, login: string, secret: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(secret);
  await page.getByRole("button", { name: "Se connecter" }).click();
  return page;
}
async function openAccounts(browser: Browser, search: string) {
  const page = await signIn(browser, "admin", PASSWORD);
  await page.getByRole("button", { name: "Comptes" }).click();
  await page.getByLabel("Rechercher").fill(search);
  return page;
}

test.describe.configure({ mode: "serial" });

test("importe, exporte et réimporte un étudiant qui a changé de classe", async ({ browser }) => {
  const file = join(await mkdtemp(join(tmpdir(), "cetalion-")), "notes.xlsx");
  const line = (className: string, note: number, date: string) => [
    className, moved, `Déplacé ${run}`, "Semestre 1", `Droit ${run}`, 2, note, 20, date, "",
    "Contrôle", 1, "2026/2028", newClass, "2026/2028",
  ];
  await writeXlsxFile([HEADER, line(oldClass, 11, "2026-10-05"), line(newClass, 15, "2026-12-07")], { sheet: "Notes" }).toFile(file);

  const page = await signIn(browser, "admin", PASSWORD);
  await page.getByRole("button", { name: "Import et export" }).click();
  await page.getByLabel(/Fichier Excel/).setInputFiles(file);
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  password = (await page.getByRole("dialog").locator("code").textContent())!;
  await page.getByRole("button", { name: "J'ai noté" }).click();
  await expect(page.getByText("2 notes ajoutées dans 2 nouvelles évaluations")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exporter toutes les notes" }).click();
  const exported = await (await download).path();
  const mine = (await readSheet(exported)).filter((row) => row[1] === moved);
  expect(mine.map((row) => [row[0], row[6], row[13]])).toEqual([[newClass, 15, newClass], [oldClass, 11, newClass]]);

  await page.getByLabel(/Fichier Excel/).setInputFiles({
    name: "export.xlsx", mimeType: "application/octet-stream", buffer: await readFile(exported),
  });
  await expect(page.getByText("dont 0 nouveau compte")).toBeVisible();
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await expect(page.getByText("0 note ajoutée dans 0 nouvelle évaluation")).toBeVisible();

  await page.getByRole("button", { name: "Comptes" }).click();
  await page.getByLabel("Rechercher").fill(moved);
  await expect(page.getByLabel(`Rattachement de Déplacé ${run}`).locator("option:checked")).toHaveText(`${newClass} (2026/2028)`);
});

test("supprime définitivement un compte vide", async ({ browser }) => {
  const page = await openAccounts(browser, unused);
  await page.getByLabel("Identifiant").fill(unused);
  await page.getByLabel("Nom complet").fill(`Vide ${run}`);
  await page.getByRole("form", { name: "Créer un compte" }).getByLabel("Classe").selectOption({ label: "BTS CG1 (2026/2028)" });
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await page.getByRole("button", { name: "J'ai noté" }).click();
  await page.getByRole("button", { name: `Supprimer le compte de Vide ${run}` }).click();
  await page.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByText(`Le compte de Vide ${run} est supprimé.`)).toBeVisible();
  await expect(page.getByRole("cell", { name: unused })).toHaveCount(0);
});

test("ferme un compte noté, garde ses notes, puis le rouvre", async ({ browser }) => {
  const student = await signIn(browser, moved, password);
  await expect(student.getByRole("heading", { name: "Choisis ton mot de passe" })).toBeVisible();

  const page = await openAccounts(browser, moved);
  await page.getByRole("button", { name: `Supprimer le compte de Déplacé ${run}` }).click();
  await expect(page.getByRole("dialog")).toContainText("2 notes");
  await page.getByRole("button", { name: "Fermer le compte" }).click();
  await expect(page.getByText(`Le compte de Déplacé ${run} est fermé.`)).toBeVisible();

  // La session déjà ouverte ne voit plus rien, et la connexion est refusée.
  await student.reload();
  await expect(student.getByRole("button", { name: "Se connecter" })).toBeVisible();
  const refused = await signIn(browser, moved, password);
  await expect(refused.getByRole("alert")).toBeVisible();

  await page.getByRole("link", { name: "Notes", exact: true }).click();
  await openCourse(page, `${oldClass} (2026/2028)`, `Droit ${run}`);
  await expect(page.getByLabel(`Déplacé ${run}, Contrôle`)).toHaveValue("11");

  await page.getByRole("link", { name: "Administration", exact: true }).click();
  await page.getByRole("button", { name: "Comptes" }).click();
  await page.getByLabel("Rechercher").fill(moved);
  await page.getByRole("button", { name: /Comptes fermés/ }).click();
  await page.getByRole("button", { name: `Rouvrir le compte de Déplacé ${run}` }).click();
  await expect(page.getByText("est rouvert, avec le même mot de passe")).toBeVisible();
  const back = await signIn(browser, moved, password);
  await expect(back.getByRole("heading", { name: "Choisis ton mot de passe" })).toBeVisible();
});

test("modifie un compte, qui se connecte avec son nouvel identifiant", async ({ browser }) => {
  const page = await openAccounts(browser, moved);
  const edit = async (from: string, name: string, login: string) => {
    await page.getByRole("button", { name: `Modifier le compte de ${from}` }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Nom complet").fill(name);
    await dialog.getByLabel("Identifiant").fill(login);
    await dialog.getByLabel("Adresse mail").fill(`${login.toLowerCase()}@ecole.example`);
    await dialog.getByRole("button", { name: "Enregistrer" }).click();
  };
  await edit(`Déplacé ${run}`, `Corrigé ${run}`, "E101");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Cet identifiant existe déjà");
  await page.getByRole("button", { name: "Annuler" }).click();

  await edit(`Déplacé ${run}`, `Corrigé ${run}`, `${moved}-B`);
  await expect(page.getByText(`Le compte de Corrigé ${run} (${moved}-B) est modifié.`)).toBeVisible();
  const student = await signIn(browser, `${moved}-B`, password);
  await expect(student.getByRole("heading", { name: "Choisis ton mot de passe" })).toBeVisible();
  const refused = await signIn(browser, moved, password);
  await expect(refused.getByRole("alert")).toBeVisible();

  await page.getByRole("button", { name: `Modifier le compte de Corrigé ${run}` }).click();
  await expect(page.getByLabel("Adresse mail")).toHaveValue(`${moved.toLowerCase()}-b@ecole.example`);
  await page.getByRole("button", { name: "Annuler" }).click();
  await edit(`Corrigé ${run}`, `Déplacé ${run}`, moved);
  await expect(page.getByText(`Le compte de Déplacé ${run} (${moved}) est modifié.`)).toBeVisible();
});

test("renomme une classe sans perdre ses notes, puis remet son nom", async ({ browser }) => {
  const page = await signIn(browser, "admin", PASSWORD);
  const renamed = `Renommée ${run}`;
  const rename = async (from: string, to: string) => {
    await page.getByRole("button", { name: from }).click();
    await page.getByRole("button", { name: "Modifier la classe" }).click();
    const [name, session] = to.split(" · ");
    await page.getByLabel("Nom de la classe").fill(name);
    await page.getByRole("dialog").getByLabel("Session").fill(session);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText(`La classe s'appelle maintenant ${name} (${session}).`)).toBeVisible();
  };
  await rename(`${oldClass} 2026/2028`, `${renamed} · 2025/2027`);
  await page.getByRole("link", { name: "Notes", exact: true }).click();
  await openCourse(page, `${renamed} (2025/2027)`, `Droit ${run}`);
  await expect(page.getByLabel(`Déplacé ${run}, Contrôle`)).toHaveValue("11");

  await page.getByRole("link", { name: "Administration", exact: true }).click();
  await rename(`${renamed} 2025/2027`, `${oldClass} · 2026/2028`);
});

test("supprime une classe, une matière et un compte remplis", async ({ browser }) => {
  const page = await signIn(browser, "admin", PASSWORD);
  for (const name of [oldClass, newClass]) {
    await page.getByRole("button", { name: `${name} 2026/2028` }).click();
    await page.getByRole("button", { name: "Supprimer la classe" }).click();
    await expect(page.getByRole("dialog")).toContainText("1 matière, 1 évaluation, 1 note");
    // La première suppression retire la note obtenue avant le changement de classe, la seconde l'autre.
    await page.getByLabel(/Pour effacer définitivement/).fill(name);
    await page.getByRole("button", { name: "Supprimer définitivement" }).click();
    await expect(page.getByText(`La classe ${name} est supprimée.`)).toBeVisible();
    await expect(page.getByRole("button", { name: `${name} 2026/2028` })).toHaveCount(0);
  }
  await page.getByRole("button", { name: `Supprimer la matière Droit ${run}` }).click();
  await page.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByRole("rowheader", { name: `Droit ${run}` })).toHaveCount(0);

  await page.getByRole("button", { name: "Comptes" }).click();
  await page.getByLabel("Rechercher").fill(moved);
  await page.getByRole("button", { name: `Supprimer le compte de Déplacé ${run}` }).click();
  await page.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByText(`Le compte de Déplacé ${run} est supprimé.`)).toBeVisible();
});

test("efface un compte noté après confirmation", async ({ browser }) => {
  const file = join(await mkdtemp(join(tmpdir(), "cetalion-")), "notes.xlsx");
  const [login, className] = [`N${run}`, `Effacé ${run}`];
  await writeXlsxFile([HEADER, [
    className, login, `Noté ${run}`, "Semestre 1", `Éco ${run}`, 2, 12, 20, "2026-10-05", "", "Contrôle", 1, "2026/2028", className, "2026/2028",
  ]], { sheet: "Notes" }).toFile(file);
  const page = await signIn(browser, "admin", PASSWORD);
  await page.getByRole("button", { name: "Import et export" }).click();
  await page.getByLabel(/Fichier Excel/).setInputFiles(file);
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await page.getByRole("button", { name: "J'ai noté" }).click();
  await page.getByRole("button", { name: "Comptes" }).click();
  await page.getByLabel("Rechercher").fill(login);
  await page.getByRole("button", { name: `Supprimer le compte de Noté ${run}` }).click();
  await expect(page.getByRole("dialog")).toContainText("Sera perdu : 1 note.");
  await expect(page.getByRole("button", { name: "Supprimer définitivement" })).toBeDisabled();
  await page.getByLabel(/Pour effacer définitivement/).fill(login);
  await page.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByText(`Le compte de Noté ${run} est supprimé.`)).toBeVisible();
  await expect(page.getByRole("cell", { name: login })).toHaveCount(0);
});
