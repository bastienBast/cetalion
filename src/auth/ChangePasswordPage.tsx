import { changePassword } from "./authApi";
import { MINIMUM, PASSWORD_MESSAGES, PasswordForm } from "./PasswordForm";
import { useSession } from "./session";

export function ChangePasswordPage() {
  const { refresh, signOut } = useSession();

  async function save(password: string) {
    const result = await changePassword(password);
    if (result !== "ok") return PASSWORD_MESSAGES[result];
    await refresh();
    return null;
  }

  return (
    <main className="gate">
      <PasswordForm
        className="card"
        save={save}
        footer={<button type="button" className="ghost" onClick={() => void signOut()}>Se déconnecter</button>}
      >
        <p className="brand">Cetalion</p>
        <h1>Choisis ton mot de passe</h1>
        <p className="hint">Il remplace le mot de passe provisoire. Utilise au moins {MINIMUM} caractères.</p>
      </PasswordForm>
    </main>
  );
}
