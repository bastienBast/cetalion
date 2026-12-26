import { type ReactNode, useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import { isDrawn } from "./attendance";
import { SignaturePad } from "./SignaturePad";

type Props = { title: string; children: ReactNode; onSign(path: string): Promise<void>; onClose(): void };

/** Une signature sur l'appareil du formateur : la sienne, ou celle d'un étudiant sans téléphone. */
export function SignDialog({ title, children, onSign, onClose }: Props) {
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function sign() {
    setBusy(true);
    setMessage("");
    try {
      await onSign(path);
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      <SignaturePad value={path} onChange={setPath} />
      {message && <p className="error" role="alert">{message}</p>}
      <div className="actions">
        <button className="primary" disabled={busy || !isDrawn(path)} onClick={() => void sign()}>Signer</button>
        <button onClick={onClose}>Retour</button>
      </div>
    </Dialog>
  );
}
