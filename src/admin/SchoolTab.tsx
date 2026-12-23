import { type FormEvent, useState } from "react";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import type { School } from "../reports/content";
import { loadSchool, saveSchool } from "../reports/reportsApi";

const FIELDS: [keyof School, string][] = [
  ["name", "Nom de l'établissement"],
  ["address", "Adresse"],
  ["postalCity", "Code postal et ville"],
  ["signingCity", "Ville de signature"],
  ["email", "Adresse e-mail"],
  ["phone", "Téléphone"],
  ["legal", "Mentions légales"],
];

export function SchoolTab() {
  const { data, error } = useLoad(loadSchool);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const form = new FormData(event.currentTarget);
    const value = Object.fromEntries(FIELDS.map(([key]) => [key, String(form.get(key)).trim()])) as School;
    try {
      await saveSchool(value);
      setMessage({ ok: true, text: "Coordonnées enregistrées. Les bulletins déjà publiés gardent les anciennes." });
    } catch (reason) {
      setMessage({ ok: false, text: errorMessage(reason) });
    }
  }

  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">Chargement…</p>;
  return (
    <form className="card school" onSubmit={(event) => void save(event)}>
      <p className="hint">Ces coordonnées sont imprimées en haut et en bas de chaque bulletin.</p>
      {FIELDS.map(([key, label]) => (
        <label key={key}>{label}<input name={key} defaultValue={data[key]} required={key === "name"} /></label>
      ))}
      {message && <p className={message.ok ? "success" : "error"} role={message.ok ? "status" : "alert"}>{message.text}</p>}
      <button className="primary">Enregistrer</button>
    </form>
  );
}
