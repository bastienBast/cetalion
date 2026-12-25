import { useState } from "react";
import { formatDate } from "../lib/dates";
import type { TabProps } from "./OpcoPage";
import { PaymentDialog, type Step } from "./PaymentDialog";
import { euros, type PaymentRow, type State, STATE_LABELS } from "./payments";

const FILTERS: { id: string; label: string; states: State[] }[] = [
  { id: "todo", label: "À traiter", states: ["late", "toInvoice"] },
  { id: "waiting", label: "En attente", states: ["waiting"] },
  { id: "upcoming", label: "À venir", states: ["upcoming"] },
  { id: "paid", label: "Payées", states: ["paid"] },
  { id: "all", label: "Toutes", states: ["late", "toInvoice", "waiting", "upcoming", "paid"] },
];

export function StateBadge({ row }: { row: PaymentRow }) {
  return (
    <span className={`opco-state ${row.state}`}>
      {STATE_LABELS[row.state]}{row.state === "late" && ` de ${row.daysLate} jour${row.daysLate > 1 ? "s" : ""}`}
    </span>
  );
}

export function PaymentsTab({ data, rows, onChange }: TabProps) {
  const [filter, setFilter] = useState(FILTERS[0]);
  const [opcoId, setOpcoId] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<{ row: PaymentRow; step?: Step } | null>(null);

  const wanted = search.trim().toLowerCase();
  const shown = rows.filter((row) =>
    filter.states.includes(row.state)
    && (!opcoId || row.file.opcoId === opcoId)
    && [row.file.studentName, row.file.company, row.file.reference, row.invoiceNumber].some((text) => text.toLowerCase().includes(wanted)));
  const used = new Set(data.files.map((file) => file.opcoId));

  if (data.files.length === 0) {
    return <p className="empty">Aucun dossier pour l'instant. Ouvre « Dossiers », puis « Nouveau dossier » : les échéances se calculent toutes seules.</p>;
  }
  return (
    <>
      <div className="chips" role="group" aria-label="État">
        {FILTERS.map((item) => (
          <button key={item.id} aria-pressed={item === filter} onClick={() => setFilter(item)}>
            {item.label} <small>{rows.filter((row) => item.states.includes(row.state)).length}</small>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <label className="search">
          Rechercher
          <input type="search" placeholder="Élève, entreprise, dossier, facture" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>
          OPCO
          <select value={opcoId} onChange={(event) => setOpcoId(event.target.value)}>
            <option value="">Tous</option>
            {data.opcos.filter((opco) => used.has(opco.id)).map((opco) => <option key={opco.id} value={opco.id}>{opco.name}</option>)}
          </select>
        </label>
      </div>
      {shown.length === 0 ? <p className="empty">Aucune échéance ici.</p> : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Élève</th><th scope="col">OPCO</th><th scope="col">Échéance</th><th scope="col">À facturer le</th>
                <th scope="col" className="amount">Montant</th><th scope="col">État</th><th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.file.studentName}<small>{row.file.company}</small></th>
                  <td>{data.opcos.find((opco) => opco.id === row.file.opcoId)?.name}<br /><small>{row.file.reference}</small></td>
                  <td><button className="link opco-label" onClick={() => setOpen({ row })}>{row.label}</button></td>
                  <td>{formatDate(row.dueOn)}</td>
                  <td className="amount">{euros(row.amount)}</td>
                  <td>
                    <StateBadge row={row} />
                    <small>
                      {row.paidOn ? `le ${formatDate(row.paidOn)}` : row.invoicedOn && `Facture ${row.invoiceNumber} du ${formatDate(row.invoicedOn)}`}
                    </small>
                  </td>
                  <td>
                    {!row.invoicedOn && <button onClick={() => setOpen({ row, step: "invoice" })}>Marquer facturée</button>}
                    {row.invoicedOn && !row.paidOn && <button onClick={() => setOpen({ row, step: "pay" })}>Marquer payée</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <PaymentDialog
          payment={open.row}
          step={open.step}
          studentName={open.row.file.studentName}
          onClose={() => setOpen(null)}
          onSaved={(text) => { setOpen(null); void onChange(text); }}
        />
      )}
    </>
  );
}
