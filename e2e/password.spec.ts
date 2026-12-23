import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { type Browser, expect, type Page, test } from "@playwright/test";

// Un compte neuf à chaque passage : les mots de passe des comptes fictifs ne changent pas.
const login = `P${Date.now().toString(36).toUpperCase()}`;
const email = `${login.toLowerCase()}@comptes.cetalion.invalid`;
const FIRST = "premier-secret";
const status = JSON.parse(execFileSync("npx", ["supabase", "status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const admin = createClient(status.API_URL, status.SERVICE_ROLE_KEY, { auth: { persistSession: false } });

async function signIn(browser: Browser, password: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/");
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
  return page;
}
async function choose(page: Page, password: string) {
  await page.getByLabel("Nouveau mot de passe").fill(password);
  await page.getByLabel("Répète le mot de passe").fill(password);
  await page.getByRole("button", { name: "Enregistrer" }).click();
}
/** Le lien que le mail contiendrait. */
async function resetLink(): Promise<string> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error) throw error;
  return `/nouveau-mot-de-passe#jeton=${data.properties.hashed_token}`;
}
const signedIn = (page: Page) => expect(page.getByRole("link", { name: "Mes notes" })).toBeVisible();

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const { data, error } = await admin.auth.admin.createUser({ email, password: FIRST, email_confirm: true });
  if (error) throw error;
  const profile = { id: data.user.id, login, full_name: "Alix Oubli", is_student: true, must_change_password: false };
  const inserted = await admin.from("profiles").insert(profile);
  if (inserted.error) throw inserted.error;
});

test("change son mot de passe et déconnecte les autres appareils", async ({ browser }) => {
  const other = await signIn(browser, FIRST);
  await signedIn(other);
  const page = await signIn(browser, FIRST);
  await page.getByRole("link", { name: /Mon compte/ }).click();
  await page.getByLabel("Mot de passe actuel").fill("pas-le-bon");
  await choose(page, "deuxieme-secret");
  await expect(page.getByRole("alert")).toHaveText("Le mot de passe actuel est incorrect.");
  await page.getByLabel("Mot de passe actuel").fill(FIRST);
  await choose(page, "deuxieme-secret");
  await expect(page.getByRole("status")).toHaveText("Ton mot de passe est changé.");
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await page.getByLabel("Identifiant").fill(login);
  await page.getByLabel("Mot de passe").fill("deuxieme-secret");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/mes-notes$/);

  const session = await other.evaluate(() => JSON.parse(Object.entries(localStorage).find(([key]) => key.endsWith("-auth-token"))![1]));
  const refreshed = await createClient(status.API_URL, status.ANON_KEY).auth.refreshSession(session);
  expect(refreshed.error).not.toBeNull();
  await expect((await signIn(browser, FIRST)).getByRole("alert")).toHaveText("Identifiant ou mot de passe incorrect.");
});

test("choisit un nouveau mot de passe avec le lien, qui ne sert qu'une fois", async ({ page, browser }) => {
  const [replaced, link] = [await resetLink(), await resetLink()];
  await page.goto(replaced);
  await choose(page, "troisieme-secret");
  await expect(page.getByRole("heading", { name: "Ce lien ne fonctionne plus" })).toBeVisible();

  await page.goto("about:blank");
  await page.goto(link);
  await choose(page, "deuxieme-secret");
  await expect(page.getByRole("alert")).toContainText("différent de l'ancien");
  await choose(page, "troisieme-secret");
  await signedIn(page);
  await signedIn(await signIn(browser, "troisieme-secret"));

  const again = await (await browser.newContext()).newPage();
  await again.goto(link);
  await choose(again, "quatrieme-secret");
  await expect(again.getByRole("heading", { name: "Ce lien ne fonctionne plus" })).toBeVisible();
});

test("la demande de lien répond pareil pour un compte connu ou inconnu", async ({ page }) => {
  for (const name of [login, "inconnu"]) {
    await page.goto("/mot-de-passe-oublie");
    await page.getByLabel("Identifiant").fill(name);
    await page.getByRole("button", { name: "Recevoir un lien" }).click();
    await expect(page.getByRole("status")).toContainText("Si ce compte existe");
  }
});
