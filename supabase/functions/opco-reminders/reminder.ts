import type { Message } from "../send-mails/mails.ts";

export type LateInvoice = {
  number: string;
  label: string;
  amount: number;
  invoicedOn: string;
  student: string;
  company: string;
  reference: string;
};
export type Reminder = { opco: string; email: string; reply_to: string; school: string; invoices: LateInvoice[] };

const euros = (amount: number) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(amount);
const day = (iso: string) => iso.split("-").reverse().join("/");

function describe({ number, label, amount, invoicedOn, student, company, reference }: LateInvoice): string {
  return [
    `${number ? `Facture ${number}` : "Facture"} du ${day(invoicedOn)} : ${euros(amount)}`,
    reference && `dossier ${reference}`,
    `apprenti : ${student}`,
    company && `entreprise : ${company}`,
    label,
  ].filter(Boolean).join(", ");
}

/** Un seul mail par OPCO, avec toutes ses factures en retard. L'écran s'en sert aussi pour l'aperçu. */
export function writeReminder({ opco, email, reply_to, school, invoices }: Reminder): Message {
  const many = invoices.length > 1;
  const total = invoices.reduce((sum, invoice) => sum + Math.round(invoice.amount * 100), 0) / 100;
  return {
    to: { email, name: opco },
    replyTo: { email: reply_to },
    subject: many ? `Relance : ${invoices.length} factures en attente de paiement` : "Relance : facture en attente de paiement",
    lines: [
      "Bonjour,",
      many
        ? "Sauf erreur de notre part, les factures suivantes ne nous ont pas encore été réglées :"
        : "Sauf erreur de notre part, la facture suivante ne nous a pas encore été réglée :",
      ...invoices.map((invoice) => `- ${describe(invoice)}`),
      ...(many ? [`Total : ${euros(total)}`] : []),
      "Pouvez-vous nous indiquer la date de paiement prévue, ou la pièce qui manquerait au dossier ?",
      "Si le paiement est déjà parti, merci de ne pas tenir compte de ce message.",
      "Cordialement,",
      ...(school ? [school] : []),
    ],
  };
}
