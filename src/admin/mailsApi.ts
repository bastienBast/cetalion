import { fetchAll, supabase, unwrap } from "../lib/supabase";

export type MailSettings = { enabled: boolean; senderName: string; senderEmail: string; appUrl: string };
export type MailNotice = {
  studentId: string;
  status: "pending" | "sent" | "skipped" | "expired";
  sentAt: string | null;
  error: string | null;
};
export type Mailing = { settings: MailSettings; emails: Map<string, string>; notices: MailNotice[] };

export async function loadMailing(): Promise<Mailing> {
  const [settings, emails, notices] = await Promise.all([
    supabase.from("mail_settings").select("enabled, sender_name, sender_email, app_url").single(),
    fetchAll((from, to) => supabase.from("student_emails").select("student_id, email").order("student_id").range(from, to)),
    // Les plus récentes d'abord : elles suffisent pour montrer le dernier mail de chacun.
    supabase.from("mail_notices").select("student_id, status, sent_at, error").order("id", { ascending: false }).limit(1000),
  ]);
  const row = unwrap(settings);
  return {
    settings: { enabled: row.enabled, senderName: row.sender_name, senderEmail: row.sender_email, appUrl: row.app_url },
    emails: new Map(emails.map((item) => [item.student_id, item.email])),
    notices: unwrap(notices).map((item) => ({
      studentId: item.student_id,
      status: item.status,
      sentAt: item.sent_at,
      error: item.error,
    })),
  };
}

export async function saveMailSettings({ enabled, senderName, senderEmail, appUrl }: MailSettings): Promise<void> {
  const row = { enabled, sender_name: senderName, sender_email: senderEmail, app_url: appUrl };
  unwrap(await supabase.from("mail_settings").update(row).eq("only_row", true).select("enabled").single());
}

/** L'adresse d'un compte, vide s'il n'en a pas. */
export async function loadEmail(accountId: string): Promise<string> {
  const { data, error } = await supabase.from("student_emails").select("email").eq("student_id", accountId).maybeSingle();
  if (error) throw error;
  return data?.email ?? "";
}

/** Une adresse vide retire le compte des envois. */
export async function saveEmail(accountId: string, email: string): Promise<void> {
  const table = supabase.from("student_emails");
  unwrap(
    email
      ? await table.upsert({ student_id: accountId, email }).select("student_id")
      : await table.delete().eq("student_id", accountId).select("student_id"),
  );
}

/** Renvoie ce qui empêche les envois (clé absente, expéditeur non validé…), ou null si tout est prêt. */
export async function loadProblem(): Promise<{ problem: string | null }> {
  const { data, error } = await supabase.functions.invoke("send-mails", { body: { action: "status" } });
  if (error) throw error;
  return { problem: data.problem ?? null };
}

/** Renvoie la raison de l'échec, ou null si le mail est parti. */
export async function sendTestMail(email: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke("send-mails", { body: { action: "test", email } });
  if (error) throw error;
  return data.error ?? null;
}
