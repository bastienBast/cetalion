import { type FormEvent, type ReactNode, useState } from "react";

export const MINIMUM = 10;
export const PASSWORD_MESSAGES = {
  same: "Choisis un mot de passe différent de l'ancien.",
  weak: "Ce mot de passe est trop facile à deviner. Choisis-en un autre.",
  failed: "Le mot de passe n'a pas pu être changé. Réessaie.",
};

type Props = {
  className: string;
  /** Demande aussi le mot de passe actuel. */
  askCurrent?: boolean;
  /** Renvoie le message à afficher, ou null si tout s'est bien passé. */
  save(password: string, current: string): Promise<string | null>;
  children: ReactNode;
  footer?: ReactNode;
};

export function PasswordForm({ className, askCurrent = false, save, children, footer }: Props) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password.length < MINIMUM) return setMessage(`Utilise au moins ${MINIMUM} caractères.`);
    if (password !== again) return setMessage("Les deux mots de passe ne sont pas identiques.");
    setBusy(true);
    setMessage("");
    const problem = await save(password, current);
    if (problem) setMessage(problem);
    else for (const clear of [setCurrent, setPassword, setAgain]) clear("");
    setBusy(false);
  }

  const field = (label: string, value: string, change: (value: string) => void, autoComplete: string) => (
    <label>
      {label}
      <input type="password" value={value} onChange={(event) => change(event.target.value)} autoComplete={autoComplete} required />
    </label>
  );
  return (
    <form className={className} onSubmit={(event) => void submit(event)}>
      {children}
      {askCurrent && field("Mot de passe actuel", current, setCurrent, "current-password")}
      {field("Nouveau mot de passe", password, setPassword, "new-password")}
      {field("Répète le mot de passe", again, setAgain, "new-password")}
      {message && <p className="error" role="alert">{message}</p>}
      <button className="primary" disabled={busy}>Enregistrer</button>
      {footer}
    </form>
  );
}
