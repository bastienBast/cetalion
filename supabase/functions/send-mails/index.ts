import { findProblem, postMail } from "./brevo.ts";
import { deliver, type Delivery, isFictional, type Message, type Settings, type StudentMail } from "./mails.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MAILS_PER_RUN = 50;
const BASE = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/** Appelle la base avec les droits du serveur. */
async function database(path: string, init: { method?: string; body?: unknown } = {}) {
  const response = await fetch(`${BASE}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Base de données : ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function isAdmin(request: Request): Promise<boolean> {
  const authorization = request.headers.get("Authorization");
  if (!authorization) return false;
  const response = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: authorization } });
  const user = await response.json().catch(() => null);
  if (!response.ok || !user?.id) return false;
  const [profile] = await database(`profiles?select=is_admin&closed_at=is.null&id=eq.${encodeURIComponent(user.id)}`);
  return profile?.is_admin === true;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "Méthode non autorisée." });
  const body = await request.json().catch(() => null);
  const key = Deno.env.get("BREVO_API_KEY")?.trim();
  const loadSettings = async (): Promise<Settings> =>
    (await database("mail_settings?select=enabled,sender_name,sender_email,app_url"))[0];

  try {
    // Appelée chaque minute par la base. Sans contrôle : elle ne fait qu'envoyer ce qui est déjà prêt.
    if (body?.action === "send") {
      if (!key) return reply(200, { sent: false });
      const mails: StudentMail[] = await database("rpc/claim_student_mails", {
        method: "POST",
        body: { max_mails: MAILS_PER_RUN },
      });
      if (mails.length === 0) return reply(200, { sent: false });
      const settings = await loadSettings();
      const problem = await findProblem(key, settings);
      const send = async (message: Message): Promise<Delivery> =>
        problem ? { result: "stop", error: problem } : await postMail(key, settings, message);
      await deliver(mails, send, async ({ ids, status, error }) => {
        const change = {
          status,
          error,
          ...(status === "sent" && { sent_at: new Date().toISOString() }),
        };
        await database(`mail_notices?id=in.(${ids.join(",")})`, { method: "PATCH", body: change });
      });
      return reply(200, { sent: true });
    }

    if (body?.action !== "status" && body?.action !== "test") return reply(400, { error: "Demande inconnue." });
    if (!(await isAdmin(request))) return reply(403, { error: "Réservé à l'administrateur." });
    if (body.action === "status") return reply(200, { ready: Boolean(key), problem: await findProblem(key, await loadSettings()) });

    if (typeof body.email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) {
      return reply(200, { error: "Cette adresse n'est pas valide." });
    }
    if (isFictional(body.email)) return reply(200, { error: "Cette adresse est fictive, rien ne peut y être envoyé." });
    const settings = await loadSettings();
    const problem = await findProblem(key, settings);
    if (problem) return reply(200, { error: problem });
    const delivery = await postMail(key!, settings, {
      to: { email: body.email },
      subject: "Mail d'essai",
      lines: ["Bonjour,", "Les mails de l'application fonctionnent."],
    });
    return reply(200, delivery.result === "sent" ? {} : { error: delivery.error });
  } catch (error) {
    console.error(error);
    return reply(500, { error: "L'envoi a échoué." });
  }
});
