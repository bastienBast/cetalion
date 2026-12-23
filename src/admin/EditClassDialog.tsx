import { type FormEvent, useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import { type SchoolClass, saveClass } from "./setupApi";

export function EditClassDialog({ schoolClass, classes, onClose, onSaved }: {
  schoolClass: SchoolClass;
  classes: SchoolClass[];
  onClose(): void;
  onSaved(value: SchoolClass): void;
}) {
  const [name, setName] = useState(schoolClass.name);
  const [session, setSession] = useState(schoolClass.session);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    const value = { id: schoolClass.id, name: name.trim(), session: session.trim() };
    if (!value.name || !value.session) return setMessage("Indique le nom de la classe et sa session.");
    if (value.name === schoolClass.name && value.session === schoolClass.session) return onClose();
    const taken = classes.some((item) =>
      item.id !== value.id && item.name.toLowerCase() === value.name.toLowerCase() && item.session === value.session);
    if (taken) return setMessage("Une autre classe porte déjà ce nom pour cette session.");
    setBusy(true);
    setMessage("");
    try {
      await saveClass(value);
      onSaved(value);
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Modifier la classe" onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <label>
          Nom de la classe
          <input value={name} autoFocus required onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Session
          <input value={session} required onChange={(event) => setSession(event.target.value)} />
        </label>
        <p className="hint">
          Les étudiants, les notes et le planning suivent. Les bulletins déjà publiés gardent l'ancien nom.
          Pour importer d'autres notes, écris le nouveau nom dans le fichier Excel, sinon l'ancienne classe sera recréée.
        </p>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Annuler</button>
          <button className="primary" disabled={busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
