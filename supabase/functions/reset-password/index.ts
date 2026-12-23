import { CORS, database, loadSettings, reply, server } from "./server.ts";
import { LOGIN_PATTERN, loginToEmail } from "../manage-accounts/login.ts";
import { findProblem, postMail } from "../send-mails/brevo.ts";
import { isFictional } from "../send-mails/mails.ts";
import { type Recipient, writeResetMail } from "./resetMail.ts";

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

async function sendLink(login: string): Promise<void> {
  const [recipient]: Recipient[] = await database("rpc/claim_password_reset", { method: "POST", body: { for_login: login } });
  if (!recipient || isFictional(recipient.email)) return;
  const key = Deno.env.get("BREVO_API_KEY")?.trim();
  const settings = await loadSettings();
  const problem = settings.app_url ? await findProblem(key, settings) : "L'adresse de l'application n'est pas remplie.";
  if (problem) return console.error(`Lien non envoyé : ${problem}`);
  const link = await server("auth/v1/admin/generate_link", {
    method: "POST",
    body: { type: "recovery", email: loginToEmail(recipient.login) },
  });
  const delivery = await postMail(key!, settings, writeResetMail(recipient, settings.app_url, link.hashed_token));
  if (delivery.result !== "sent") console.error(`Lien non envoyé : ${delivery.error}`);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "Méthode non autorisée." });
  const body = await request.json().catch(() => null);
  const login = typeof body?.login === "string" ? body.login.trim() : "";
  // Même réponse, sans attendre l'envoi : ni le texte ni la durée ne disent si le compte existe.
  if (LOGIN_PATTERN.test(login)) {
    EdgeRuntime.waitUntil(sendLink(login).catch((error) => console.error(error)));
  }
  return reply(200, {});
});
