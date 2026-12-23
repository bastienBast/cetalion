import { useState } from "react";
import { replacePassword } from "./authApi";
import { MINIMUM, PASSWORD_MESSAGES, PasswordForm } from "./PasswordForm";
import { useSession } from "./session";

const MESSAGES = {
  ...PASSWORD_MESSAGES,
  wrong: "Le mot de passe actuel est incorrect.",
  unavailable: "La vérification a échoué. Attends un instant, puis réessaie.",
};

export function AccountPage() {
  const profile = useSession().profile!;
  const [done, setDone] = useState(false);

  async function save(password: string, current: string) {
    setDone(false);
    const result = await replacePassword(profile.login, current, password);
    if (result !== "ok") return MESSAGES[result];
    setDone(true);
    return null;
  }

  return (
    <>
      <h1>Mon compte</h1>
      <p>{profile.fullName}, identifiant {profile.login}</p>
      <PasswordForm className="card school" askCurrent save={save}>
        <h2>Changer mon mot de passe</h2>
        <p className="hint">Utilise au moins {MINIMUM} caractères. Tes autres appareils seront déconnectés.</p>
        {done && <p className="success" role="status">Ton mot de passe est changé.</p>}
      </PasswordForm>
    </>
  );
}
