import { Pencil } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatGrade, formatScore, weightedAverage } from "../lib/averages";
import { formatDate } from "../lib/dates";
import { type GradeValue, parseGrade, parsePastedColumn } from "../lib/gradeInput";
import { matches } from "../lib/search";
import type { Assessment, Gradebook, StoredGrade } from "./gradesApi";

type Status = "saved" | "editing" | "saving" | "invalid" | "failed";
/** « before » garde la note remplacée par une absence ou une dispense, pour la remettre si la case a été cochée par erreur. */
type Cell = { text: string; saved: GradeValue; status: Status; message?: string; before?: GradeValue };
type Cells = Record<string, Cell>;

const NO_GRADE: GradeValue = { score: null, absent: false, exempt: false };
const EMPTY: Cell = { text: "", saved: NO_GRADE, status: "saved" };
const keyOf = (assessmentId: string, studentId: string) => `${assessmentId}:${studentId}`;
const textOf = (value: GradeValue) => (value.exempt ? "Disp." : value.absent ? "Abs" : formatGrade(value.score));
const same = (a: GradeValue, b: GradeValue) => a.score === b.score && a.absent === b.absent && a.exempt === b.exempt;
type Mark = "absent" | "exempt";
const isMarked = (value: GradeValue) => value.absent || value.exempt;
const markOf = (cell: Cell): Mark | null => {
  const parsed = parseGrade(cell.text, Infinity);
  if (!parsed.ok) return null;
  return parsed.value.absent ? "absent" : parsed.value.exempt ? "exempt" : null;
};

type CellProps = {
  cell: Cell;
  label: string;
  absentLabel: string;
  exemptLabel: string;
  row: number;
  column: number;
  onType(row: number, column: number, text: string): void;
  onCommit(row: number, column: number): void;
  onMark(row: number, column: number, mark: Mark, checked: boolean): void;
  onKey(event: KeyboardEvent<HTMLInputElement>, row: number, column: number): void;
  onPaste(event: ClipboardEvent<HTMLInputElement>, row: number, column: number): void;
};

// Mémorisée : une grande classe compte plus de mille cellules.
const GradeCell = memo(function GradeCell({
  cell, label, absentLabel, exemptLabel, row, column, onType, onCommit, onMark, onKey, onPaste,
}: CellProps) {
  const messageId = `erreur-${row}-${column}`;
  const mark = markOf(cell);
  // Sans perdre le focus au clic : une saisie en cours ne part pas juste avant. Au clavier, « abs » et « disp » suffisent.
  const checkbox = (own: Mark, text: string, title: string, name: string) => (
    <label title={title} onMouseDown={(event) => event.preventDefault()}>
      <input
        type="checkbox"
        aria-label={name}
        tabIndex={-1}
        checked={mark === own}
        onChange={(event) => onMark(row, column, own, event.target.checked)}
      />
      {text}
    </label>
  );
  return (
    <td className={`cell ${cell.status}`}>
      <input
        aria-label={label}
        aria-invalid={cell.status === "invalid" || undefined}
        aria-describedby={cell.message ? messageId : undefined}
        data-row={row}
        data-column={column}
        inputMode="decimal"
        autoComplete="off"
        value={cell.text}
        onChange={(event) => onType(row, column, event.target.value)}
        onBlur={() => onCommit(row, column)}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => onKey(event, row, column)}
        onPaste={(event) => onPaste(event, row, column)}
      />
      <span className="marks">
        {checkbox("absent", "Abs.", "Absent à cet examen", absentLabel)}
        {checkbox("exempt", "Disp.", "Dispensé de cet examen", exemptLabel)}
      </span>
      {cell.message && <span id={messageId} className="cell-message">{cell.message}</span>}
    </td>
  );
});

type Props = {
  gradebook: Gradebook;
  /** Nom ou identifiant cherché : seules les lignes des étudiants trouvés s'affichent. */
  search?: string;
  onSave(changes: StoredGrade[]): Promise<void>;
  onEdit(assessment: Assessment): void;
  onTogglePublished(assessment: Assessment): void;
  onDirtyChange(dirty: boolean): void;
};

export function GradeGrid({ gradebook, search = "", onSave, onEdit, onTogglePublished, onDirtyChange }: Props) {
  const { assessments, grades } = gradebook;
  const [cells, setCells] = useState<Cells>({});
  const filtered = search.trim() !== "";
  // Une saisie en cours, refusée ou non enregistrée reste visible même si l'étudiant ne correspond pas.
  const students = useMemo(
    () =>
      filtered
        ? gradebook.students.filter(
            (student) =>
              matches(search, student.fullName, student.login) ||
              assessments.some((assessment) => (cells[keyOf(assessment.id, student.id)] ?? EMPTY).status !== "saved"),
          )
        : gradebook.students,
    // Sans recherche, la liste ne dépend pas des notes : les cellules mémorisées ne sont pas redessinées à chaque frappe.
    [gradebook.students, assessments, filtered, search, filtered ? cells : null],
  );
  const [pasteError, setPasteError] = useState("");
  const table = useRef<HTMLTableElement>(null);
  const current = useRef<Cells>(cells);

  const update = useCallback((changes: Cells) => {
    current.current = { ...current.current, ...changes };
    setCells(current.current);
  }, []);

  // À chaque chargement, on reprend les notes de la base sans perdre une saisie en cours.
  useEffect(() => {
    const next: Cells = {};
    for (const grade of grades) {
      const saved = { score: grade.score, absent: grade.absent, exempt: grade.exempt };
      next[keyOf(grade.assessmentId, grade.studentId)] = { text: textOf(saved), saved, status: "saved" };
    }
    for (const [key, cell] of Object.entries(current.current)) if (cell.status !== "saved") next[key] = cell;
    current.current = next;
    setCells(next);
  }, [grades]);

  const dirty = useMemo(() => Object.values(cells).some((cell) => cell.status !== "saved"), [cells]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const save = useCallback(
    async (changes: StoredGrade[]) => {
      const sent: Cells = {};
      for (const change of changes) {
        const key = keyOf(change.assessmentId, change.studentId);
        const cell = current.current[key] ?? EMPTY;
        const before = isMarked(change) && !isMarked(cell.saved) ? cell.saved : cell.before;
        sent[key] = { ...cell, text: textOf(change), status: "saving", message: undefined, before };
      }
      update(sent);
      let failed = false;
      try {
        await onSave(changes);
      } catch {
        failed = true;
      }
      const result: Cells = {};
      for (const change of changes) {
        const key = keyOf(change.assessmentId, change.studentId);
        const value = { score: change.score, absent: change.absent, exempt: change.exempt };
        const now = current.current[key];
        if (now === sent[key]) result[key] = failed ? { ...now, status: "failed" } : { ...now, saved: value, status: "saved" };
        // La cellule a changé pendant l'envoi : sa nouvelle valeur suivra son propre chemin.
        else if (!failed) result[key] = { ...now, saved: value };
      }
      update(result);
    },
    [onSave, update],
  );

  const focus = useCallback((row: number, column: number) => {
    table.current?.querySelector<HTMLInputElement>(`input[data-row="${row}"][data-column="${column}"]`)?.focus();
  }, []);

  const type = useCallback(
    (row: number, column: number, text: string) => {
      const key = keyOf(assessments[column].id, students[row].id);
      setPasteError("");
      update({ [key]: { ...(current.current[key] ?? EMPTY), text, status: "editing", message: undefined } });
    },
    [assessments, students, update],
  );

  /** Renvoie false si la valeur est invalide. */
  const commit = useCallback(
    (row: number, column: number): boolean => {
      const assessment = assessments[column];
      const key = keyOf(assessment.id, students[row].id);
      const cell = current.current[key];
      if (!cell || (cell.status !== "editing" && cell.status !== "invalid")) return true;
      const parsed = parseGrade(cell.text, assessment.maxScore);
      if (!parsed.ok) {
        update({ [key]: { ...cell, status: "invalid", message: parsed.message } });
        return false;
      }
      if (same(parsed.value, cell.saved)) {
        update({ [key]: { ...cell, text: textOf(cell.saved), status: "saved", message: undefined } });
      } else {
        void save([{ assessmentId: assessment.id, studentId: students[row].id, ...parsed.value }]);
      }
      return true;
    },
    [assessments, students, save, update],
  );

  const setMark = useCallback(
    (row: number, column: number, mark: Mark, checked: boolean) => {
      const ids = { assessmentId: assessments[column].id, studentId: students[row].id };
      const before = current.current[keyOf(ids.assessmentId, ids.studentId)]?.before ?? NO_GRADE;
      void save([{ ...ids, ...(checked ? { ...NO_GRADE, [mark]: true } : before) }]);
    },
    [assessments, students, save],
  );

  const onKey = useCallback(
    (event: KeyboardEvent<HTMLInputElement>, row: number, column: number) => {
      if (event.key === "Enter" || event.key === "ArrowDown") {
        event.preventDefault();
        if (commit(row, column)) focus(row + 1, column);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (commit(row, column)) focus(row - 1, column);
      } else if (event.key === "Escape") {
        const key = keyOf(assessments[column].id, students[row].id);
        const cell = current.current[key];
        if (cell && cell.status !== "saving") update({ [key]: { ...cell, text: textOf(cell.saved), status: "saved", message: undefined } });
      }
    },
    [assessments, students, commit, focus, update],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLInputElement>, row: number, column: number) => {
      const text = event.clipboardData.getData("text");
      if (!/[\r\n\t]/.test(text.trim())) return;
      event.preventDefault();
      // Une colonne d'Excel suit la liste complète : la coller sur une liste filtrée donnerait des notes aux mauvais étudiants.
      if (filtered) return setPasteError("Rien n'a été collé. Efface la recherche avant de coller une colonne.");
      const assessment = assessments[column];
      const parsed = parsePastedColumn(text, students.length - row, assessment.maxScore);
      if (!parsed.ok) return setPasteError(`Rien n'a été collé. ${parsed.message}`);
      setPasteError("");
      const changes = parsed.value
        .map((value, index) => ({ assessmentId: assessment.id, studentId: students[row + index].id, ...value }))
        // Une ligne vide dans Excel laisse la note existante en place.
        .filter((change) => change.score !== null || change.absent || change.exempt);
      if (changes.length > 0) void save(changes);
    },
    [assessments, students, filtered, save],
  );

  const failedChanges = useMemo(() => {
    const changes: StoredGrade[] = [];
    for (const assessment of assessments) {
      for (const student of students) {
        const cell = cells[keyOf(assessment.id, student.id)];
        if (cell?.status !== "failed") continue;
        const parsed = parseGrade(cell.text, assessment.maxScore);
        if (parsed.ok) changes.push({ assessmentId: assessment.id, studentId: student.id, ...parsed.value });
      }
    }
    return changes;
  }, [assessments, students, cells]);

  const averageOf = (studentId: string) =>
    weightedAverage(
      assessments.map((assessment) => {
        const cell = cells[keyOf(assessment.id, studentId)] ?? EMPTY;
        const parsed = parseGrade(cell.text, assessment.maxScore);
        return {
          ...(parsed.ok ? parsed.value : cell.saved),
          maxScore: assessment.maxScore,
          coefficient: assessment.coefficient,
        };
      }),
    );

  return (
    <>
      {pasteError && <p className="error" role="alert">{pasteError}</p>}
      {failedChanges.length > 0 && (
        <p className="error" role="alert">
          {failedChanges.length === 1 ? "1 note non enregistrée." : `${failedChanges.length} notes non enregistrées.`}{" "}
          <button onClick={() => void save(failedChanges)}>Réessayer</button>
        </p>
      )}
      {students.length === 0 && <p className="empty" role="status">Aucun étudiant ne correspond à ta recherche.</p>}
      <div className="table-scroll" hidden={students.length === 0}>
        <table className="grid" ref={table}>
          <thead>
            <tr>
              <th scope="col">Étudiant</th>
              {assessments.map((assessment) => (
                <th scope="col" key={assessment.id}>
                  <button className="link" onClick={() => onEdit(assessment)} aria-label={`Modifier ${assessment.title}`}>
                    {assessment.title} <Pencil size={12} aria-hidden />
                  </button>
                  <small>
                    {formatDate(assessment.heldOn)} · sur {formatGrade(assessment.maxScore)} · coef.{" "}
                    {formatGrade(assessment.coefficient)}
                  </small>
                  <button
                    className={assessment.publishedAt ? "pill on" : "pill"}
                    aria-pressed={assessment.publishedAt !== null}
                    aria-label={`${assessment.title} : ${assessment.publishedAt ? "masquer aux étudiants" : "publier aux étudiants"}`}
                    onClick={() => onTogglePublished(assessment)}
                  >
                    {assessment.publishedAt ? "Publiée" : "Publier"}
                  </button>
                </th>
              ))}
              <th scope="col">Moyenne</th>
            </tr>
          </thead>
          <tbody>
            {students.map((student, row) => (
              <tr key={student.id}>
                <th scope="row">{student.fullName}<small>{student.login}</small></th>
                {assessments.map((assessment, column) => (
                  <GradeCell
                    key={assessment.id}
                    cell={cells[keyOf(assessment.id, student.id)] ?? EMPTY}
                    label={`${student.fullName}, ${assessment.title}`}
                    absentLabel={`${student.fullName} absent à ${assessment.title}`}
                    exemptLabel={`${student.fullName} dispensé de ${assessment.title}`}
                    row={row}
                    column={column}
                    onType={type}
                    onCommit={commit}
                    onMark={setMark}
                    onKey={onKey}
                    onPaste={onPaste}
                  />
                ))}
                <td className="average">{formatScore(averageOf(student.id))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
