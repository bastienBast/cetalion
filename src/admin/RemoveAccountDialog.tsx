import { useCallback } from "react";
import { useLoad } from "../lib/useLoad";
import * as api from "./accountsApi";
import { DeleteDialog, listCounts } from "./DeleteDialog";

type Props = { account: api.Account; onClose(): void; onRemoved(outcome: "deleted" | "closed"): void };

/** Un compte vide est effacé. Pour les autres, on choisit entre la fermeture, réversible, et l'effacement. */
export function RemoveAccountDialog({ account, onClose, onRemoved }: Props) {
  const { data: usage, error } = useLoad(useCallback(() => api.loadUsage(account.id), [account.id]));
  const used = usage !== null && Object.values(usage).some((count) => count > 0);
  const lost =
    usage &&
    listCounts(usage, {
      grades: ["note", "notes"],
      reports: ["bulletin", "bulletins"],
      appreciations: ["appréciation", "appréciations"],
      attendance: ["présence signée ou absence", "présences signées ou absences"],
    });
  const orphaned =
    usage &&
    listCounts(usage, { courses: ["matière", "matières"], lessons: ["séance au planning", "séances au planning"] });

  return (
    <DeleteDialog
      title={`Supprimer le compte de ${account.fullName}`}
      ready={usage !== null}
      retype={used ? account.login : undefined}
      onClose={onClose}
      onDelete={async () => {
        // Pour un compte vide, le serveur recompte : une note ajoutée entre-temps ferme le compte au lieu de l'effacer.
        if (!used) return onRemoved(await api.removeAccount(account.id));
        await api.eraseAccount(account.id);
        onRemoved("deleted");
      }}
      alternative={
        used && !account.closed
          ? { label: "Fermer le compte", run: async () => onRemoved(await api.removeAccount(account.id)) }
          : undefined
      }
    >
      {error && <p className="error" role="alert">{error}</p>}
      {!usage && !error && <p role="status">Chargement…</p>}
      {usage && !used && (
        <p>Rien n'est rattaché à ce compte. Il sera supprimé définitivement et l'identifiant {account.login} sera libre.</p>
      )}
      {usage && used && (
        <>
          {!account.closed && (
            <p>
              <strong>Fermer</strong> : la personne ne peut plus se connecter
              {account.roles.includes("student") && " et quitte sa classe"}, tout le reste est conservé. Tu peux rouvrir le
              compte à tout moment.
            </p>
          )}
          <p>
            <strong>Supprimer définitivement</strong> : c'est irréversible.
            {lost && ` Sera perdu : ${lost}. Exporte d'abord les notes si tu veux en garder une copie.`}
            {orphaned && ` Resteront sans formateur : ${orphaned}.`}
            {usage.entries > 0 && " Les notes saisies par cette personne restent."}
          </p>
        </>
      )}
    </DeleteDialog>
  );
}
