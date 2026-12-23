import { type FormEvent, useState } from "react";
import { changePassword } from "./authApi";
import { useSession } from "./session";

const MINIMUM = 10;
const MESSAGES = {
  same: "Choisis un mot de passe différent du mot de passe provisoire.",
  weak: "Ce mot de passe est trop facile à deviner. Choisis-en un autre.",
  failed: "Le mot de passe n'a pas pu être changé. Réessaie.",
};

export function ChangePasswordPage() {
  const { refresh, signOut } = useSession();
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
    const result = await changePassword(password);
    if (result === "ok") await refresh();
    else setMessage(MESSAGES[result]);
    setBusy(false);
  }

  return (
    <main className="gate">
      <form className="card" onSubmit={submit}>
        <p className="brand">Cetalion</p>
        <h1>Choisis ton mot de passe</h1>
        <p className="hint">Il remplace le mot de passe provisoire. Utilise au moins {MINIMUM} caractères.</p>
        <label>
          Nouveau mot de passe
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            required
          />
        </label>
        <label>
          Répète le mot de passe
          <input
            type="password"
            value={again}
            onChange={(event) => setAgain(event.target.value)}
            autoComplete="new-password"
            required
          />
        </label>
        {message && <p className="error" role="alert">{message}</p>}
        <button className="primary" disabled={busy}>Enregistrer</button>
        <button type="button" className="ghost" onClick={() => void signOut()}>Se déconnecter</button>
      </form>
    </main>
  );
}
