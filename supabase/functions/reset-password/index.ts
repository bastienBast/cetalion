import { brevoKey, CORS, database, loadSettings, post, reply, server } from "../_shared/server.ts";
import { LOGIN_PATTERN, loginToEmail } from "../manage-accounts/login.ts";
import { isFictional } from "../send-mails/mails.ts";
import { type Recipient, writeResetMail } from "./resetMail.ts";

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

async function sendLink(login: string): Promise<void> {
  const key = brevoKey();
  const settings = await loadSettings();
  if (!key || !settings.sender_email || !settings.app_url) {
    return console.error("Lien non envoyé : il manque la clé Brevo, l'expéditeur ou l'adresse de l'application.");
  }
  const [recipient]: Recipient[] = await database("rpc/claim_password_reset", { method: "POST", body: { for_login: login } });
  if (!recipient || isFictional(recipient.email)) return;
  const link = await server("auth/v1/admin/generate_link", {
    method: "POST",
    body: { type: "recovery", email: loginToEmail(recipient.login) },
  });
  const delivery = await post(key, settings, writeResetMail(recipient, settings.app_url, link.hashed_token));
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
