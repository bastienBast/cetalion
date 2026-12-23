import { useCallback, useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import * as api from "./accountsApi";

const LABELS: Record<keyof api.AccountUsage, [one: string, many: string]> = {
  grades: ["note", "notes"],
  reports: ["bulletin", "bulletins"],
  appreciations: ["appréciation", "appréciations"],
  courses: ["matière attribuée", "matières attribuées"],
  lessons: ["séance au planning", "séances au planning"],
  entries: ["saisie de note", "saisies de notes"],
};

type Props = { account: api.Account; onClose(): void; onRemoved(outcome: "deleted" | "closed"): void };

/** Annonce ce qui va se passer avant d'agir : un compte utilisé est fermé, jamais effacé. */
export function RemoveAccountDialog({ account, onClose, onRemoved }: Props) {
  const { data: usage, error } = useLoad(useCallback(() => api.loadUsage(account.id), [account.id]));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const kept = usage
    ? (Object.keys(LABELS) as (keyof api.AccountUsage)[])
        .filter((key) => usage[key] > 0)
        .map((key) => `${usage[key]} ${LABELS[key][usage[key] > 1 ? 1 : 0]}`)
    : [];

  async function remove() {
    setBusy(true);
    setMessage("");
    try {
      onRemoved(await api.removeAccount(account.id));
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Supprimer le compte de ${account.fullName}`} onClose={onClose}>
      {!usage && !error && <p role="status">Chargement…</p>}
      {usage && kept.length === 0 && (
        <p>Rien n'est rattaché à ce compte. Il sera supprimé définitivement et l'identifiant {account.login} sera libre.</p>
      )}
      {usage && kept.length > 0 && (
        <>
          <p>Ce compte contient : {kept.join(", ")}. Pour ne rien perdre, il sera fermé plutôt qu'effacé :</p>
          <ul>
            <li>la personne ne pourra plus se connecter ;</li>
            <li>tout ce qui est listé ci-dessus est conservé ;</li>
            {account.roles.includes("student") && <li>l'étudiant sera retiré de sa classe ;</li>}
            {usage.courses > 0 && <li>pense à choisir un autre formateur dans « Classes et matières » ;</li>}
            <li>tu pourras rouvrir le compte à tout moment.</li>
          </ul>
        </>
      )}
      {(message || error) && <p className="error" role="alert">{message || error}</p>}
      <div className="actions">
        <button onClick={onClose}>Annuler</button>
        <button className="danger" disabled={busy || !usage} onClick={() => void remove()}>
          {kept.length > 0 ? "Fermer le compte" : "Supprimer définitivement"}
        </button>
      </div>
    </Dialog>
  );
}
