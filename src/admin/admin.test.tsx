import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import * as accounts from "./accountsApi";
import { AccountsTab } from "./AccountsTab";
import { ClassesTab } from "./ClassesTab";
import * as mails from "./mailsApi";
import * as imports from "./importApi";
import { ImportTab } from "./ImportTab";
import * as setup from "./setupApi";
import * as sheet from "./spreadsheet";

vi.mock("./setupApi");
vi.mock("./accountsApi");
vi.mock("./mailsApi");
vi.mock("./importApi");
vi.mock("./spreadsheet");

const HEADER = ["Classe", "Identifiant", "Nom", "Semestre", "Matière", "Coef.", "Note", "Barème", "Date", "Commentaire"];

beforeEach(() => {
  vi.mocked(setup.listClasses).mockResolvedValue([{ id: "c1", name: "BTS CG1", session: "2026/2028" }]);
  vi.mocked(setup.listSubjects).mockResolvedValue([{ id: "m1", name: "Droit" }]);
  vi.mocked(setup.listCourses).mockResolvedValue([
    { id: "k1", classId: "c1", subjectId: "m1", subject: "Droit", coefficient: 2, trainerId: null },
  ]);
  vi.mocked(accounts.listAccounts).mockResolvedValue([
    { id: "p1", login: "formateur1", fullName: "Camille Exemple", roles: ["trainer"], classId: null, closed: false },
    { id: "p2", login: "E101", fullName: "Étudiant Fictif", roles: ["student"], classId: "c1", closed: false },
  ]);
});

async function openClass() {
  render(<ClassesTab />);
  await userEvent.click(await screen.findByRole("button", { name: /BTS CG1/ }));
}

test("signale une matière sans formateur et permet d'en choisir un", async () => {
  await openClass();
  expect(await screen.findByText("Sans formateur")).toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Formateur de Droit"), "p1");
  expect(setup.updateCourse).toHaveBeenCalledWith("k1", { trainerId: "p1" });
});

test("refuse un coefficient nul et une matière déjà présente", async () => {
  await openClass();
  const form = await screen.findByRole("form", { name: "Ajouter une matière" });
  await userEvent.type(within(form).getByLabelText("Matière"), "Anglais");
  await userEvent.clear(within(form).getByLabelText("Coefficient"));
  await userEvent.type(within(form).getByLabelText("Coefficient"), "0{Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("coefficient");
  await userEvent.clear(within(form).getByLabelText("Coefficient"));
  await userEvent.type(within(form).getByLabelText("Coefficient"), "2");
  await userEvent.clear(within(form).getByLabelText("Matière"));
  await userEvent.type(within(form).getByLabelText("Matière"), " droit {Enter}");
  expect(await screen.findByRole("alert")).toHaveTextContent("existe déjà");
  expect(setup.addCourse).not.toHaveBeenCalled();
});

test("crée un compte et montre le mot de passe provisoire une seule fois", async () => {
  vi.mocked(accounts.createAccounts).mockResolvedValue({
    created: [{ login: "E102", fullName: "Nouvelle Personne", password: "provisoire12" }],
    failed: [],
  });
  render(<AccountsTab />);
  await userEvent.type(await screen.findByLabelText("Identifiant"), "E102");
  await userEvent.type(screen.getByLabelText("Nom complet"), "Nouvelle Personne");
  await userEvent.selectOptions(screen.getByLabelText("Classe"), "c1");
  await userEvent.click(screen.getByRole("button", { name: "Créer le compte" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("provisoire12");
  expect(accounts.createAccounts).toHaveBeenCalledWith([
    { login: "E102", fullName: "Nouvelle Personne", roles: ["student"], classId: "c1" },
  ]);
});

async function upload(rows: unknown[][]) {
  vi.mocked(sheet.readSheet).mockResolvedValue(rows);
  render(<ImportTab />);
  await userEvent.upload(await screen.findByLabelText(/Fichier Excel/), new File(["x"], "notes.xlsx"));
}

test("l'aperçu bloque un fichier qui contient des erreurs", async () => {
  await upload([HEADER, ["BTS CG1", "E101", "Étudiant Fictif", "Semestre 1", "Droit", 2, 25, 20, "2026-03-12", ""]]);
  expect(await screen.findByText(/Ligne 2/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Importer" })).not.toBeInTheDocument();
});

test("importe en ne créant que les comptes inconnus", async () => {
  vi.mocked(accounts.createAccounts).mockResolvedValue({
    created: [{ login: "E102", fullName: "Autre", password: "provisoire12" }],
    failed: [],
  });
  vi.mocked(imports.importGrades).mockResolvedValue({ assessments: 1, grades: 2 });
  await upload([
    HEADER,
    ["BTS CG1", "e101", "Étudiant Fictif", "Semestre 1", "Droit", 2, 12, 20, "2026-03-12", ""],
    ["BTS CG1", "E102", "Autre", "Semestre 1", "Droit", 2, 14, 20, "2026-03-12", ""],
  ]);
  expect(await screen.findByText(/1 nouveau compte/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Importer" }));
  await waitFor(() => expect(imports.importGrades).toHaveBeenCalled());
  expect(vi.mocked(accounts.createAccounts).mock.calls[0][0].map((a) => a.login)).toEqual(["E102"]);
  expect(await screen.findByText(/2 notes ajoutées/)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveTextContent("provisoire12");
});

test("n'importe aucune note si un compte n'a pas pu être créé, et montre les mots de passe créés", async () => {
  vi.mocked(accounts.createAccounts).mockResolvedValue({
    created: [{ login: "E102", fullName: "Autre", password: "provisoire12" }],
    failed: [{ login: "E103", message: "Le serveur n'a pas répondu. Réessaie." }],
  });
  await upload([["Classe", "Identifiant", "Nom"], ["BTS CG1", "E102", "Autre"], ["BTS CG1", "E103", "Encore"]]);
  await userEvent.click(await screen.findByRole("button", { name: "Importer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("E103");
  expect(screen.getByRole("dialog")).toHaveTextContent("provisoire12");
  expect(imports.importGrades).not.toHaveBeenCalled();
});

const NOTHING = { grades: 0, reports: 0, appreciations: 0, courses: 0, lessons: 0, entries: 0, attendance: 0 };

test("annonce la suppression définitive d'un compte vide", async () => {
  vi.mocked(accounts.loadUsage).mockResolvedValue(NOTHING);
  vi.mocked(accounts.removeAccount).mockResolvedValue("deleted");
  render(<AccountsTab />);
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer le compte de Étudiant Fictif" }));
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer définitivement" }));
  expect(accounts.removeAccount).toHaveBeenCalledWith("p2");
  expect(await screen.findByText("Le compte de Étudiant Fictif est supprimé.")).toBeInTheDocument();
});

test("ferme un compte qui a des notes, en disant ce qui est conservé", async () => {
  vi.mocked(accounts.loadUsage).mockResolvedValue({ ...NOTHING, grades: 6, reports: 1 });
  vi.mocked(accounts.removeAccount).mockResolvedValue("closed");
  render(<AccountsTab />);
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer le compte de Étudiant Fictif" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/6 notes, 1 bulletin\./)).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Fermer le compte" }));
  expect(await screen.findByText(/Le compte de Étudiant Fictif est fermé/)).toBeInTheDocument();
});

test("range les comptes fermés à part et permet de les rouvrir", async () => {
  vi.mocked(accounts.listAccounts).mockResolvedValue([
    { id: "p2", login: "E101", fullName: "Étudiant Fictif", roles: ["student"], classId: "c1", closed: false },
    { id: "p3", login: "E199", fullName: "Ancien Élève", roles: ["student"], classId: null, closed: true },
  ]);
  render(<AccountsTab />);
  await screen.findByText("Étudiant Fictif");
  expect(screen.queryByText("Ancien Élève")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Comptes fermés (1)" }));
  await userEvent.click(screen.getByRole("button", { name: "Rouvrir le compte de Ancien Élève" }));
  expect(accounts.reopenAccount).toHaveBeenCalledWith("p3");
});

test("signale une matière confiée à un compte fermé", async () => {
  vi.mocked(setup.listCourses).mockResolvedValue([
    { id: "k1", classId: "c1", subjectId: "m1", subject: "Droit", coefficient: 2, trainerId: "p1" },
  ]);
  vi.mocked(accounts.listAccounts).mockResolvedValue([
    { id: "p1", login: "formateur1", fullName: "Camille Exemple", roles: ["trainer"], classId: null, closed: true },
  ]);
  await openClass();
  expect(await screen.findByText("Compte fermé")).toBeInTheDocument();
});

test("efface un compte noté seulement après avoir recopié son identifiant", async () => {
  vi.mocked(accounts.loadUsage).mockResolvedValue({ ...NOTHING, grades: 6, reports: 1 });
  render(<AccountsTab />);
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer le compte de Étudiant Fictif" }));
  const dialog = await screen.findByRole("dialog");
  const button = within(dialog).getByRole("button", { name: "Supprimer définitivement" });
  await userEvent.type(await within(dialog).findByLabelText(/écris « E101 »/), "E10");
  expect(button).toBeDisabled();
  await userEvent.type(within(dialog).getByLabelText(/écris « E101 »/), "1");
  await userEvent.click(button);
  expect(accounts.eraseAccount).toHaveBeenCalledWith("p2");
  expect(await screen.findByText("Le compte de Étudiant Fictif est supprimé.")).toBeInTheDocument();
});

async function openEdit(name: string) {
  render(<AccountsTab />);
  await userEvent.click(await screen.findByRole("button", { name: `Modifier le compte de ${name}` }));
  const dialog = within(await screen.findByRole("dialog"));
  await waitFor(() => expect(dialog.getByLabelText("Adresse mail")).toBeEnabled());
  const fill = async (label: string, text: string) => {
    await userEvent.clear(dialog.getByLabelText(label));
    await userEvent.type(dialog.getByLabelText(label), text);
  };
  return { dialog, fill, save: () => userEvent.click(dialog.getByRole("button", { name: "Enregistrer" })) };
}

test("corrige le nom d'un compte sans toucher au reste", async () => {
  vi.clearAllMocks();
  vi.mocked(mails.loadEmail).mockResolvedValue("fictif@ecole.example");
  const { fill, save } = await openEdit("Étudiant Fictif");
  await fill("Nom complet", " Étudiant Corrigé ");
  await save();
  expect(accounts.updateProfile).toHaveBeenCalledWith("p2", { fullName: "Étudiant Corrigé", roles: ["student"] });
  expect(await screen.findByText("Le compte de Étudiant Corrigé (E101) est modifié.")).toBeInTheDocument();
  expect(accounts.changeLogin).not.toHaveBeenCalled();
  expect(accounts.moveStudent).not.toHaveBeenCalled();
  expect(mails.saveEmail).not.toHaveBeenCalled();
});

test("modifie l'identifiant et l'adresse d'un étudiant", async () => {
  vi.clearAllMocks();
  vi.mocked(mails.loadEmail).mockResolvedValue("");
  vi.mocked(accounts.changeLogin).mockResolvedValue(null);
  const { dialog, fill, save } = await openEdit("Étudiant Fictif");
  await fill("Identifiant", "E199");
  expect(dialog.getByText(/se connectera avec ce nouvel identifiant/)).toBeInTheDocument();
  await fill("Adresse mail", "nouvelle@ecole.example");
  await save();
  expect(accounts.changeLogin).toHaveBeenCalledWith("p2", "E199");
  expect(mails.saveEmail).toHaveBeenCalledWith("p2", "nouvelle@ecole.example");
  expect(accounts.updateProfile).not.toHaveBeenCalled();
});

test("ne modifie rien quand le nouvel identifiant est déjà pris", async () => {
  vi.clearAllMocks();
  vi.mocked(mails.loadEmail).mockResolvedValue("");
  vi.mocked(accounts.changeLogin).mockResolvedValue("Cet identifiant existe déjà.");
  const { dialog, fill, save } = await openEdit("Étudiant Fictif");
  await fill("Nom complet", "Autre Nom");
  await fill("Identifiant", "E102");
  await save();
  expect(await dialog.findByRole("alert")).toHaveTextContent("existe déjà");
  expect(accounts.updateProfile).not.toHaveBeenCalled();
});

test("change le rôle d'un formateur, sans proposer étudiant", async () => {
  vi.clearAllMocks();
  vi.mocked(mails.loadEmail).mockResolvedValue("");
  const { dialog, save } = await openEdit("Camille Exemple");
  expect(dialog.queryByLabelText("Classe")).not.toBeInTheDocument();
  expect(dialog.queryByRole("option", { name: "Étudiant" })).not.toBeInTheDocument();
  await userEvent.selectOptions(dialog.getByLabelText("Rôle"), "both");
  await save();
  expect(accounts.updateProfile).toHaveBeenCalledWith("p1", { fullName: "Camille Exemple", roles: ["admin", "trainer"] });
});

test("supprime une classe vide sans rien faire recopier", async () => {
  vi.mocked(setup.loadClassUsage).mockResolvedValue({ students: 0, courses: 0, assessments: 0, grades: 0, reports: 0, lessons: 0, attendance: 0 });
  await openClass();
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer la classe" }));
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer définitivement" }));
  expect(setup.deleteClass).toHaveBeenCalledWith("c1");
  expect(await screen.findByText("La classe BTS CG1 est supprimée.")).toBeInTheDocument();
});

test("modifie le nom et la session d'une classe", async () => {
  await openClass();
  await userEvent.click(await screen.findByRole("button", { name: "Modifier la classe" }));
  const dialog = await screen.findByRole("dialog");
  const name = within(dialog).getByLabelText("Nom de la classe");
  expect(name).toHaveValue("BTS CG1");
  await userEvent.clear(name);
  await userEvent.type(name, " BTS CG06 ");
  await userEvent.clear(within(dialog).getByLabelText("Session"));
  await userEvent.type(within(dialog).getByLabelText("Session"), "2027/2029");
  vi.mocked(setup.listClasses).mockResolvedValue([{ id: "c1", name: "BTS CG06", session: "2027/2029" }]);
  await userEvent.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
  expect(setup.saveClass).toHaveBeenCalledWith({ id: "c1", name: "BTS CG06", session: "2027/2029" });
  expect(await screen.findByText("La classe s'appelle maintenant BTS CG06 (2027/2029).")).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: /BTS CG06/ })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("refuse un nom de classe vide ou déjà pris pour la même session", async () => {
  vi.mocked(setup.saveClass).mockClear();
  vi.mocked(setup.listClasses).mockResolvedValue([
    { id: "c1", name: "BTS CG1", session: "2026/2028" },
    { id: "c2", name: "BTS GPME1", session: "2026/2028" },
  ]);
  await openClass();
  await userEvent.click(await screen.findByRole("button", { name: "Modifier la classe" }));
  const dialog = await screen.findByRole("dialog");
  const name = within(dialog).getByLabelText("Nom de la classe");
  await userEvent.clear(name);
  await userEvent.type(name, "  {Enter}");
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Indique le nom");
  await userEvent.type(name, "bts gpme1{Enter}");
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("porte déjà ce nom");
  expect(setup.saveClass).not.toHaveBeenCalled();
});

test("annonce ce que la suppression d'une classe fait perdre", async () => {
  vi.mocked(setup.loadClassUsage).mockResolvedValue({ students: 12, courses: 1, assessments: 2, grades: 24, reports: 0, lessons: 3, attendance: 0 });
  await openClass();
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer la classe" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/1 matière, 2 évaluations, 24 notes, 3 séances au planning/)).toBeInTheDocument();
  expect(dialog).toHaveTextContent("Les comptes de ses 12 étudiants restent, sans classe.");
  expect(within(dialog).getByRole("button", { name: "Supprimer définitivement" })).toBeDisabled();
});

test("ne propose de supprimer que les matières sans classe", async () => {
  vi.mocked(setup.listSubjects).mockResolvedValue([{ id: "m1", name: "Droit" }, { id: "m2", name: "Essai" }]);
  vi.mocked(setup.countSubjectLessons).mockResolvedValue(0);
  render(<ClassesTab />);
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer la matière Essai" }));
  expect(screen.queryByRole("button", { name: "Supprimer la matière Droit" })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer définitivement" }));
  expect(setup.deleteSubject).toHaveBeenCalledWith("m2");
});
