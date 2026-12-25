import { useState } from "react";
import { today } from "../lib/dates";
import { useLoad } from "../lib/useLoad";
import { FilesTab } from "./FilesTab";
import { loadOpcoData, type OpcoData } from "./opcoApi";
import { PaymentsTab } from "./PaymentsTab";
import { euros, type PaymentRow, type State, toRow, total } from "./payments";
import { RemindersTab } from "./RemindersTab";
import "./opco.css";

const TABS = ["Échéances", "Dossiers", "Relances"] as const;
export type TabProps = { data: OpcoData; rows: PaymentRow[]; onChange(message?: string): Promise<void> };

const SUMMARY: [State, string][] = [
  ["late", "En retard"],
  ["toInvoice", "À facturer"],
  ["waiting", "En attente de paiement"],
  ["paid", "Payé"],
];

export function OpcoPage() {
  const { data, error, reload } = useLoad(loadOpcoData);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Échéances");
  const [message, setMessage] = useState("");

  if (!data) return error ? <p className="error" role="alert">{error}</p> : <p role="status">Chargement…</p>;
  const files = new Map(data.files.map((file) => [file.id, file]));
  const rows = data.payments.map((payment) =>
    toRow(payment, files.get(payment.fileId)!, data.settings.paymentDays, today()));
  const props: TabProps = {
    data,
    rows,
    onChange: async (text = "") => {
      setMessage(text);
      await reload();
    },
  };
  return (
    <>
      <h1>Paiements des OPCO</h1>
      <dl className="opco-summary">
        {SUMMARY.map(([state, label]) => {
          const found = rows.filter((row) => row.state === state);
          return (
            <div key={state} className={state === "late" && found.length > 0 ? "alert" : undefined}>
              <dt>{label}</dt>
              <dd>{euros(total(found))}</dd>
              <dd><small>{found.length} échéance{found.length > 1 && "s"}</small></dd>
            </div>
          );
        })}
      </dl>
      <div className="tabs opco-tabs" role="group" aria-label="Rubrique">
        {TABS.map((item) => (
          <button key={item} aria-pressed={item === tab} onClick={() => { setTab(item); setMessage(""); }}>{item}</button>
        ))}
      </div>
      {message && <p className="success" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {tab === "Échéances" && <PaymentsTab {...props} />}
      {tab === "Dossiers" && <FilesTab {...props} />}
      {tab === "Relances" && <RemindersTab {...props} />}
    </>
  );
}
