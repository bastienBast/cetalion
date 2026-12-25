import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { DeleteDialog } from "../admin/DeleteDialog";
import { formatDate, today } from "../lib/dates";
import { FileDialog } from "./FileDialog";
import * as api from "./opcoApi";
import type { TabProps } from "./OpcoPage";
import { PaymentDialog } from "./PaymentDialog";
import { euros, total } from "./payments";
import { StateBadge } from "./PaymentsTab";

type Open =
  | { kind: "file"; file?: api.OpcoFile }
  | { kind: "payment"; file: api.OpcoFile; payment: Omit<api.Payment, "id"> & { id?: string } }
  | { kind: "delete"; file: api.OpcoFile };

export function FilesTab({ data, rows, onChange }: TabProps) {
  const [open, setOpen] = useState<Open | null>(null);
  const [search, setSearch] = useState("");
  const close = () => setOpen(null);
  const saved = (message: string) => {
    close();
    void onChange(message);
  };
  const wanted = search.trim().toLowerCase();
  const shown = data.files.filter((file) =>
    [file.studentName, file.company, file.reference].some((text) => text.toLowerCase().includes(wanted)));

  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={() => setOpen({ kind: "file" })}><Plus size={16} aria-hidden /> Nouveau dossier</button>
        {data.files.length > 0 && (
          <label className="search">
            Rechercher
            <input type="search" placeholder="Élève, entreprise, dossier" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
        )}
      </div>
      {shown.length === 0 && <p className="empty">Aucun dossier.</p>}
      {shown.map((file) => {
        const payments = rows.filter((row) => row.fileId === file.id);
        const late = payments.filter((row) => row.state === "late").length;
        return (
          <details key={file.id} className="card opco-file">
            <summary>
              <strong>{file.studentName}</strong>
              <span>{data.opcos.find((opco) => opco.id === file.opcoId)?.name}{file.company && `, ${file.company}`}</span>
              {late > 0 && <span className="opco-state late">{late} en retard</span>}
              <span className="amount">{euros(total(payments.filter((row) => row.paidOn)))} payés sur {euros(total(payments))}</span>
            </summary>
            <p className="hint">
              {file.reference && `Dossier ${file.reference}. `}Contrat du {formatDate(file.startsOn)} au {formatDate(file.endsOn)},{" "}
              {euros(file.annualAmount)} par an.{file.remindersPaused && " Relances suspendues."}
            </p>
            {file.note && <p className="opco-note">{file.note}</p>}
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th scope="col">Échéance</th><th scope="col">À facturer le</th><th scope="col" className="amount">Montant</th><th scope="col">État</th></tr>
                </thead>
                <tbody>
                  {payments.map((row) => (
                    <tr key={row.id}>
                      <th scope="row"><button className="link opco-label" onClick={() => setOpen({ kind: "payment", file, payment: row })}>{row.label}</button></th>
                      <td>{formatDate(row.dueOn)}</td>
                      <td className="amount">{euros(row.amount)}</td>
                      <td><StateBadge row={row} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="actions">
              <button
                onClick={() => setOpen({
                  kind: "payment", file,
                  payment: { fileId: file.id, label: "", amount: 0, dueOn: today(), invoicedOn: null, invoiceNumber: "", paidOn: null },
                })}
              >
                <Plus size={16} aria-hidden /> Ajouter une échéance
              </button>
              <button onClick={() => setOpen({ kind: "file", file })}><Pencil size={16} aria-hidden /> Modifier le dossier</button>
              <button className="danger" onClick={() => setOpen({ kind: "delete", file })}><Trash2 size={16} aria-hidden /> Supprimer</button>
            </div>
          </details>
        );
      })}
      {open?.kind === "file" && <FileDialog file={open.file} opcos={data.opcos} onClose={close} onSaved={saved} />}
      {open?.kind === "payment" && (
        <PaymentDialog payment={open.payment} studentName={open.file.studentName} onClose={close} onSaved={saved} />
      )}
      {open?.kind === "delete" && (
        <DeleteDialog
          title={`Supprimer le dossier de ${open.file.studentName}`}
          ready
          retype={rows.some((row) => row.fileId === open.file.id && row.invoicedOn) ? open.file.studentName : undefined}
          onClose={close}
          onDelete={async () => {
            await api.deleteFile(open.file.id);
            saved("Dossier supprimé.");
          }}
        >
          <p>Le dossier et toutes ses échéances seront perdus, factures et paiements notés compris. Le compte de l'élève et ses notes restent.</p>
        </DeleteDialog>
      )}
    </>
  );
}
