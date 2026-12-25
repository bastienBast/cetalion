import { fetchAll, supabase, unwrap } from "../lib/supabase";
import type { Instalment } from "./schedule";

export type Opco = { id: string; name: string; email: string };
export type OpcoFile = {
  id: string;
  studentId: string | null;
  studentName: string;
  company: string;
  opcoId: string;
  reference: string;
  startsOn: string;
  endsOn: string;
  annualAmount: number;
  note: string;
  remindersPaused: boolean;
};
export type Payment = {
  id: string;
  fileId: string;
  label: string;
  amount: number;
  dueOn: string;
  invoicedOn: string | null;
  invoiceNumber: string;
  paidOn: string | null;
};
export type Settings = {
  paymentDays: number;
  automatic: boolean;
  repeatDays: number;
  maxReminders: number;
  replyTo: string;
};
export type SentReminder = {
  id: number;
  opcoId: string;
  paymentIds: string[];
  email: string;
  automatic: boolean;
  status: "sending" | "sent" | "skipped" | "failed";
  error: string | null;
  createdAt: string;
};
export type OpcoData = {
  opcos: Opco[];
  files: OpcoFile[];
  payments: Payment[];
  settings: Settings;
  reminders: SentReminder[];
  schoolName: string;
};

export async function loadOpcoData(): Promise<OpcoData> {
  const [opcos, files, payments, settings, reminders, school] = await Promise.all([
    supabase.from("opcos").select("id, name, email").order("name"),
    fetchAll((from, to) => supabase.from("opco_files").select("*").order("student_name").order("id").range(from, to)),
    fetchAll((from, to) => supabase.from("opco_payments").select("*").order("due_on").order("id").range(from, to)),
    supabase.from("opco_settings").select("*").single(),
    supabase.from("opco_reminders").select("*").order("id", { ascending: false }).limit(1000),
    supabase.from("school").select("name").single(),
  ]);
  const setting = unwrap(settings);
  return {
    opcos: unwrap(opcos),
    files: files.map((row) => ({
      id: row.id,
      studentId: row.student_id,
      studentName: row.student_name,
      company: row.company,
      opcoId: row.opco_id,
      reference: row.reference,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
      annualAmount: row.annual_amount,
      note: row.note,
      remindersPaused: row.reminders_paused,
    })),
    payments: payments.map((row) => ({
      id: row.id,
      fileId: row.file_id,
      label: row.label,
      amount: row.amount,
      dueOn: row.due_on,
      invoicedOn: row.invoiced_on,
      invoiceNumber: row.invoice_number,
      paidOn: row.paid_on,
    })),
    settings: {
      paymentDays: setting.payment_days,
      automatic: setting.automatic,
      repeatDays: setting.repeat_days,
      maxReminders: setting.max_reminders,
      replyTo: setting.reply_to,
    },
    reminders: unwrap(reminders).map((row) => ({
      id: row.id,
      opcoId: row.opco_id,
      paymentIds: row.payment_ids,
      email: row.email,
      automatic: row.automatic,
      status: row.status,
      error: row.error,
      createdAt: row.created_at,
    })),
    schoolName: unwrap(school).name,
  };
}

const fileRow = (file: Omit<OpcoFile, "id">) => ({
  student_id: file.studentId,
  student_name: file.studentName,
  company: file.company,
  opco_id: file.opcoId,
  reference: file.reference,
  starts_on: file.startsOn,
  ends_on: file.endsOn,
  annual_amount: file.annualAmount,
  note: file.note,
  reminders_paused: file.remindersPaused,
});

/** Crée le dossier et ses échéances ensemble, ou rien. */
export async function createFile(file: Omit<OpcoFile, "id">, schedule: Instalment[]): Promise<void> {
  unwrap(
    await supabase.rpc("create_opco_file", {
      file: fileRow(file),
      payments: schedule.map(({ label, amount, dueOn }) => ({ label, amount, due_on: dueOn })),
    }),
  );
}

export async function updateFile({ id, ...file }: OpcoFile): Promise<void> {
  unwrap(await supabase.from("opco_files").update(fileRow(file)).eq("id", id).select("id").single());
}

export async function deleteFile(id: string): Promise<void> {
  unwrap(await supabase.from("opco_files").delete().eq("id", id).select("id"));
}

export async function savePayment({ id, ...payment }: Omit<Payment, "id"> & { id?: string }): Promise<void> {
  const row = {
    file_id: payment.fileId,
    label: payment.label,
    amount: payment.amount,
    due_on: payment.dueOn,
    invoiced_on: payment.invoicedOn,
    invoice_number: payment.invoiceNumber,
    paid_on: payment.paidOn,
  };
  const table = supabase.from("opco_payments");
  unwrap(await (id ? table.update(row).eq("id", id) : table.insert(row)).select("id").single());
}

export async function deletePayment(id: string): Promise<void> {
  unwrap(await supabase.from("opco_payments").delete().eq("id", id).select("id"));
}

export async function saveOpcoEmail(id: string, email: string): Promise<void> {
  unwrap(await supabase.from("opcos").update({ email }).eq("id", id).select("id").single());
}

export async function saveSettings(settings: Settings): Promise<void> {
  const row = {
    payment_days: settings.paymentDays,
    automatic: settings.automatic,
    repeat_days: settings.repeatDays,
    max_reminders: settings.maxReminders,
    reply_to: settings.replyTo,
  };
  unwrap(await supabase.from("opco_settings").update(row).eq("only_row", true).select("only_row").single());
}

/** Renvoie la raison de l'échec, ou null si la relance est partie. */
export async function sendReminder(opcoId: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke("opco-reminders", { body: { action: "remind", opcoId } });
  if (error) throw error;
  return data.error ?? null;
}
