import { useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";

type Props = { title: string; text: string; label: string; onConfirm(): Promise<void>; onClose(): void };

export function ConfirmDialog({ title, text, label, onConfirm, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function confirm() {
    setBusy(true);
    try {
      await onConfirm();
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      {message && <p className="error" role="alert">{message}</p>}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => void confirm()}>{label}</button>
        <button onClick={onClose}>Retour</button>
      </div>
    </Dialog>
  );
}
