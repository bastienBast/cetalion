import { Download } from "lucide-react";
import { Dialog } from "../lib/Dialog";
import type { Credentials } from "./accountsApi";
import { downloadSheet } from "./spreadsheet";

export function CredentialsDialog({ credentials, onClose }: { credentials: Credentials[]; onClose(): void }) {
  const rows = credentials.map((item) => [item.fullName, item.login, item.password]);
  return (
    <Dialog title={credentials.length > 1 ? "Mots de passe provisoires" : "Mot de passe provisoire"} onClose={onClose}>
      <p>Note-les maintenant : ils ne seront plus affichés. Chaque personne choisira le sien à sa première connexion.</p>
      <div className="table-scroll short">
        <table>
          <thead><tr><th scope="col">Nom</th><th scope="col">Identifiant</th><th scope="col">Mot de passe</th></tr></thead>
          <tbody>
            {credentials.map((item) => (
              <tr key={item.login}><td>{item.fullName}</td><td>{item.login}</td><td><code>{item.password}</code></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button
          onClick={() =>
            void downloadSheet("Mots_de_passe_provisoires.xlsx", "Comptes", [["Nom", "Identifiant", "Mot de passe"], ...rows])
          }
        >
          <Download size={16} aria-hidden /> Télécharger en Excel
        </button>
        <button className="primary" onClick={onClose}>J'ai noté</button>
      </div>
    </Dialog>
  );
}
