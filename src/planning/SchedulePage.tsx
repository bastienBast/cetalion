import { AlertTriangle, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useSession } from "../auth/session";
import { today } from "../lib/dates";
import { useLoad } from "../lib/useLoad";
import { LessonForm } from "./LessonForm";
import { conflictSentence, findConflicts, type Lesson } from "./lessons";
import { LoadState, ScheduleControls, ScheduleWeeks } from "./ScheduleView";
import { loadOptions } from "./scheduleApi";
import { useSchedule } from "./useSchedule";

const ALL = "tous";

/** Le planning de l'équipe. L'administrateur et tous les formateurs peuvent modifier toutes les séances. */
export function SchedulePage() {
  const profile = useSession().profile!;
  const schedule = useSchedule(1);
  const { params, change, data: lessons } = schedule;
  const { data: options, error: optionsError, reload: reloadOptions } = useLoad(loadOptions);
  const [editing, setEditing] = useState<{ lesson: Lesson } | { date: string } | null>(null);
  const [saved, setSaved] = useState("");

  // Un formateur arrive sur ses propres séances ; l'administrateur voit tout.
  const ownDefault = profile.roles.includes("trainer") && !profile.roles.includes("admin") ? profile.id : ALL;
  const trainerId = params.get("formateur") ?? ownDefault;
  const classId = params.get("classe") ?? ALL;

  const conflicts = useMemo(() => findConflicts(lessons ?? []), [lessons]);
  const conflicting = useMemo(() => new Set(conflicts.flatMap(({ a, b }) => [a.id, b.id])), [conflicts]);
  const rooms = useMemo(() => [...new Set(lessons?.map((lesson) => lesson.room).filter(Boolean))].sort(), [lessons]);
  const shown = lessons?.filter(
    (lesson) =>
      (trainerId === ALL || lesson.trainerId === trainerId) &&
      (classId === ALL || lesson.classes.some((item) => item.id === classId)),
  );
  // Un conflit concerne la personne dès qu'une des deux séances est affichée, même si l'autre est masquée.
  const shownIds = new Set(shown?.map((lesson) => lesson.id));
  const shownConflicts = conflicts.filter(({ a, b }) => shownIds.has(a.id) || shownIds.has(b.id));
  const hidden = (lessons?.length ?? 0) - (shown?.length ?? 0);

  return (
    <>
      <h1>Planning</h1>
      <ScheduleControls schedule={schedule} />
      <div className="toolbar">
        <label>
          Classe
          <select value={classId} onChange={(event) => change({ classe: event.target.value })}>
            <option value={ALL}>Toutes les classes</option>
            {options?.classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
          </select>
        </label>
        <label>
          Formateur
          <select value={trainerId} onChange={(event) => change({ formateur: event.target.value })}>
            <option value={ALL}>Tous les formateurs</option>
            {options?.trainers.map((item) => (
              <option key={item.id} value={item.id}>{item.fullName}{item.id === profile.id ? " (moi)" : ""}</option>
            ))}
          </select>
        </label>
        <button
          className="primary"
          disabled={!options}
          onClick={() => setEditing({ date: today() >= schedule.from && today() <= schedule.to ? today() : schedule.from })}
        >
          <Plus size={16} aria-hidden /> Ajouter une séance
        </button>
        {hidden > 0 && (
          <p className="hint">{hidden > 1 ? `${hidden} autres séances masquées` : "1 autre séance masquée"} par ces filtres.</p>
        )}
      </div>
      {optionsError && <p className="error" role="alert">{optionsError} <button onClick={() => void reloadOptions()}>Réessayer</button></p>}
      {saved && <p className="success" role="status">{saved}</p>}
      {shownConflicts.length > 0 && (
        <details className="error conflicts">
          <summary>
            <AlertTriangle size={16} aria-hidden /> {shownConflicts.length} {shownConflicts.length > 1 ? "conflits" : "conflit"} sur cette période
          </summary>
          <ul>
            {shownConflicts.map((conflict) => <li key={`${conflict.a.id}-${conflict.b.id}`}>{conflictSentence(conflict)}</li>)}
          </ul>
        </details>
      )}
      <LoadState schedule={schedule} />
      {shown && (
        <ScheduleWeeks
          schedule={schedule}
          lessons={shown}
          colorOf={(lesson) => Math.max(0, options?.classes.findIndex((item) => item.id === lesson.classes[0]?.id) ?? 0)}
          conflicting={conflicting}
          onSelect={options ? (lesson) => setEditing({ lesson }) : undefined}
          onAdd={options ? (date) => setEditing({ date }) : undefined}
        />
      )}
      {editing && options && (
        <LessonForm
          lesson={"lesson" in editing ? editing.lesson : null}
          defaults={{
            date: "date" in editing ? editing.date : today(),
            classId: classId === ALL ? null : classId,
            trainerId: trainerId === ALL ? null : trainerId,
          }}
          options={options}
          rooms={rooms}
          onClose={() => setEditing(null)}
          onDone={async (message) => {
            setEditing(null);
            setSaved(message);
            await schedule.reload();
          }}
        />
      )}
    </>
  );
}
