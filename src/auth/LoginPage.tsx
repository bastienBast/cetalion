import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { signIn } from "./authApi";
import { useSession } from "./session";

export function LoginPage() {
  const { refresh } = useSession();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const result = await signIn(login, password);
    if (result === "ok") await refresh();
    else if (result === "wrong") setMessage("Identifiant ou mot de passe incorrect.");
    else setMessage("La connexion a échoué. Attends un instant, puis réessaie.");
    setBusy(false);
  }

  return (
    <main className="gate">
      <form className="card" onSubmit={submit}>
        <p className="brand">Cetalion</p>
        <h1>Connexion</h1>
        <label>
          Identifiant
          <input
            value={login}
            onChange={(event) => setLogin(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </label>
        <label>
          Mot de passe
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {message && <p className="error" role="alert">{message}</p>}
        <button className="primary" disabled={busy}>{busy ? "Connexion…" : "Se connecter"}</button>
        <Link to="/mot-de-passe-oublie">Mot de passe oublié ?</Link>
      </form>
    </main>
  );
}
