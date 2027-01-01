import { KeyRound, Pencil, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useContext, useState } from "react";
import { type Role, SessionContext } from "../auth/session";
import { errorMessage, LOGIN_PATTERN } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import * as api from "./accountsApi";
import { CredentialsDialog } from "./CredentialsDialog";
import { EditAccountDialog } from "./EditAccountDialog";
import { RemoveAccountDialog } from "./RemoveAccountDialog";
import { ROLE_CHOICES } from "./roles";
import { listClasses } from "./setupApi";

const ROLE_LABELS: Record<Role, string> = { admin: "Administrateur", trainer: "Formateur", student: "Étudiant" };

export function AccountsTab() {
  const session = useContext(SessionContext);
  const ownId = session?.profile?.id;
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [accounts, classes] = await Promise.all([api.listAccounts(), listClasses()]);
      return { accounts, classes };
    }, []),
  );
  const [login, setLogin] = useState("");
  const [fullName, setFullName] = useState("");
  const [choice, setChoice] = useState(ROLE_CHOICES[0]);
  const [classId, setClassId] = useState("");
  const [search, setSearch] = useState("");
  const [resetting, setResetting] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<api.Credentials[]>([]);
  const [removing, setRemoving] = useState<api.Account | null>(null);
  const [editing, setEditing] = useState<api.Account | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [done, setDone] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const isStudent = choice.value === "student";

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    setDone("");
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
  const closedCount = data.accounts.filter((account) => account.closed).length;
  const closedView = showClosed && closedCount > 0;
  const shown = data.accounts.filter((account) => account.closed === closedView && `${account.fullName} ${account.login}`.toLowerCase().includes(wanted));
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
            onChange={(event) => setChoice(ROLE_CHOICES.find((item) => item.value === event.target.value)!)}
          >
            {ROLE_CHOICES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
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
      {done && <p className="success" role="status">{done}</p>}
      <div className="toolbar">
        <label className="search">
          Rechercher
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        {closedCount > 0 && (
          <div className="tabs" role="group" aria-label="État des comptes">
            <button aria-pressed={!closedView} onClick={() => setShowClosed(false)}>
              Comptes ouverts ({data.accounts.length - closedCount})
            </button>
            <button aria-pressed={closedView} onClick={() => setShowClosed(true)}>Comptes fermés ({closedCount})</button>
          </div>
        )}
      </div>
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
                  {account.roles.includes("student") && !account.closed && (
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
                  {account.closed ? (
                    <button
                      disabled={busy}
                      aria-label={`Rouvrir le compte de ${account.fullName}`}
                      onClick={() =>
                        void run(async () => {
                          await api.reopenAccount(account.id);
                          setShowClosed(false);
                          setDone(
                            `Le compte de ${account.fullName} est rouvert, avec le même mot de passe.` +
                              (account.roles.includes("student") ? " Choisis sa classe dans la colonne Rattachement." : ""),
                          );
                        })
                      }
                    >
                      Rouvrir
                    </button>
                  ) : resetting === account.id ? (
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
                  <button
                    className="ghost icon"
                    disabled={busy}
                    aria-label={`Modifier le compte de ${account.fullName}`}
                    onClick={() => setEditing(account)}
                  >
                    <Pencil size={16} aria-hidden />
                  </button>
                  {account.id !== ownId && (
                    <button
                      className="ghost icon"
                      disabled={busy}
                      aria-label={`Supprimer le compte de ${account.fullName}`}
                      onClick={() => setRemoving(account)}
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <EditAccountDialog
          account={editing}
          classes={data.classes}
          own={editing.id === ownId}
          onClose={() => {
            setEditing(null);
            // Un enregistrement interrompu a pu modifier une partie du compte.
            void reload();
          }}
          onSaved={(name, newLogin) => {
            setEditing(null);
            void run(async () => {
              // Le nom affiché en haut de l'écran suit.
              if (editing.id === ownId) await session?.refresh();
              setDone(`Le compte de ${name} (${newLogin}) est modifié.`);
            });
          }}
        />
      )}
      {removing && (
        <RemoveAccountDialog
          account={removing}
          onClose={() => setRemoving(null)}
          onRemoved={(outcome) => {
            setRemoving(null);
            void run(async () => {
              setDone(
                outcome === "deleted"
                  ? `Le compte de ${removing.fullName} est supprimé.`
                  : `Le compte de ${removing.fullName} est fermé. Tu le retrouves dans « Comptes fermés ».`,
              );
            });
          }}
        />
      )}
      {credentials.length > 0 && <CredentialsDialog credentials={credentials} onClose={() => setCredentials([])} />}
    </>
  );
}
