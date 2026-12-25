import { expect, test } from "@playwright/test";

const PASSWORD = process.env.E2E_PASSWORD ?? "cetalion-local";
// Une référence propre à chaque lancement, pour pouvoir relancer sur la même base.
const reference = `D${Date.now().toString(36).toUpperCase()}`;

test("l'administrateur crée un dossier, facture, est payé, puis supprime", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Identifiant").fill("admin");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByRole("link", { name: "OPCO" }).click();
  await page.getByRole("button", { name: "Dossiers" }).click();
  await page.getByRole("button", { name: "Nouveau dossier" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Élève").selectOption({ label: "Étudiant Fictif 05" });
  await dialog.getByRole("combobox", { name: /^OPCO/ }).selectOption({ label: "OPCO EP" });
  await dialog.getByLabel("Numéro de dossier").fill(reference);
  await dialog.getByLabel("Début du contrat").fill("2025-09-01");
  await dialog.getByLabel("Fin du contrat").fill("2027-08-31");
  await dialog.getByLabel(/Montant pris en charge/).fill("7 500");
  await expect(dialog.getByText(/^Total : 15/)).toBeVisible();
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Dossier créé.")).toBeVisible();

  await page.getByRole("button", { name: "Échéances" }).click();
  await page.getByLabel("Rechercher").fill(reference);
  const row = page.getByRole("row", { name: /Année 1, avance/ });
  await row.getByRole("button", { name: "Marquer facturée" }).click();
  await dialog.getByLabel("Facturée le").fill("2025-09-02");
  await dialog.getByLabel("Numéro de facture").fill("F-1");
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(row).toContainText("En retard de");
  await row.getByRole("button", { name: "Marquer payée" }).click();
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(row).toHaveCount(0);

  await page.getByRole("button", { name: "Dossiers" }).click();
  await page.getByLabel("Rechercher").fill(reference);
  await page.locator("summary").click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await dialog.getByLabel(/Pour effacer/).fill("Étudiant Fictif 05");
  await dialog.getByRole("button", { name: "Supprimer définitivement" }).click();
  await expect(page.getByText("Dossier supprimé.")).toBeVisible();
});

test("un formateur n'a pas accès aux paiements", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Identifiant").fill("formateur1");
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByRole("link", { name: "Notes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "OPCO" })).toHaveCount(0);
  await page.goto("/opco");
  await expect(page.getByRole("heading", { name: "Paiements des OPCO" })).toHaveCount(0);
});
