import { loginToEmail, supabase, unwrap } from "../lib/supabase";
import type { Profile, Role } from "./session";

export async function loadProfile(): Promise<Profile | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  const row = unwrap(
    await supabase
      .from("profiles")
      .select("id, login, full_name, is_admin, is_trainer, is_student, must_change_password")
      .eq("id", data.session.user.id)
      .maybeSingle(),
  );
  if (!row) return null;
  const roles: Role[] = [];
  if (row.is_admin) roles.push("admin");
  if (row.is_trainer) roles.push("trainer");
  if (row.is_student) roles.push("student");
  return {
    id: row.id,
    login: row.login,
    fullName: row.full_name,
    roles,
    mustChangePassword: row.must_change_password,
  };
}

export type SignInResult = "ok" | "wrong" | "unavailable";

export async function signIn(login: string, password: string): Promise<SignInResult> {
  const { error } = await supabase.auth.signInWithPassword({ email: loginToEmail(login), password });
  if (!error) return "ok";
  return error.status === 400 ? "wrong" : "unavailable";
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut({ scope: "local" });
}

export async function changePassword(password: string): Promise<"ok" | "same" | "weak" | "failed"> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return "same";
    return error.code === "weak_password" ? "weak" : "failed";
  }
  const marked = await supabase.rpc("mark_password_changed");
  return marked.error ? "failed" : "ok";
}

/** Vérifie le mot de passe actuel, puis le remplace. Supabase ferme les autres sessions du compte. */
export async function replacePassword(login: string, current: string, password: string) {
  const checked = await signIn(login, current);
  if (checked !== "ok") return checked;
  return changePassword(password);
}

/** Demande un lien par mail. La réponse est la même que le compte existe ou non. */
export async function requestResetLink(login: string): Promise<boolean> {
  const { error } = await supabase.functions.invoke("reset-password", { body: { login } });
  return !error;
}

/** Ouvre la session du compte avec le jeton reçu par mail, valable une seule fois. */
export async function openResetLink(token: string): Promise<"ok" | "expired" | "failed"> {
  const { error } = await supabase.auth.verifyOtp({ token_hash: token, type: "recovery" });
  if (!error) return "ok";
  return error.status === 403 ? "expired" : "failed";
}

/** Prévient quand la session s'ouvre, se ferme ou expire. */
export function onSessionChange(listener: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    // Supabase demande de ne pas l'appeler pendant cet événement.
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(listener, 0);
  });
  return () => data.subscription.unsubscribe();
}
