import { Pencil } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatGrade, formatScore, weightedAverage } from "../lib/averages";
import { formatDate } from "../lib/dates";
import { type GradeValue, parseGrade, parsePastedColumn } from "../lib/gradeInput";
import type { Assessment, Gradebook, StoredGrade } from "./gradesApi";

type Status = "saved" | "editing" | "saving" | "invalid" | "failed";
/** « before » garde la note remplacée par une dispense, pour la remettre si la case a été cochée par erreur. */
type Cell = { text: string; saved: GradeValue; status: Status; message?: string; before?: GradeValue };
type Cells = Record<string, Cell>;

const NO_GRADE: GradeValue = { score: null, absent: false, exempt: false };
const EMPTY: Cell = { text: "", saved: NO_GRADE, status: "saved" };
const keyOf = (assessmentId: string, studentId: string) => `${assessmentId}:${studentId}`;
const textOf = (value: GradeValue) => (value.exempt ? "Disp." : value.absent ? "Abs" : formatGrade(value.score));
const same = (a: GradeValue, b: GradeValue) => a.score === b.score && a.absent === b.absent && a.exempt === b.exempt;
const isExempt = (cell: Cell) => {
  const parsed = parseGrade(cell.text, Infinity);
  return parsed.ok && parsed.value.exempt;
};

type CellProps = {
  cell: Cell;
  label: string;
  exemptLabel: string;
  row: number;
  column: number;
  onType(row: number, column: number, text: string): void;
  onCommit(row: number, column: number): void;
  onExempt(row: number, column: number, exempt: boolean): void;
  onKey(event: KeyboardEvent<HTMLInputElement>, row: number, column: number): void;
  onPaste(event: ClipboardEvent<HTMLInputElement>, row: number, column: number): void;
};

// Mémorisée : une grande classe compte plus de mille cellules.
const GradeCell = memo(function GradeCell({
  cell, label, exemptLabel, row, column, onType, onCommit, onExempt, onKey, onPaste,
}: CellProps) {
  const messageId = `erreur-${row}-${column}`;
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
      {/* Sans perdre le focus au clic : une saisie en cours ne part pas juste avant la dispense. Au clavier, « disp » suffit. */}
      <label className="exempt" title="Dispensé de cet examen" onMouseDown={(event) => event.preventDefault()}>
        <input
          type="checkbox"
          aria-label={exemptLabel}
          tabIndex={-1}
          checked={isExempt(cell)}
          onChange={(event) => onExempt(row, column, event.target.checked)}
        />
        Disp.
      </label>
      {cell.message && <span id={messageId} className="cell-message">{cell.message}</span>}
    </td>
  );
});

type Props = {
  gradebook: Gradebook;
  onSave(changes: StoredGrade[]): Promise<void>;
  onEdit(assessment: Assessment): void;
  onTogglePublished(assessment: Assessment): void;
  onDirtyChange(dirty: boolean): void;
};

export function GradeGrid({ gradebook, onSave, onEdit, onTogglePublished, onDirtyChange }: Props) {
  const { assessments, students, grades } = gradebook;
  const [cells, setCells] = useState<Cells>({});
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
        const before = change.exempt && !cell.saved.exempt ? cell.saved : cell.before;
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

  const setExempt = useCallback(
    (row: number, column: number, exempt: boolean) => {
      const ids = { assessmentId: assessments[column].id, studentId: students[row].id };
      const before = current.current[keyOf(ids.assessmentId, ids.studentId)]?.before ?? NO_GRADE;
      void save([{ ...ids, ...(exempt ? { ...NO_GRADE, exempt } : before) }]);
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
    [assessments, students, save],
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
      <div className="table-scroll">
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
                    exemptLabel={`${student.fullName} dispensé de ${assessment.title}`}
                    row={row}
                    column={column}
                    onType={type}
                    onCommit={commit}
                    onExempt={setExempt}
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
