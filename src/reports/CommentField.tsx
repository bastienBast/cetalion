import { useEffect, useState } from "react";
import { errorMessage } from "../lib/supabase";

type Props = {
  label: string;
  value: string;
  maxLength: number;
  disabled?: boolean;
  onSave(text: string): Promise<void>;
  onChange?(text: string): void;
};

/** Zone de texte qui s'enregistre quand on la quitte. Un échec garde le texte à l'écran. */
export function CommentField({ label, value, maxLength, disabled, onSave, onChange }: Props) {
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(value);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  const dirty = text !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save() {
    if (!dirty || status === "saving") return;
    setStatus("saving");
    setError("");
    try {
      await onSave(text.trim());
      setSaved(text);
      setStatus("saved");
    } catch (reason) {
      setError(errorMessage(reason));
      setStatus("idle");
    }
  }

  return (
    <div className="comment-field">
      <textarea
        aria-label={label}
        rows={2}
        maxLength={maxLength}
        disabled={disabled}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setStatus((current) => (current === "saving" ? current : "idle"));
          onChange?.(event.target.value);
        }}
        onBlur={() => void save()}
      />
      {error ? (
        <small className="failed" role="alert">{error} <button type="button" onClick={() => void save()}>Réessayer</button></small>
      ) : (
        <small>
          {status === "saving" ? "Enregistrement…" : status === "saved" && !dirty ? "Enregistré" : dirty ? `${text.length}/${maxLength}` : ""}
        </small>
      )}
    </div>
  );
}
