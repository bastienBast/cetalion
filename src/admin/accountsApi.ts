import type { Role } from "../auth/session";
import { fetchAll, supabase, unwrap } from "../lib/supabase";

export type Account = { id: string; login: string; fullName: string; roles: Role[]; classId: string | null };
export type NewAccount = { login: string; fullName: string; roles: Role[]; classId?: string };
export type Credentials = { login: string; fullName: string; password: string };
export type AccountFailure = { login: string; message: string };

export async function listAccounts(): Promise<Account[]> {
  const [profiles, enrolments] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from("profiles")
        .select("id, login, full_name, is_admin, is_trainer, is_student")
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

export async function moveStudent(studentId: string, classId: string): Promise<void> {
  unwrap(
    await supabase.from("enrolments").upsert({ student_id: studentId, class_id: classId }).select("student_id"),
  );
}
