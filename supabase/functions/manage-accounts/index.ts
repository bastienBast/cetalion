import { createClient } from "npm:@supabase/supabase-js@2";
import { LOGIN_PATTERN, loginToEmail } from "./login.ts";

type NewAccount = { login: string; fullName: string; roles: string[]; classId?: string };
type AccountResult = { login: string; password?: string; error?: string };

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MAX_ACCOUNTS = 20;
const ROLES = ["admin", "trainer", "student"];

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/** 12 caractères, sans ceux qui se confondent à la lecture (0/O, 1/l/I). */
function temporaryPassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const limit = 256 - (256 % alphabet.length);
  let password = "";
  while (password.length < 12) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < limit) password += alphabet[byte % alphabet.length];
  }
  return password;
}

function isNewAccount(value: unknown): value is NewAccount {
  const account = value as NewAccount;
  return (
    typeof account?.login === "string" &&
    LOGIN_PATTERN.test(account.login) &&
    typeof account.fullName === "string" &&
    account.fullName.trim() !== "" &&
    Array.isArray(account.roles) &&
    account.roles.length > 0 &&
    account.roles.every((role) => ROLES.includes(role)) &&
    (account.classId === undefined || typeof account.classId === "string")
  );
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "Méthode non autorisée." });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: caller } = await admin.auth.getUser(token);
  if (!caller.user) return reply(401, { error: "Connexion requise." });
  const { data: profile } = await admin.from("profiles").select("is_admin, closed_at").eq("id", caller.user.id).maybeSingle();
  if (!profile?.is_admin || profile.closed_at) return reply(403, { error: "Réservé à l'administrateur." });

  const body = await request.json().catch(() => null);

  if (body?.action === "reset_password" && typeof body.userId === "string") {
    const { data: target } = await admin.from("profiles").select("login").eq("id", body.userId).maybeSingle();
    if (!target) return reply(404, { error: "Compte introuvable." });
    // Marqué avant le changement : un mot de passe provisoire n'est jamais considéré comme définitif.
    const marked = await admin.from("profiles").update({ must_change_password: true }).eq("id", body.userId);
    if (marked.error) return reply(500, { error: "Le mot de passe n'a pas pu être réinitialisé." });
    const password = temporaryPassword();
    const { error } = await admin.auth.admin.updateUserById(body.userId, { password });
    if (error) return reply(500, { error: "Le mot de passe n'a pas pu être réinitialisé." });
    return reply(200, { login: target.login, password });
  }

  // La connexion passe par une adresse interne tirée de l'identifiant : les deux changent ensemble.
  if (body?.action === "change_login" && typeof body.userId === "string" && typeof body.login === "string") {
    if (!LOGIN_PATTERN.test(body.login)) return reply(400, { error: "Identifiant invalide." });
    const { data: target } = await admin.from("profiles").select("login").eq("id", body.userId).maybeSingle();
    if (!target) return reply(404, { error: "Compte introuvable." });
    // Sans distinguer les majuscules. Le « _ » est un joker pour ilike, d'où la barre oblique.
    const taken = await admin.from("profiles").select("id").ilike("login", body.login.replaceAll("_", "\\_")).neq("id", body.userId);
    if (taken.error) return reply(500, { error: "L'identifiant n'a pas pu être modifié." });
    if (taken.data.length > 0) {
      return reply(200, { error: "Cet identifiant existe déjà, peut-être parmi les comptes fermés." });
    }
    const moved = await admin.auth.admin.updateUserById(body.userId, { email: loginToEmail(body.login), email_confirm: true });
    if (moved.error) return reply(500, { error: "L'identifiant n'a pas pu être modifié." });
    const renamed = await admin.from("profiles").update({ login: body.login }).eq("id", body.userId);
    if (renamed.error) {
      await admin.auth.admin.updateUserById(body.userId, { email: loginToEmail(target.login), email_confirm: true });
      return reply(500, { error: "L'identifiant n'a pas pu être modifié." });
    }
    return reply(200, { login: body.login });
  }

  if (body?.action === "remove" && typeof body.userId === "string") {
    // Interdire son propre compte garantit aussi qu'il reste toujours un administrateur.
    if (body.userId === caller.user.id) return reply(400, { error: "Tu ne peux pas supprimer ton propre compte." });
    const usage = await admin.rpc("account_usage", { target: body.userId });
    if (usage.error) return reply(500, { error: "Le compte n'a pas pu être supprimé." });
    if (Object.values(usage.data as Record<string, number>).every((count) => count === 0)) {
      const { error } = await admin.auth.admin.deleteUser(body.userId);
      if (error) return reply(500, { error: "Le compte n'a pas pu être supprimé." });
      return reply(200, { outcome: "deleted" });
    }
    // Les droits tombent d'abord : le blocage de la connexion ne ferme pas une session déjà ouverte.
    const closed = await admin.rpc("close_account", { target: body.userId });
    if (closed.error) return reply(500, { error: "Le compte n'a pas pu être fermé." });
    const { error } = await admin.auth.admin.updateUserById(body.userId, { ban_duration: "876000h" });
    if (error) return reply(500, { error: "Le compte est fermé, mais sa connexion n'a pas pu être bloquée. Réessaie." });
    return reply(200, { outcome: "closed" });
  }

  // Efface le compte avec ses notes et ses bulletins. L'écran a fait confirmer cette perte.
  if (body?.action === "erase" && typeof body.userId === "string") {
    if (body.userId === caller.user.id) return reply(400, { error: "Tu ne peux pas supprimer ton propre compte." });
    const erased = await admin.rpc("erase_account_data", { target: body.userId });
    if (erased.error) return reply(500, { error: "Le compte n'a pas pu être supprimé." });
    const { error } = await admin.auth.admin.deleteUser(body.userId);
    if (error) return reply(500, { error: "Les données sont effacées, mais pas encore le compte. Réessaie." });
    return reply(200, { outcome: "deleted" });
  }

  if (body?.action === "reopen" && typeof body.userId === "string") {
    const { error } = await admin.auth.admin.updateUserById(body.userId, { ban_duration: "none" });
    if (error) return reply(500, { error: "Le compte n'a pas pu être rouvert." });
    const opened = await admin.from("profiles").update({ closed_at: null }).eq("id", body.userId);
    if (opened.error) return reply(500, { error: "Le compte n'a pas pu être rouvert." });
    return reply(200, { outcome: "reopened" });
  }

  if (body?.action === "create" && Array.isArray(body.accounts)) {
    if (body.accounts.length === 0 || body.accounts.length > MAX_ACCOUNTS || !body.accounts.every(isNewAccount)) {
      return reply(400, { error: "Liste de comptes invalide." });
    }
    const results: AccountResult[] = [];
    for (const account of body.accounts as NewAccount[]) {
      const password = temporaryPassword();
      const { data, error } = await admin.auth.admin.createUser({
        email: loginToEmail(account.login),
        password,
        email_confirm: true,
      });
      if (error) {
        const known = error.code === "email_exists";
        results.push({
          login: account.login,
          error: known ? "Cet identifiant existe déjà, peut-être parmi les comptes fermés." : "Le compte n'a pas pu être créé.",
        });
        continue;
      }
      const id = data.user.id;
      const inserted = await admin.from("profiles").insert({
        id,
        login: account.login,
        full_name: account.fullName.trim(),
        is_admin: account.roles.includes("admin"),
        is_trainer: account.roles.includes("trainer"),
        is_student: account.roles.includes("student"),
      });
      const enrolled =
        inserted.error || !account.classId
          ? inserted
          : await admin.from("enrolments").insert({ student_id: id, class_id: account.classId });
      if (enrolled.error) {
        await admin.auth.admin.deleteUser(id);
        results.push({ login: account.login, error: "Le compte n'a pas pu être créé." });
        continue;
      }
      results.push({ login: account.login, password });
    }
    return reply(200, { results });
  }

  return reply(400, { error: "Demande inconnue." });
});
