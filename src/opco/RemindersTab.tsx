import { type FormEvent, useState } from "react";
import { writeReminder } from "../../supabase/functions/opco-reminders/reminder.ts";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import * as api from "./opcoApi";
import type { TabProps } from "./OpcoPage";
import { euros, type PaymentRow, toLateInvoice, total } from "./payments";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
type Message = { ok: boolean; text: string } | null;

function Notice({ message }: { message: Message }) {
  return message && <p className={message.ok ? "success" : "error"} role={message.ok ? "status" : "alert"}>{message.text}</p>;
}

function SettingsForm({ settings, onSaved }: { settings: api.Settings; onSaved(): Promise<void> }) {
  const [message, setMessage] = useState<Message>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const value: api.Settings = {
      replyTo: String(form.get("replyTo")).trim(),
      paymentDays: Number(form.get("paymentDays")),
      automatic: form.get("automatic") === "on",
      repeatDays: Number(form.get("repeatDays")),
      maxReminders: Number(form.get("maxReminders")),
    };
    if (value.automatic && !value.replyTo) return setMessage({ ok: false, text: "Indique l'adresse où recevoir les réponses." });
    try {
      await api.saveSettings(value);
      await onSaved();
      setMessage({ ok: true, text: `Réglages enregistrés. Les relances automatiques sont ${value.automatic ? "activées" : "désactivées"}.` });
    } catch (reason) {
      setMessage({ ok: false, text: errorMessage(reason) });
    }
  }

  return (
    <form className="card school" aria-label="Réglages des relances" onSubmit={(event) => void save(event)}>
      <label>Adresse où recevoir les réponses des OPCO<input name="replyTo" type="email" defaultValue={settings.replyTo} /></label>
      <label>Une facture est en retard après (jours)<input name="paymentDays" type="number" min={0} max={180} required defaultValue={settings.paymentDays} /></label>
      <label className="check"><input type="checkbox" name="automatic" defaultChecked={settings.automatic} /> Relancer automatiquement, du lundi au vendredi matin</label>
      <div className="fields">
        <label>Jours entre deux relances<input name="repeatDays" type="number" min={1} max={90} required defaultValue={settings.repeatDays} /></label>
        <label>Relances au plus par facture<input name="maxReminders" type="number" min={1} max={10} required defaultValue={settings.maxReminders} /></label>
      </div>
      <Notice message={message} />
      <button className="primary">Enregistrer</button>
    </form>
  );
}

function SendDialog({ opco, rows, data, onClose, onSent }: {
  opco: api.Opco;
  rows: PaymentRow[];
  data: api.OpcoData;
  onClose(): void;
  onSent(message: string): void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mail = writeReminder({
    opco: opco.name, email: opco.email, reply_to: data.settings.replyTo, school: data.schoolName, invoices: rows.map(toLateInvoice),
  });

  async function send() {
    setBusy(true);
    setError("");
    try {
      const failure = await api.sendReminder(opco.id);
      if (!failure) return onSent(`Relance envoyée à ${opco.name} (${opco.email}).`);
      setError(failure);
    } catch (reason) {
      setError(errorMessage(reason));
    }
    setBusy(false);
  }

  return (
    <Dialog title={`Relancer ${opco.name}`} onClose={onClose}>
      <p className="hint">À : {opco.email}. Réponses : {data.settings.replyTo}.</p>
      <div className="opco-mail">
        <p><strong>{mail.subject}</strong></p>
        {mail.lines.map((line, index) => <p key={index}>{line}</p>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button onClick={onClose}>Annuler</button>
        <button className="primary" disabled={busy} onClick={() => void send()}>Envoyer la relance</button>
      </div>
    </Dialog>
  );
}

function OpcoEmail({ opco, onSaved }: { opco: api.Opco; onSaved(): Promise<void> }) {
  const [text, setText] = useState(opco.email);
  const [message, setMessage] = useState("");

  async function save() {
    const email = text.trim();
    if (email === opco.email) return setMessage("");
    if (email && !EMAIL.test(email)) return setMessage("Adresse invalide, non enregistrée.");
    try {
      await api.saveOpcoEmail(opco.id, email);
      setMessage("Enregistré");
      await onSaved();
    } catch (reason) {
      setMessage(errorMessage(reason));
    }
  }

  return (
    <>
      <input type="email" autoComplete="off" aria-label={`Adresse de ${opco.name}`} value={text}
        onChange={(event) => setText(event.target.value)} onBlur={() => void save()} />
      <small role="status"> {message}</small>
    </>
  );
}

const STATUS: Record<api.SentReminder["status"], string> = {
  sent: "Envoyée",
  sending: "Envoi interrompu, non confirmé",
  skipped: "Adresse fictive, rien n'est envoyé",
  failed: "Échec",
};

export function RemindersTab({ data, rows, onChange }: TabProps) {
  const [open, setOpen] = useState<api.Opco | null>(null);
  const lateRows = (opco: api.Opco) =>
    rows.filter((row) => row.state === "late" && row.file.opcoId === opco.id && !row.file.remindersPaused);
  const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
  const remindedToday = (row: PaymentRow) => data.reminders.some((reminder) =>
    reminder.paymentIds.includes(row.id) && ["sent", "sending"].includes(reminder.status)
    && day(reminder.createdAt) === day(new Date().toISOString()));
  const late = data.opcos.map((opco) => ({ opco, rows: lateRows(opco) })).filter((item) => item.rows.length > 0);

  return (
    <>
      <h2>Factures en retard</h2>
      {late.length === 0 ? <p className="empty">Aucune facture à relancer.</p> : (
        <div className="table-scroll opco-late">
          <table>
            <thead>
              <tr><th scope="col">OPCO</th><th scope="col">Factures</th><th scope="col" className="amount">Montant</th><th scope="col">Dernière relance</th><th scope="col">Action</th></tr>
            </thead>
            <tbody>
              {late.map(({ opco, rows: found }) => {
                const last = data.reminders.find((reminder) => reminder.opcoId === opco.id && reminder.status === "sent");
                const missing = !data.settings.replyTo ? "Indique où recevoir les réponses" : !opco.email && "Indique l'adresse de l'OPCO";
                const waiting = found.filter((row) => !remindedToday(row));
                return (
                  <tr key={opco.id}>
                    <th scope="row">{opco.name}</th>
                    <td>{found.length}</td>
                    <td className="amount">{euros(total(found))}</td>
                    <td>{last ? day(last.createdAt) : "Jamais"}</td>
                    <td>
                      {missing ? <small>{missing}, plus bas.</small> : waiting.length === 0 ? <small>Relancé aujourd'hui</small> : (
                        <button onClick={() => setOpen(opco)}>Préparer la relance</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <h2>Réglages</h2>
      <SettingsForm settings={data.settings} onSaved={() => onChange()} />
      <h2>Adresses des OPCO</h2>
      <p className="hint">Demande à chaque OPCO l'adresse de son service de facturation. Elle s'enregistre dès que tu quittes la case.</p>
      <div className="table-scroll">
        <table>
          <thead><tr><th scope="col">OPCO</th><th scope="col">Adresse mail</th></tr></thead>
          <tbody>
            {data.opcos.map((opco) => (
              <tr key={opco.id}><th scope="row">{opco.name}</th><td><OpcoEmail opco={opco} onSaved={() => onChange()} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.reminders.length > 0 && (
        <>
          <h2 className="opco-history">Relances envoyées</h2>
          <div className="table-scroll short">
            <table>
              <thead><tr><th scope="col">Date</th><th scope="col">OPCO</th><th scope="col">Factures</th><th scope="col">Résultat</th></tr></thead>
              <tbody>
                {data.reminders.map((reminder) => (
                  <tr key={reminder.id}>
                    <td>{day(reminder.createdAt)}</td>
                    <td>{data.opcos.find((opco) => opco.id === reminder.opcoId)?.name}<br /><small>{reminder.email}</small></td>
                    <td>{reminder.paymentIds.length}</td>
                    <td>{STATUS[reminder.status]}{reminder.status === "failed" && ` : ${reminder.error}`}<br /><small>{reminder.automatic ? "Automatique" : "Manuelle"}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {open && (
        <SendDialog
          opco={open}
          rows={lateRows(open).filter((row) => !remindedToday(row))}
          data={data}
          onClose={() => setOpen(null)}
          onSent={(message) => { setOpen(null); void onChange(message); }}
        />
      )}
    </>
  );
}
