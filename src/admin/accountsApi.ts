import type { Role } from "../auth/session";
import { fetchAll, supabase, unwrap } from "../lib/supabase";

export type Account = { id: string; login: string; fullName: string; roles: Role[]; classId: string | null; closed: boolean };
/** Ce qui est rattaché à un compte. */
export type AccountUsage = {
  grades: number;
  reports: number;
  appreciations: number;
  courses: number;
  lessons: number;
  entries: number;
  attendance: number;
};
export type NewAccount = { login: string; fullName: string; roles: Role[]; classId?: string };
export type Credentials = { login: string; fullName: string; password: string };
export type AccountFailure = { login: string; message: string };

export async function listAccounts(): Promise<Account[]> {
  const [profiles, enrolments] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("profiles")
        .select("id, login, full_name, is_admin, is_trainer, is_student, closed_at")
        .order("full_name")
        .order("id")
        .range(from, to),
    ),
    fetchAll((from, to) =>
      supabase.from("enrolments").select("student_id, class_id").order("student_id").range(from, to),
    ),
  ]);
  const classOf = new Map(enrolments.map((row) => [row.student_id, row.class_id as string]));
  return profiles.map((row) => ({
    id: row.id,
    login: row.login,
    fullName: row.full_name,
    roles: [
      ...(row.is_admin ? (["admin"] as const) : []),
      ...(row.is_trainer ? (["trainer"] as const) : []),
      ...(row.is_student ? (["student"] as const) : []),
    ],
    classId: classOf.get(row.id) ?? null,
    closed: row.closed_at !== null,
  }));
}

const BATCH = 20;

/** Crée les comptes par lots. Les mots de passe ne sont renvoyés qu'ici, une seule fois. */
export async function createAccounts(
  accounts: NewAccount[],
  onProgress: (done: number) => void = () => {},
): Promise<{ created: Credentials[]; failed: AccountFailure[] }> {
  const created: Credentials[] = [];
  const failed: AccountFailure[] = [];
  for (let start = 0; start < accounts.length; start += BATCH) {
    const batch = accounts.slice(start, start + BATCH);
    const { data, error } = await supabase.functions.invoke("manage-accounts", {
      body: { action: "create", accounts: batch },
    });
    if (error) {
      // Les comptes déjà créés gardent leur mot de passe à l'écran : on ne lève pas l'erreur.
      failed.push(...batch.map(({ login }) => ({ login, message: "Le serveur n'a pas répondu. Réessaie." })));
      continue;
    }
    for (const [index, result] of (data.results as { login: string; password?: string; error?: string }[]).entries()) {
      if (result.password) {
        created.push({ login: result.login, fullName: batch[index].fullName, password: result.password });
      } else {
        failed.push({ login: result.login, message: result.error ?? "Le compte n'a pas pu être créé." });
      }
    }
    onProgress(Math.min(start + BATCH, accounts.length));
  }
  return { created, failed };
}

export async function resetPassword(account: Account): Promise<Credentials> {
  const { data, error } = await supabase.functions.invoke("manage-accounts", {
    body: { action: "reset_password", userId: account.id },
  });
  if (error) throw error;
  return { login: account.login, fullName: account.fullName, password: data.password };
}

/** Renvoie la raison du refus, ou null si l'identifiant est changé. Le mot de passe reste le même. */
export async function changeLogin(accountId: string, login: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke("manage-accounts", {
    body: { action: "change_login", userId: accountId, login },
  });
  if (error) throw error;
  return data.error ?? null;
}

export async function updateProfile(accountId: string, { fullName, roles }: { fullName: string; roles: Role[] }): Promise<void> {
  const row = {
    full_name: fullName,
    is_admin: roles.includes("admin"),
    is_trainer: roles.includes("trainer"),
    is_student: roles.includes("student"),
  };
  unwrap(await supabase.from("profiles").update(row).eq("id", accountId).select("id").single());
}

export async function loadUsage(accountId: string): Promise<AccountUsage> {
  return unwrap(await supabase.rpc("account_usage", { target: accountId }));
}

/** Efface un compte vide, ferme les autres. Le serveur refait le décompte au moment d'agir. */
export async function removeAccount(accountId: string): Promise<"deleted" | "closed"> {
  const { data, error } = await supabase.functions.invoke("manage-accounts", {
    body: { action: "remove", userId: accountId },
  });
  if (error) throw error;
  return data.outcome;
}

/** Efface le compte avec ses notes et ses bulletins. */
export async function eraseAccount(accountId: string): Promise<void> {
  const { error } = await supabase.functions.invoke("manage-accounts", {
    body: { action: "erase", userId: accountId },
  });
  if (error) throw error;
}

export async function reopenAccount(accountId: string): Promise<void> {
  const { error } = await supabase.functions.invoke("manage-accounts", {
    body: { action: "reopen", userId: accountId },
  });
  if (error) throw error;
}

export async function moveStudent(studentId: string, classId: string): Promise<void> {
  unwrap(
    await supabase.from("enrolments").upsert({ student_id: studentId, class_id: classId }).select("student_id"),
  );
}
