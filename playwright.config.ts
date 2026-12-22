import { existsSync, readFileSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Ces parcours créent des comptes et des notes : jamais sur la base en ligne du fichier .env.
if (!existsSync(".env.local") || !/^VITE_SUPABASE_URL=http:\/\/(127\.0\.0\.1|localhost):/m.test(readFileSync(".env.local", "utf8"))) {
  throw new Error("Les parcours exigent une base locale : indique son adresse dans .env.local (voir le README).");
}

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  retries: 0,
  reporter: "list",
  use: { baseURL: "http://localhost:5173", locale: "fr-FR", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { executablePath: process.env.CHROMIUM_PATH } } }],
  webServer: { command: "npx vite --port 5173 --strictPort", url: "http://localhost:5173", reuseExistingServer: true },
});
