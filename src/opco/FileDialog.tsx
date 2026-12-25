import { type FormEvent, useState } from "react";
import { listAccounts } from "../admin/accountsApi";
import { formatDate } from "../lib/dates";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import * as api from "./opcoApi";
import { euros, readEuros, total } from "./payments";
import { buildSchedule } from "./schedule";

type Props = { file?: api.OpcoFile; opcos: api.Opco[]; onClose(): void; onSaved(message: string): void };

export function FileDialog({ file, opcos, onClose, onSaved }: Props) {
  const { data: accounts, error } = useLoad(listAccounts);
  const [startsOn, setStartsOn] = useState(file?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(file?.endsOn ?? "");
  const [amountText, setAmountText] = useState(file ? String(file.annualAmount).replace(".", ",") : "");
  const [automatic, setAutomatic] = useState(true);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const amount = readEuros(amountText);
  // Une année en cours de frappe (0002, 0020…) ne donne pas encore d'échéancier.
  const datesReady = startsOn >= "2000" && endsOn > startsOn;
  const schedule = !file && automatic && amount && datesReady ? buildSchedule(startsOn, endsOn, amount) : [];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    const student = file ?? accounts?.find((account) => account.id === text("student"));
    if (!student) return setMessage("Choisis un élève.");
    if (amount === null) return setMessage("Le montant n'est pas valide. Exemple : 7 500");
    if (endsOn <= startsOn) return setMessage("La fin du contrat doit suivre son début.");
    const value = {
      studentId: "studentId" in student ? student.studentId : student.id,
      studentName: "studentName" in student ? student.studentName : student.fullName,
      company: text("company"),
      opcoId: text("opco"),
      reference: text("reference"),
      startsOn,
      endsOn,
      annualAmount: amount,
      note: text("note"),
      remindersPaused: form.get("paused") === "on",
    };
    setBusy(true);
    setMessage("");
    try {
      if (file) await api.updateFile({ id: file.id, ...value });
      else await api.createFile(value, schedule);
      onSaved(file ? "Dossier enregistré." : "Dossier créé.");
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog title={file ? `Dossier de ${file.studentName}` : "Nouveau dossier"} onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        {!file && (
          <label>
            Élève
            <select name="student" required defaultValue="" key={accounts ? "ready" : "loading"}>
              <option value="" disabled>{accounts ? "Choisir" : "Chargement…"}</option>
              {accounts?.filter((account) => account.roles.includes("student") && !account.closed)
                .map((account) => <option key={account.id} value={account.id}>{account.fullName}</option>)}
            </select>
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="fields">
          <label>
            OPCO
            <select name="opco" required defaultValue={file?.opcoId ?? ""}>
              <option value="" disabled>Choisir</option>
              {opcos.map((opco) => <option key={opco.id} value={opco.id}>{opco.name}</option>)}
            </select>
          </label>
          <label>Numéro de dossier<input name="reference" defaultValue={file?.reference} /></label>
        </div>
        <label>Entreprise<input name="company" defaultValue={file?.company} /></label>
        <div className="fields">
          <label>Début du contrat<input type="date" required value={startsOn} onChange={(event) => setStartsOn(event.target.value)} /></label>
          <label>Fin du contrat<input type="date" required value={endsOn} onChange={(event) => setEndsOn(event.target.value)} /></label>
        </div>
        <label>
          Montant pris en charge par an (€)
          <input inputMode="decimal" required value={amountText} onChange={(event) => setAmountText(event.target.value)} />
        </label>
        {!file && (
          <label className="check">
            <input type="checkbox" checked={automatic} onChange={(event) => setAutomatic(event.target.checked)} />
            Calculer les échéances d'un contrat d'apprentissage
          </label>
        )}
        {file && <p className="hint">Changer les dates ou le montant ne modifie pas les échéances déjà créées.</p>}
        {schedule.length > 0 && (
          <div className="opco-preview">
            <ul>
              {schedule.map((item) => <li key={item.label}><span>{formatDate(item.dueOn)}, {item.label}</span> <strong>{euros(item.amount)}</strong></li>)}
            </ul>
            <p className="hint">
              Total : {euros(total(schedule))}. Règle des contrats conclus depuis le 1er juillet 2025. Compare avec l'accord de
              prise en charge : chaque échéance reste modifiable.
            </p>
          </div>
        )}
        <label>Remarque<textarea name="note" rows={2} defaultValue={file?.note} /></label>
        <label className="check"><input type="checkbox" name="paused" defaultChecked={file?.remindersPaused} /> Ne pas relancer l'OPCO pour ce dossier</label>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Annuler</button>
          <button className="primary" disabled={busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
