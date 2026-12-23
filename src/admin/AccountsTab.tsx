import { KeyRound } from "lucide-react";
import { type FormEvent, useCallback, useState } from "react";
import type { Role } from "../auth/session";
import { errorMessage, LOGIN_PATTERN } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import * as api from "./accountsApi";
import { CredentialsDialog } from "./CredentialsDialog";
import { listClasses } from "./setupApi";

const ROLE_LABELS: Record<Role, string> = { admin: "Administrateur", trainer: "Formateur", student: "Étudiant" };
const CHOICES: { value: string; label: string; roles: Role[] }[] = [
  { value: "student", label: "Étudiant", roles: ["student"] },
  { value: "trainer", label: "Formateur", roles: ["trainer"] },
  { value: "admin", label: "Administrateur", roles: ["admin"] },
  { value: "both", label: "Formateur et administrateur", roles: ["admin", "trainer"] },
];

export function AccountsTab() {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [accounts, classes] = await Promise.all([api.listAccounts(), listClasses()]);
      return { accounts, classes };
    }, []),
  );
  const [login, setLogin] = useState("");
  const [fullName, setFullName] = useState("");
  const [choice, setChoice] = useState(CHOICES[0]);
  const [classId, setClassId] = useState("");
  const [search, setSearch] = useState("");
  const [resetting, setResetting] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<api.Credentials[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const isStudent = choice.value === "student";

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
      await reload();
    } catch (reason) {
      setMessage(errorMessage(reason));
    }
    setBusy(false);
  }

  function create(event: FormEvent) {
    event.preventDefault();
    const account = { login: login.trim(), fullName: fullName.trim(), roles: choice.roles };
    if (!LOGIN_PATTERN.test(account.login)) {
      return setMessage("L'identifiant doit avoir 2 à 40 lettres ou chiffres, sans espace ni accent.");
    }
    if (!account.fullName) return setMessage("Indique le nom complet.");
    if (isStudent && !classId) return setMessage("Choisis la classe de l'étudiant.");
    void run(async () => {
      const { created, failed } = await api.createAccounts([isStudent ? { ...account, classId } : account]);
      if (failed.length > 0) return setMessage(failed[0].message);
      setCredentials(created);
      setLogin("");
      setFullName("");
    });
  }

  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">Chargement…</p>;
  const wanted = search.trim().toLowerCase();
  const shown = data.accounts.filter((account) => `${account.fullName} ${account.login}`.toLowerCase().includes(wanted));
  return (
    <>
      <form className="inline card" aria-label="Créer un compte" onSubmit={create}>
        <label>
          Identifiant
          <input value={login} onChange={(event) => setLogin(event.target.value)} placeholder="Ex. E014" autoComplete="off" />
        </label>
        <label>
          Nom complet
          <input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="off" />
        </label>
        <label>
          Rôle
          <select
            value={choice.value}
            onChange={(event) => setChoice(CHOICES.find((item) => item.value === event.target.value)!)}
          >
            {CHOICES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        {isStudent && (
          <label>
            Classe
            <select value={classId} onChange={(event) => setClassId(event.target.value)}>
              <option value="">Choisir…</option>
              {data.classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
            </select>
          </label>
        )}
        <button className="primary" disabled={busy}>Créer le compte</button>
      </form>
      {message && <p className="error" role="alert">{message}</p>}
      <label className="search">
        Rechercher
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">Nom</th><th scope="col">Identifiant</th><th scope="col">Rôle</th><th scope="col">Rattachement</th><th /></tr>
          </thead>
          <tbody>
            {shown.map((account) => (
              <tr key={account.id}>
                <th scope="row">{account.fullName}</th>
                <td>{account.login}</td>
                <td>{account.roles.map((role) => ROLE_LABELS[role]).join(", ")}</td>
                <td>
                  {account.roles.includes("student") && (
                    <select
                      aria-label={`Rattachement de ${account.fullName}`}
                      value={account.classId ?? ""}
                      disabled={busy}
                      onChange={(event) => {
                        const target = event.target.value;
                        void run(() => api.moveStudent(account.id, target));
                      }}
                    >
                      {!account.classId && <option value="">Choisir…</option>}
                      {data.classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
                    </select>
                  )}
                </td>
                <td>
                  {resetting === account.id ? (
                    <button
                      className="danger"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          setCredentials([await api.resetPassword(account)]);
                          setResetting(null);
                        })
                      }
                    >
                      Confirmer
                    </button>
                  ) : (
                    <button
                      className="ghost"
                      aria-label={`Réinitialiser le mot de passe de ${account.fullName}`}
                      onClick={() => setResetting(account.id)}
                    >
                      <KeyRound size={16} aria-hidden /> Réinitialiser
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {credentials.length > 0 && <CredentialsDialog credentials={credentials} onClose={() => setCredentials([])} />}
    </>
  );
}
