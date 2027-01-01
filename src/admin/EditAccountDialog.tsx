import { type FormEvent, useCallback, useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage, LOGIN_PATTERN } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import * as api from "./accountsApi";
import { loadEmail, saveEmail } from "./mailsApi";
import { STAFF_CHOICES } from "./roles";
import type { SchoolClass } from "./setupApi";

type Props = {
  account: api.Account;
  classes: SchoolClass[];
  /** Son propre compte garde les droits d'administrateur : il en reste ainsi toujours un. */
  own: boolean;
  onClose(): void;
  onSaved(fullName: string, login: string): void;
};

const sameRoles = (a: string[], b: string[]) => a.length === b.length && a.every((role) => b.includes(role));

export function EditAccountDialog({ account, classes, own, onClose, onSaved }: Props) {
  const isStudent = account.roles.includes("student");
  const choices = STAFF_CHOICES.filter((item) => !own || item.roles.includes("admin"));
  const [fullName, setFullName] = useState(account.fullName);
  const [login, setLogin] = useState(account.login);
  const [choice, setChoice] = useState(choices.find((item) => sameRoles(item.roles, account.roles))?.value ?? "");
  const [classId, setClassId] = useState(account.classId ?? "");
  const stored = useLoad(useCallback(() => loadEmail(account.id).then((email) => ({ email })), [account.id]));
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const email = typedEmail ?? stored.data?.email ?? "";

  async function save(event: FormEvent) {
    event.preventDefault();
    const name = fullName.trim();
    const newLogin = login.trim();
    const roles = choices.find((item) => item.value === choice)?.roles ?? account.roles;
    if (!name) return setMessage("Indique le nom complet.");
    if (!LOGIN_PATTERN.test(newLogin)) {
      return setMessage("L'identifiant doit avoir 2 à 40 lettres ou chiffres, sans espace ni accent.");
    }
    setBusy(true);
    setMessage("");
    try {
      // L'identifiant d'abord : c'est le seul qui peut être refusé, et rien d'autre n'est alors modifié.
      if (newLogin !== account.login) {
        const refusal = await api.changeLogin(account.id, newLogin);
        if (refusal) {
          setBusy(false);
          return setMessage(refusal);
        }
      }
      if (name !== account.fullName || !sameRoles(roles, account.roles)) await api.updateProfile(account.id, { fullName: name, roles });
      if (classId && classId !== account.classId) await api.moveStudent(account.id, classId);
      if (stored.data && email.trim() !== stored.data.email) await saveEmail(account.id, email.trim());
      onSaved(name, newLogin);
    } catch (reason) {
      setMessage(errorMessage(reason));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Modifier le compte de ${account.fullName}`} onClose={onClose}>
      <form onSubmit={(event) => void save(event)}>
        <label>
          Nom complet
          <input value={fullName} autoFocus required autoComplete="off" onChange={(event) => setFullName(event.target.value)} />
        </label>
        <label>
          Identifiant
          <input value={login} required autoComplete="off" onChange={(event) => setLogin(event.target.value)} />
        </label>
        {login.trim() !== account.login && (
          <p className="hint">
            La personne se connectera avec ce nouvel identifiant et son mot de passe actuel : pense à la prévenir.
            {isStudent && " Un fichier Excel qui porte encore l'ancien identifiant créerait un second compte."}
          </p>
        )}
        {!isStudent && (
          <label>
            Rôle
            <select value={choice} onChange={(event) => setChoice(event.target.value)}>
              {!choice && <option value="">Inchangé</option>}
              {choices.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
        )}
        {isStudent && !account.closed && (
          <label>
            Classe
            <select value={classId} onChange={(event) => setClassId(event.target.value)}>
              {!account.classId && <option value="">Choisir…</option>}
              {classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
            </select>
          </label>
        )}
        {!account.closed && (
          <label>
            Adresse mail
            <input
              type="email"
              value={email}
              disabled={!stored.data}
              placeholder="Facultative"
              autoComplete="off"
              onChange={(event) => setTypedEmail(event.target.value)}
            />
          </label>
        )}
        {stored.error && <p className="error">L'adresse mail n'a pas pu être lue, elle ne sera pas modifiée.</p>}
        {isStudent && <p className="hint">Les bulletins déjà publiés et les présences déjà signées gardent l'ancien nom.</p>}
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Annuler</button>
          <button className="primary" disabled={busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}
