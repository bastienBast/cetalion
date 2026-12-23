import { expect, type Page } from "@playwright/test";

/** Dans « Notes », choisit la classe puis la matière. */
export async function openCourse(page: Page, className: string, subject: string) {
  // « Administration > Comptes » a aussi une liste « Classe » : il faut avoir quitté cette page.
  await expect(page.getByRole("heading", { name: "Notes", level: 1, exact: true })).toBeVisible();
  const list = page.getByRole("combobox", { name: "Classe", exact: true });
  await list.selectOption({ label: className });
  // Le robot va plus vite que l'écran : sans attendre, il choisirait la matière du même nom dans la classe précédente.
  await expect(list.locator("option:checked")).toHaveText(className);
  await page.getByRole("combobox", { name: "Matière", exact: true }).selectOption({ label: subject });
}
