import { type ReactNode, useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";

/** Les décomptes non nuls, par exemple « 6 notes, 1 bulletin ». */
export function listCounts<K extends string>(counts: Record<K, number>, labels: Partial<Record<K, [one: string, many: string]>>) {
  return (Object.keys(labels) as K[])
    .filter((key) => counts[key] > 0)
    .map((key) => `${counts[key]} ${labels[key]![counts[key] > 1 ? 1 : 0]}`)
    .join(", ");
}

type Props = {
  title: string;
  children: ReactNode;
  /** Texte à recopier quand la suppression fait perdre quelque chose. */
  retype?: string;
  /** Faux tant que le décompte n'est pas connu, ou si la suppression est impossible. */
  ready: boolean;
  onDelete(): Promise<void>;
  onClose(): void;
  /** Une autre issue, moins définitive. */
  alternative?: { label: string; run(): Promise<void> };
};

export function DeleteDialog({ title, children, retype, ready, onDelete, onClose, alternative }: Props) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const confirmed = !retype || typed.trim().toLowerCase() === retype.trim().toLowerCase();

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      {ready && retype && (
        <label>
          Pour effacer définitivement, écris « {retype} »
          <input value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
        </label>
      )}
      {message && <p className="error" role="alert">{message}</p>}
      <div className="actions">
        <button onClick={onClose}>Annuler</button>
        {ready && alternative && (
          <button className="primary" disabled={busy} onClick={() => void run(alternative.run)}>{alternative.label}</button>
        )}
        <button className="danger" disabled={busy || !ready || !confirmed} onClick={() => void run(onDelete)}>
          Supprimer définitivement
        </button>
      </div>
    </Dialog>
  );
}
