import type { LateInvoice } from "../../supabase/functions/opco-reminders/reminder.ts";
import type { OpcoFile, Payment } from "./opcoApi";

export type State = "late" | "toInvoice" | "waiting" | "upcoming" | "paid";
export type PaymentRow = Payment & { file: OpcoFile; state: State; daysLate: number };

export const STATE_LABELS: Record<State, string> = {
  late: "En retard",
  toInvoice: "À facturer",
  waiting: "Facturée, en attente",
  upcoming: "À venir",
  paid: "Payée",
};

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Même règle que private.opco_payments_to_remind dans la base. */
export function toRow(payment: Payment, file: OpcoFile, paymentDays: number, today: string): PaymentRow {
  const daysLate = payment.invoicedOn && !payment.paidOn ? days(payment.invoicedOn, today) - paymentDays : 0;
  let state: State = payment.dueOn <= today ? "toInvoice" : "upcoming";
  if (payment.paidOn) state = "paid";
  else if (payment.invoicedOn) state = daysLate > 0 ? "late" : "waiting";
  return { ...payment, file, state, daysLate: Math.max(daysLate, 0) };
}

export const total = (payments: { amount: number }[]) =>
  payments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) / 100;

export const euros = (amount: number) => amount.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

/** Lit « 7 500,50 » ou « 7500.5 € », ou renvoie null. */
export function readEuros(text: string): number | null {
  const cleaned = text.replace(/[\s€]/g, "").replace(",", ".");
  const value = Number(cleaned);
  return /^\d+(\.\d{1,2})?$/.test(cleaned) && value > 0 && value < 1_000_000 ? value : null;
}

export const toLateInvoice = ({ file, ...payment }: PaymentRow): LateInvoice => ({
  number: payment.invoiceNumber,
  label: payment.label,
  amount: payment.amount,
  invoicedOn: payment.invoicedOn!,
  student: file.studentName,
  company: file.company,
  reference: file.reference,
});
