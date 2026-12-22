import { createClient } from "@supabase/supabase-js";

export { LOGIN_PATTERN, loginToEmail } from "../../supabase/functions/manage-accounts/login";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error("Configuration absente : copie .env.example vers .env.local et complète-le.");

export const supabase = createClient(url, key);

/** Renvoie les données, ou lève l'erreur de Supabase. */
export function unwrap<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error) throw result.error;
  return result.data as NonNullable<T>;
}

/** Supabase limite chaque réponse à 1 000 lignes : on lit donc page par page. */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const size = 1000;
  const rows: T[] = [];
  for (;;) {
    const batch = unwrap(await page(rows.length, rows.length + size - 1));
    rows.push(...batch);
    if (batch.length < size) return rows;
  }
}

const CODES: Record<string, string> = {
  "23505": "Cet élément existe déjà.",
  "23503": "Cet élément est utilisé ailleurs, il ne peut pas être supprimé.",
  "42501": "Tu n'as pas le droit de faire cette action.",
};

/** Message en français pour l'écran. Les messages écrits dans la base sont déjà en français. */
export function errorMessage(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code && CODES[code]) return CODES[code];
  if ((code === "23514" || code === "P0001") && message && !message.includes("constraint")) return message;
  if (code === "23514") return "Une valeur n'est pas valide.";
  return "La connexion a échoué. Vérifie ta connexion internet, puis réessaie.";
}
