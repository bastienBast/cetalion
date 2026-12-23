import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { requestResetLink } from "./authApi";

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const login = String(new FormData(event.currentTarget).get("login")).trim();
    setBusy(true);
    setMessage("");
    if (await requestResetLink(login)) setSent(true);
    else setMessage("La demande a échoué. Vérifie ta connexion internet, puis réessaie.");
    setBusy(false);
  }

  return (
    <main className="gate">
      <form className="card" onSubmit={(event) => void submit(event)}>
        <p className="brand">Cetalion</p>
        <h1>Mot de passe oublié</h1>
        {sent ? (
          <>
            <p role="status">Si ce compte existe et qu'une adresse mail y est enregistrée, un lien vient d'être envoyé. Il est valable une heure.</p>
            <p className="hint">Rien reçu ? Regarde dans les indésirables, puis demande à l'administrateur de réinitialiser ton mot de passe.</p>
          </>
        ) : (
          <>
            <p className="hint">Indique ton identifiant. Tu recevras un lien pour choisir un nouveau mot de passe.</p>
            <label>
              Identifiant
              <input name="login" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
            </label>
            {message && <p className="error" role="alert">{message}</p>}
            <button className="primary" disabled={busy}>Recevoir un lien</button>
          </>
        )}
        <Link to="/">Revenir à la connexion</Link>
      </form>
    </main>
  );
}
