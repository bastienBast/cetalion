import { type FormEvent, useCallback, useState } from "react";
import { formatDate } from "../lib/dates";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import { type Account, listAccounts } from "./accountsApi";
import * as api from "./mailsApi";
import { listClasses } from "./setupApi";

type Message = { ok: boolean; text: string } | null;
const STAFF = "equipe";
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function Notice({ message }: { message: Message }) {
  return message && <p className={message.ok ? "success" : "error"} role={message.ok ? "status" : "alert"}>{message.text}</p>;
}

function describe(notice: api.MailNotice | undefined): string {
  if (!notice) return "";
  if (notice.status === "sent") return `Envoyé le ${formatDate(notice.sentAt!.slice(0, 10))}`;
  if (notice.status === "skipped") return "Adresse fictive, rien n'est envoyé";
  const reason = notice.error ? ` : ${notice.error}` : "";
  return notice.status === "pending" ? `En attente${reason}` : `Abandonné après 3 jours${reason}`;
}

function SettingsForm({ settings }: { settings: api.MailSettings }) {
  const [message, setMessage] = useState<Message>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name)).trim();
    const value = {
      enabled: form.get("enabled") === "on",
      senderName: text("senderName"),
      senderEmail: text("senderEmail"),
      appUrl: text("appUrl"),
    };
    if (value.enabled && (!value.senderName || !value.senderEmail)) {
      return setMessage({ ok: false, text: "Indique le nom et l'adresse de l'expéditeur avant d'activer les mails." });
    }
    try {
      await api.saveMailSettings(value);
      setMessage({ ok: true, text: value.enabled ? "Réglages enregistrés. Les mails sont activés." : "Réglages enregistrés. Les mails sont désactivés." });
    } catch (reason) {
      setMessage({ ok: false, text: errorMessage(reason) });
    }
  }

  return (
    <form className="card school" aria-label="Réglages des mails" onSubmit={(event) => void save(event)}>
      <p className="hint">
        L'étudiant reçoit un mail quand une note ou un bulletin devient visible dans son espace. Le mail ne donne jamais la note. Il part
        environ cinq minutes après la dernière saisie, pour regrouper les nouveautés.
      </p>
      <p className="hint">
        Le lien de « Mot de passe oublié » utilise aussi cet expéditeur et cette adresse d'application, même si la case est décochée.
      </p>
      <label className="check"><input type="checkbox" name="enabled" defaultChecked={settings.enabled} /> Prévenir les étudiants par mail</label>
      <label>Nom de l'expéditeur<input name="senderName" maxLength={70} defaultValue={settings.senderName} /></label>
      <label>Adresse de l'expéditeur<input name="senderEmail" type="email" defaultValue={settings.senderEmail} /></label>
      <label>Adresse de l'application<input name="appUrl" type="url" placeholder="https://" defaultValue={settings.appUrl} /></label>
      <Notice message={message} />
      <button className="primary">Enregistrer</button>
    </form>
  );
}

function TestForm() {
  const { data: ready, error } = useLoad(api.isSenderReady);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email")).trim();
    setBusy(true);
    setMessage(null);
    try {
      const failure = await api.sendTestMail(email);
      setMessage(failure ? { ok: false, text: failure } : { ok: true, text: `Mail confié à Brevo pour ${email}. Regarde aussi dans les indésirables.` });
    } catch (reason) {
      setMessage({ ok: false, text: errorMessage(reason) });
    }
    setBusy(false);
  }

  return (
    <>
      {ready === false && <p className="preview">La clé Brevo n'est pas encore enregistrée dans Supabase : aucun mail ne part.</p>}
      {error && <p className="error">Le service d'envoi ne répond pas.</p>}
      <form className="inline card" aria-label="Mail d'essai" onSubmit={(event) => void send(event)}>
        <label>Envoyer un mail d'essai à<input name="email" type="email" required /></label>
        <button disabled={busy}>Envoyer</button>
      </form>
      <Notice message={message} />
    </>
  );
}

function EmailField({ account, saved }: { account: Account; saved: string }) {
  const [stored, setStored] = useState(saved);
  const [text, setText] = useState(saved);
  const [message, setMessage] = useState("");

  async function save() {
    const email = text.trim();
    if (email === stored) return setMessage("");
    if (email && !EMAIL.test(email)) return setMessage("Adresse invalide, non enregistrée.");
    setMessage("Enregistrement…");
    try {
      await api.saveEmail(account.id, email);
      setStored(email);
      setMessage("Enregistré");
    } catch (reason) {
      setMessage(errorMessage(reason));
    }
  }

  return (
    <>
      <input
        type="email"
        aria-label={`Adresse de ${account.fullName}`}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => void save()}
      />
      <small role="status"> {message}</small>
    </>
  );
}

export function MailsTab() {
  const { data, error } = useLoad(
    useCallback(async () => {
      const [mailing, accounts, classes] = await Promise.all([api.loadMailing(), listAccounts(), listClasses()]);
      return { ...mailing, classes, accounts: accounts.filter((account) => !account.closed) };
    }, []),
  );
  const [group, setGroup] = useState("");

  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">Chargement…</p>;
  const shown = data.accounts.filter((account) =>
    group === STAFF ? account.roles.some((role) => role !== "student") : !group || account.classId === group,
  );
  return (
    <>
      <SettingsForm settings={data.settings} />
      <TestForm />
      <h2>Adresses mail</h2>
      <div className="toolbar">
        <label>
          Afficher
          <select value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="">Tous les comptes</option>
            <option value={STAFF}>Formateurs et administrateurs</option>
            {data.classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
          </select>
        </label>
        <p className="hint">
          Une adresse s'enregistre dès que tu quittes la case. Elle sert aux nouveautés des étudiants, et à tous en cas de mot de passe
          oublié. Pense à la tienne.
        </p>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr><th scope="col">Nom</th><th scope="col">Identifiant</th><th scope="col">Adresse mail</th><th scope="col">Dernier mail</th></tr>
          </thead>
          <tbody>
            {shown.map((account) => (
              <tr key={account.id}>
                <th scope="row">{account.fullName}</th>
                <td>{account.login}</td>
                <td><EmailField account={account} saved={data.emails.get(account.id) ?? ""} /></td>
                <td><small>{describe(data.notices.find((notice) => notice.studentId === account.id))}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
