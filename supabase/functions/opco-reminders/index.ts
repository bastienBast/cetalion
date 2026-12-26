import { CORS, database, loadSettings, reply } from "../reset-password/server.ts";
import { findProblem, postMail } from "../send-mails/brevo.ts";
import { isFictional } from "../send-mails/mails.ts";
import { type Reminder, writeReminder } from "./reminder.ts";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function isAdmin(request: Request): Promise<boolean> {
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, {
    headers: { apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, Authorization: `Bearer ${token}` },
  });
  const user = await response.json().catch(() => null);
  if (!response.ok || !user?.id) return false;
  const [profile] = await database(`profiles?select=is_admin&closed_at=is.null&id=eq.${encodeURIComponent(user.id)}`);
  return profile?.is_admin === true;
}

/** Envoie les relances réservées par la base. Renvoie leur nombre et la première erreur. */
async function send(forOpco: string | null): Promise<{ sent: number; error: string | null }> {
  // Vérifié avant de réserver : une panne de Brevo ne consomme aucune relance.
  const key = Deno.env.get("BREVO_API_KEY")?.trim();
  // Sans adresse d'application, le mail n'a pas de bouton : un OPCO n'a pas de compte.
  const settings = { ...(await loadSettings()), app_url: "" };
  const problem = await findProblem(key, settings);
  if (problem) return { sent: 0, error: problem };

  const reminders: (Reminder & { id: number })[] = await database("rpc/claim_opco_reminders", {
    method: "POST",
    body: { for_opco: forOpco },
  });
  let sent = 0;
  let firstError: string | null = null;
  for (const reminder of reminders) {
    const fictional = isFictional(reminder.email);
    const delivery = fictional ? null : await postMail(key!, settings, writeReminder(reminder));
    const error = delivery === null
      ? "Cette adresse est fictive, rien n'est envoyé."
      : delivery.result === "sent" ? null : delivery.error;
    const status = fictional ? "skipped" : error ? "failed" : "sent";
    await database(`opco_reminders?id=eq.${reminder.id}`, { method: "PATCH", body: { status, error } });
    if (error) firstError ??= error;
    else sent += 1;
  }
  return { sent, error: firstError };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "Méthode non autorisée." });
  const body = await request.json().catch(() => null);
  try {
    // Appelée par la base, sans contrôle : elle n'envoie que les relances automatiques permises par les réglages.
    if (body?.action === "automatic") {
      const { error } = await send(null);
      if (error) console.error(`Relances automatiques : ${error}`);
      return reply(200, {});
    }
    if (body?.action !== "remind" || typeof body.opcoId !== "string" || !UUID.test(body.opcoId)) {
      return reply(400, { error: "Demande inconnue." });
    }
    if (!(await isAdmin(request))) return reply(403, { error: "Réservé à l'administrateur." });
    const { sent, error } = await send(body.opcoId);
    return reply(200, { error: error ?? (sent ? null : "Rien à relancer : cet OPCO a déjà été relancé aujourd'hui, ou tout est réglé.") });
  } catch (error) {
    console.error(error);
    return reply(500, { error: "L'envoi a échoué." });
  }
});
