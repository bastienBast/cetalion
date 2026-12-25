import { type FormEvent, useState } from "react";
import { today } from "../lib/dates";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import * as api from "./opcoApi";
import { readEuros } from "./payments";

export type Step = "invoice" | "pay";
type Props = {
  payment: Omit<api.Payment, "id"> & { id?: string };
  studentName: string;
  /** Préremplit la date du jour pour l'étape demandée. */
  step?: Step;
  onClose(): void;
  onSaved(message: string): void;
};

export function PaymentDialog({ payment, studentName, step, onClose, onSaved }: Props) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setMessage("");
    try {
      await action();
      onSaved(done);
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    const amount = readEuros(text("amount"));
    const [invoicedOn, paidOn] = [text("invoicedOn") || null, text("paidOn") || null];
    if (!text("label")) return setMessage("Indique le nom de l'échéance.");
    if (amount === null) return setMessage("Le montant n'est pas valide. Exemple : 2 480,50");
    if (paidOn && !invoicedOn) return setMessage("Indique d'abord la date de la facture.");
    if (paidOn && invoicedOn && paidOn < invoicedOn) return setMessage("Le paiement ne peut pas précéder la facture.");
    await run(() => api.savePayment({
      id: payment.id, fileId: payment.fileId, label: text("label"), amount, dueOn: text("dueOn"),
      invoicedOn, invoiceNumber: text("invoiceNumber"), paidOn,
    }), "Échéance enregistrée.");
  }

  return (
    <Dialog title={payment.id ? `Échéance de ${studentName}` : `Nouvelle échéance pour ${studentName}`} onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <label>Échéance<input name="label" required defaultValue={payment.label} /></label>
        <div className="fields">
          <label>Montant (€)<input name="amount" inputMode="decimal" required defaultValue={payment.amount ? String(payment.amount).replace(".", ",") : ""} /></label>
          <label>À facturer le<input name="dueOn" type="date" required defaultValue={payment.dueOn} /></label>
        </div>
        <div className="fields">
          <label>Facturée le<input name="invoicedOn" type="date" defaultValue={payment.invoicedOn ?? (step === "invoice" ? today() : "")} /></label>
          <label>Numéro de facture<input name="invoiceNumber" autoFocus={step === "invoice"} defaultValue={payment.invoiceNumber} /></label>
        </div>
        <label>Payée le<input name="paidOn" type="date" defaultValue={payment.paidOn ?? (step === "pay" ? today() : "")} /></label>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions">
          {payment.id && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() => confirming ? void run(() => api.deletePayment(payment.id!), "Échéance supprimée.") : setConfirming(true)}
            >
              {confirming ? "Confirmer la suppression" : "Supprimer"}
            </button>
          )}
          <button type="button" onClick={onClose}>Annuler</button>
          <button className="primary" disabled={busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
