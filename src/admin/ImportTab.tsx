import { Download } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { today } from "../lib/dates";
import { buildExportRows, groupAssessments, type ImportContent, readExportRows } from "../lib/legacyExport";
import { errorMessage } from "../lib/supabase";
import { type Credentials, createAccounts, listAccounts } from "./accountsApi";
import { CredentialsDialog } from "./CredentialsDialog";
import { importGrades, loadExport } from "./importApi";
import { downloadSheet, readSheet } from "./spreadsheet";

type Preview = { content: ImportContent; newLogins: Set<string> };
const count = (value: number, one: string, many: string) => `${value} ${value > 1 ? many : one}`;

export function ImportTab() {
  const [session, setSession] = useState("2024/2026");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [credentials, setCredentials] = useState<Credentials[]>([]);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState("");
  const [message, setMessage] = useState("");

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setPreview(null);
    setMessage("");
    setResult("");
    let rows: unknown[][];
    try {
      rows = await readSheet(file);
    } catch {
      setMessage("Ce fichier n'a pas pu être lu. Choisis un fichier Excel au format .xlsx.");
      return;
    } finally {
      input.value = "";
    }
    try {
      const content = readExportRows(rows);
      const known = new Set((await listAccounts()).map((account) => account.login.toLowerCase()));
      const newLogins = new Set(content.students.map((item) => item.login).filter((item) => !known.has(item.toLowerCase())));
      setPreview({ content, newLogins });
    } catch (error) {
      setMessage(errorMessage(error));
    }
  }

  async function confirm({ content, newLogins }: Preview) {
    if (!session.trim()) return setMessage("Indique la session, par exemple 2024/2026.");
    setMessage("");
    setProgress("Import en cours…");
    try {
      const newStudents = content.students.filter((student) => newLogins.has(student.login));
      if (newStudents.length > 0) {
        const { created, failed } = await createAccounts(
          newStudents.map(({ login, fullName }) => ({ login, fullName, roles: ["student"] })),
          (done) => setProgress(`Création des comptes : ${done} sur ${newStudents.length}…`),
        );
        setCredentials(created);
        if (failed.length > 0) {
          setPreview(null);
          setMessage(
            `Aucune note n'a été importée. ${failed[0].login} : ${failed[0].message} ` +
              "Les comptes déjà créés sont conservés : choisis de nouveau le fichier pour reprendre.",
          );
          return;
        }
      }
      setProgress("Enregistrement des notes…");
      const added = await importGrades({
        session: session.trim(),
        students: content.students,
        courses: content.courses,
        assessments: groupAssessments(content.rows),
      });
      setPreview(null);
      setResult(
        `Import terminé : ${count(added.grades, "note ajoutée", "notes ajoutées")} dans ` +
          `${count(added.assessments, "nouvelle évaluation", "nouvelles évaluations")}. ` +
          "Attribue un formateur à chaque matière, puis publie les évaluations pour que les étudiants les voient.",
      );
    } catch (error) {
      setPreview(null);
      setMessage(`Aucune note n'a été importée. ${errorMessage(error)}`);
    } finally {
      setProgress("");
    }
  }

  async function exportAll() {
    setMessage("");
    setProgress("Préparation du fichier…");
    try {
      const { rows, students } = await loadExport();
      await downloadSheet(`Notes_Cetalion_${today()}.xlsx`, "Notes", buildExportRows(rows, students));
    } catch (error) {
      setMessage(errorMessage(error));
    }
    setProgress("");
  }

  return (
    <>
      <section className="card">
        <h2>Importer</h2>
        <p>
          Choisis le fichier « Exporter toutes les notes » de l'ancienne application, ou une simple liste avec les colonnes
          Classe, Identifiant et Nom. Un fichier exporté d'ici convient aussi. Rien n'est enregistré avant ta confirmation.
        </p>
        <div className="inline">
          <label>
            Session, si le fichier ne l'indique pas
            <input value={session} onChange={(event) => setSession(event.target.value)} />
          </label>
          <label>
            Fichier Excel (.xlsx)
            <input type="file" accept=".xlsx" onChange={(event) => void choose(event)} disabled={progress !== ""} />
          </label>
        </div>
        {preview && preview.content.errors.length > 0 && (
          <div className="error">
            <p>Corrige ces lignes dans Excel, puis choisis de nouveau le fichier :</p>
            <ul>
              {preview.content.errors.slice(0, 20).map((item) => (
                <li key={item.line}>Ligne {item.line} : {item.message}</li>
              ))}
            </ul>
            {preview.content.errors.length > 20 && <p>… et {preview.content.errors.length - 20} autres lignes.</p>}
          </div>
        )}
        {preview && preview.content.errors.length === 0 && (
          <div className="preview">
            <p>
              Le fichier contient {count(preview.content.students.length, "étudiant", "étudiants")}, dont{" "}
              {count(preview.newLogins.size, "nouveau compte", "nouveaux comptes")} à créer,{" "}
              {count(preview.content.courses.length, "matière", "matières")} et{" "}
              {count(preview.content.rows.length, "note", "notes")}.
            </p>
            <button className="primary" disabled={progress !== ""} onClick={() => void confirm(preview)}>Importer</button>
          </div>
        )}
        {progress && <p role="status">{progress}</p>}
        {result && <p className="success" role="status">{result}</p>}
        {message && <p className="error" role="alert">{message}</p>}
      </section>
      <section className="card">
        <h2>Exporter</h2>
        <p>Télécharge toutes les notes dans un fichier Excel, avec la classe où chacune a été obtenue et la classe actuelle de l'étudiant. Garde-le en lieu sûr : il contient des données personnelles.</p>
        <button disabled={progress !== ""} onClick={() => void exportAll()}>
          <Download size={16} aria-hidden /> Exporter toutes les notes
        </button>
      </section>
      {credentials.length > 0 && <CredentialsDialog credentials={credentials} onClose={() => setCredentials([])} />}
    </>
  );
}
