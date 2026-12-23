import { useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { changePassword, openResetLink } from "./authApi";
import { MINIMUM, PASSWORD_MESSAGES, PasswordForm } from "./PasswordForm";
import { useSession } from "./session";

/** Page ouverte par le lien du mail. Le jeton n'est utilisé qu'à l'envoi : un antivirus qui ouvre le lien ne le consomme pas. */
export function ResetPasswordPage() {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const token = new URLSearchParams(useLocation().hash.slice(1)).get("jeton");
  const [expired, setExpired] = useState(!token);
  // Le jeton ne sert qu'une fois : après un mot de passe refusé, la session est déjà ouverte.
  const opened = useRef(false);

  async function save(password: string) {
    if (!opened.current) {
      const link = await openResetLink(token!);
      if (link === "expired") setExpired(true);
      if (link !== "ok") return PASSWORD_MESSAGES.failed;
      opened.current = true;
    }
    const result = await changePassword(password);
    if (result !== "ok") return PASSWORD_MESSAGES[result];
    await refresh();
    await navigate("/", { replace: true });
    return null;
  }

  if (expired) {
    return (
      <main className="gate">
        <div className="card">
          <p className="brand">Cetalion</p>
          <h1>Ce lien ne fonctionne plus</h1>
          <p>Il a déjà servi, il a plus d'une heure, ou un lien plus récent l'a remplacé.</p>
          <Link to="/mot-de-passe-oublie">Demander un nouveau lien</Link>
        </div>
      </main>
    );
  }
  return (
    <main className="gate">
      <PasswordForm className="card" save={save}>
        <p className="brand">Cetalion</p>
        <h1>Nouveau mot de passe</h1>
        <p className="hint">Utilise au moins {MINIMUM} caractères. Tu seras ensuite connecté.</p>
      </PasswordForm>
    </main>
  );
}
