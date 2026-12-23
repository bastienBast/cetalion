import { parseGrade } from "./gradeInput";

/** Une note telle qu'elle figure dans le fichier Excel exporté. */
export type ExportRow = {
  className: string;
  /** Absente des fichiers de l'ancienne application. */
  session?: string;
  login: string;
  fullName: string;
  semester: number;
  subject: string;
  subjectCoefficient: number;
  score: number | null;
  absent: boolean;
  exempt: boolean;
  maxScore: number;
  heldOn: string;
  comment: string;
  /** Absents des fichiers de l'ancienne application. */
  title: string | null;
  assessmentCoefficient: number;
};

/** La classe actuelle, ou null si l'étudiant n'en a plus. */
export type ImportedStudent = { login: string; fullName: string; className: string | null; session?: string };
export type ImportedCourse = { className: string; session?: string; subject: string; coefficient: number };
export type ImportedAssessment = {
  importKey: string;
  className: string;
  session?: string;
  subject: string;
  semester: number;
  title: string;
  coefficient: number;
  maxScore: number;
  heldOn: string;
  grades: { login: string; score: number | null; absent: boolean; exempt: boolean; comment: string }[];
};
export type ImportError = { line: number; message: string };
export type ImportContent = {
  students: ImportedStudent[];
  courses: ImportedCourse[];
  rows: ExportRow[];
  errors: ImportError[];
};

// Les dix premières colonnes sont celles de l'ancienne application. Les trois dernières suivent un étudiant
// qui change de classe : « Classe » et « Session » disent où la note a été obtenue.
const COLUMNS = [
  "Classe",
  "Identifiant",
  "Nom",
  "Semestre",
  "Matière",
  "Coef.",
  "Note",
  "Barème",
  "Date",
  "Commentaire",
  "Évaluation",
  "Coef. évaluation",
  "Session",
  "Classe actuelle",
  "Session actuelle",
] as const;
type Column = (typeof COLUMNS)[number];

class LineError extends Error {}

const normalize = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
const classKey = (className: string | null, session?: string) => `${normalize(className ?? "")}|${normalize(session ?? "")}`;

function asText(cell: unknown): string {
  return cell === null || cell === undefined ? "" : String(cell).trim();
}

function asPositive(text: string, fallback: number, label: string): number {
  if (text === "") return fallback;
  const value = Number(text.replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) throw new LineError(`${label} doit être un nombre positif.`);
  return value;
}

function asDate(cell: unknown): string {
  const text = cell instanceof Date ? cell.toISOString().slice(0, 10) : asText(cell);
  const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = french ? `${french[3]}-${french[2].padStart(2, "0")}-${french[1].padStart(2, "0")}` : text.slice(0, 10);
  const date = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new LineError("La date de l'évaluation est absente ou illisible.");
  }
  return iso;
}

function asSemester(text: string): number {
  const match = /^(?:semestre\s*)?([1-4])$/i.exec(text);
  if (!match) throw new LineError("Le semestre doit être compris entre 1 et 4.");
  return Number(match[1]);
}

export function readExportRows(sheet: unknown[][]): ImportContent {
  const content: ImportContent = { students: [], courses: [], rows: [], errors: [] };
  const header = (sheet[0] ?? []).map((cell) => normalize(asText(cell)));
  const position = (column: Column) => header.indexOf(normalize(column));
  if (["Classe", "Identifiant", "Nom"].some((column) => position(column as Column) === -1)) {
    content.errors.push({ line: 1, message: "Le fichier doit contenir les colonnes Classe, Identifiant et Nom." });
    return content;
  }

  const hasCurrentClass = position("Classe actuelle") !== -1;
  const students = new Map<string, ImportedStudent>();
  const courses = new Map<string, ImportedCourse>();

  for (const [index, cells] of sheet.entries()) {
    if (index === 0 || cells.every((cell) => asText(cell) === "")) continue;
    const text = (column: Column) => asText(cells[position(column)]);
    try {
      const [className, login, fullName] = [text("Classe"), text("Identifiant"), text("Nom")];
      if (!className || !login || !fullName) throw new LineError("La classe, l'identifiant et le nom sont obligatoires.");
      if (!/^[A-Za-z0-9._-]{2,40}$/.test(login)) {
        throw new LineError("L'identifiant doit avoir 2 à 40 lettres ou chiffres, sans espace ni accent.");
      }

      const session = text("Session") || undefined;
      const current = hasCurrentClass
        ? { className: text("Classe actuelle") || null, session: text("Session actuelle") || undefined }
        : { className, session };
      const student = students.get(login.toLowerCase()) ?? { login, fullName, ...current };
      if (normalize(student.fullName) !== normalize(fullName)) {
        throw new LineError(`L'identifiant ${login} est utilisé pour deux noms différents.`);
      }
      if (classKey(student.className, student.session) !== classKey(current.className, current.session)) {
        throw new LineError(
          hasCurrentClass
            ? `L'étudiant ${login} a deux classes actuelles différentes.`
            : `L'étudiant ${login} apparaît dans deux classes. Ajoute une colonne « Classe actuelle » avec sa classe d'aujourd'hui.`,
        );
      }

      const subject = text("Matière");
      let course: ImportedCourse | undefined;
      let row: ExportRow | undefined;
      if (subject) {
        const coefficient = asPositive(text("Coef."), 1, "Le coefficient");
        course = courses.get(`${classKey(className, session)}|${normalize(subject)}`) ?? {
          className,
          session,
          subject,
          coefficient,
        };
        if (course.coefficient !== coefficient) {
          throw new LineError(`La matière ${subject} a deux coefficients différents dans cette classe.`);
        }
        const maxScore = asPositive(text("Barème"), 20, "Le barème");
        const grade = parseGrade(text("Note"), maxScore);
        if (!grade.ok) throw new LineError(grade.message);
        if (grade.value.absent || grade.value.exempt || grade.value.score !== null) {
          row = {
            ...grade.value,
            className: course.className,
            session,
            login: student.login,
            fullName: student.fullName,
            subject: course.subject,
            subjectCoefficient: coefficient,
            semester: asSemester(text("Semestre")),
            maxScore,
            heldOn: asDate(cells[position("Date")]),
            comment: text("Commentaire"),
            title: text("Évaluation") || null,
            assessmentCoefficient: asPositive(text("Coef. évaluation"), 1, "Le coefficient de l'évaluation"),
          };
        }
      }

      students.set(login.toLowerCase(), student);
      if (course) courses.set(`${classKey(className, session)}|${normalize(subject)}`, course);
      if (row) content.rows.push(row);
    } catch (error) {
      if (!(error instanceof LineError)) throw error;
      content.errors.push({ line: index + 1, message: error.message });
    }
  }

  content.students = [...students.values()];
  content.courses = [...courses.values()];
  return content;
}

/**
 * L'ancienne application ne connaissait pas les évaluations : on regroupe les notes de même
 * classe, matière, semestre, date et barème. Un étudiant noté deux fois ouvre une autre évaluation.
 */
export function groupAssessments(rows: ExportRow[]): ImportedAssessment[] {
  const assessments = new Map<string, ImportedAssessment>();
  for (const row of rows) {
    const base = [row.className, row.subject, row.semester, row.heldOn, row.maxScore, row.title ?? ""]
      .map((part) => normalize(String(part)))
      .join("|");
    for (let rank = 1; ; rank += 1) {
      const importKey = `${base}|${rank}`;
      // La base ajoute elle-même la session à cette clé.
      const mapKey = `${normalize(row.session ?? "")}|${importKey}`;
      let assessment = assessments.get(mapKey);
      if (!assessment) {
        const [year, month, day] = row.heldOn.split("-");
        const title = row.title ?? `Évaluation du ${day}/${month}/${year}`;
        assessment = {
          importKey,
          className: row.className,
          session: row.session,
          subject: row.subject,
          semester: row.semester,
          title: rank === 1 ? title : `${title} (${rank})`,
          coefficient: row.assessmentCoefficient,
          maxScore: row.maxScore,
          heldOn: row.heldOn,
          grades: [],
        };
        assessments.set(mapKey, assessment);
      }
      if (assessment.grades.some((grade) => grade.login === row.login)) continue;
      assessment.grades.push({
        login: row.login,
        score: row.score,
        absent: row.absent,
        exempt: row.exempt,
        comment: row.comment,
      });
      break;
    }
  }
  return [...assessments.values()];
}

export type ExportCell = string | number | null;

/** « students » donne la classe actuelle de chacun. Ceux qui n'ont pas de note reçoivent une ligne à eux. */
export function buildExportRows(rows: ExportRow[], students: ImportedStudent[]): ExportCell[][] {
  const byLogin = new Map(students.map((student) => [student.login, student]));
  const graded = new Set(rows.map((row) => row.login));
  const currentClass = (login: string) => {
    const student = byLogin.get(login);
    return [student?.className ?? null, student?.session ?? null];
  };
  return [
    [...COLUMNS],
    ...rows.map((row) => [
      row.className,
      row.login,
      row.fullName,
      `Semestre ${row.semester}`,
      row.subject,
      row.subjectCoefficient,
      row.exempt ? "Dispensé" : row.absent ? "Absent" : row.score,
      row.maxScore,
      row.heldOn,
      row.comment,
      row.title,
      row.assessmentCoefficient,
      row.session ?? null,
      ...currentClass(row.login),
    ]),
    ...students
      .filter((student) => student.className !== null && !graded.has(student.login))
      .map((student) => [
        student.className,
        student.login,
        student.fullName,
        ...COLUMNS.slice(3, 12).map(() => null),
        student.session ?? null,
        ...currentClass(student.login),
      ]),
  ];
}
