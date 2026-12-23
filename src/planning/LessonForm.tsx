import { type FormEvent, useState } from "react";
import { Dialog } from "../lib/Dialog";
import { errorMessage } from "../lib/supabase";
import type { Lesson } from "./lessons";
import * as api from "./scheduleApi";
import { isDate, longDay, MAX_REPEATS, repeatedDates, shortDay } from "./weeks";

type Props = {
  lesson: Lesson | null;
  defaults: { date: string; classId: string | null; trainerId: string | null };
  options: api.ScheduleOptions;
  rooms: string[];
  onDone(message: string): Promise<void>;
  onClose(): void;
};

const count = (total: number, action: string) => (total > 1 ? `${total} séances ${action}s.` : `Séance ${action}.`);

function busyReasons(busy: api.Busy): string {
  return [
    ...(busy.sameTrainer ? ["le formateur"] : []),
    ...(busy.sameRoom ? ["la salle"] : []),
    ...busy.sameClasses.map((name) => `la classe ${name}`),
  ].join(", ");
}

export function LessonForm({ lesson, defaults, options, rooms, onDone, onClose }: Props) {
  const [classIds, setClassIds] = useState(lesson?.classes.map((item) => item.id) ?? (defaults.classId ? [defaults.classId] : []));
  const [subjectId, setSubjectId] = useState(lesson?.subjectId ?? "");
  const [trainerId, setTrainerId] = useState(lesson ? (lesson.trainerId ?? "") : (defaults.trainerId ?? ""));
  const [date, setDate] = useState(lesson?.date ?? defaults.date);
  const [startsAt, setStartsAt] = useState(lesson?.startsAt ?? "08:00");
  const [endsAt, setEndsAt] = useState(lesson?.endsAt ?? "10:00");
  const [room, setRoom] = useState(lesson?.room ?? "");
  const [everyWeeks, setEveryWeeks] = useState(0);
  const [until, setUntil] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const [following, setFollowing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<api.Busy[]>([]);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  const planned = everyWeeks > 0 && isDate(date) && isDate(until) ? repeatedDates(date, until, everyWeeks) : [];
  const target = lesson && { lesson, following };
  const taughtHere = new Set(options.taught.filter((item) => classIds.includes(item.classId)).map((item) => item.subjectId));
  const usual = options.subjects.filter((item) => taughtHere.has(item.id));
  const others = options.subjects.filter((item) => !taughtHere.has(item.id));

  function chooseSubject(id: string) {
    setSubjectId(id);
    const usualTrainer = options.taught.find((item) => item.subjectId === id && classIds.includes(item.classId))?.trainerId;
    if (options.trainers.some((item) => item.id === usualTrainer && item.active)) setTrainerId(usualTrainer!);
  }

  async function run(action: () => Promise<string | null>) {
    setPending(true);
    setMessage("");
    try {
      const done = await action();
      if (done !== null) return await onDone(done);
    } catch (error) {
      setMessage(errorMessage(error));
    }
    setPending(false);
  }

  function read(): api.LessonInput | string {
    if (classIds.length === 0) return "Choisis au moins une classe.";
    if (!subjectId) return "Choisis une matière.";
    if (!isDate(date)) return "Indique la date.";
    if (!startsAt || !endsAt || endsAt <= startsAt) return "L'heure de fin doit être après l'heure de début.";
    let dates = [date];
    if (everyWeeks > 0) {
      if (!isDate(until) || until < date) return "Indique jusqu'à quelle date répéter la séance.";
      if (planned.length > MAX_REPEATS) return `Une répétition est limitée à ${MAX_REPEATS} séances. Choisis une date plus proche.`;
      dates = planned.filter((item) => !skipped.includes(item));
      if (dates.length === 0) return "Garde au moins une date.";
    }
    return { dates, startsAt, endsAt, subjectId, trainerId: trainerId || null, classIds, room: room.trim() };
  }

  function save(despiteConflicts: boolean) {
    const input = read();
    if (typeof input === "string") return setMessage(input);
    void run(async () => {
      if (!despiteConflicts) {
        const found = await api.findBusy(input, target);
        setBusy(found);
        if (found.length > 0) return null;
      }
      return count(await api.saveLesson(input, target), lesson ? "modifiée" : "ajoutée");
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save(false);
  }

  return (
    <Dialog title={lesson ? "Modifier la séance" : "Nouvelle séance"} onClose={onClose}>
      {/* Une alerte de conflit ne vaut que pour les valeurs vérifiées : elle s'efface au premier changement. */}
      <form className="lesson-form" onSubmit={submit} onChange={() => setBusy([])}>
        {lesson?.cancelled && <p className="error">Cette séance est annulée. Elle reste visible et barrée dans le planning.</p>}
        <fieldset>
          <legend>Classes</legend>
          {options.classes.map((item) => (
            <label key={item.id} className="check">
              <input
                type="checkbox"
                checked={classIds.includes(item.id)}
                onChange={(event) =>
                  setClassIds(event.target.checked ? [...classIds, item.id] : classIds.filter((id) => id !== item.id))
                }
              />
              {item.name} <small>{item.session}</small>
            </label>
          ))}
          {options.classes.length === 0 && <p className="hint">Aucune classe. L'administrateur doit d'abord en créer une.</p>}
        </fieldset>
        <div className="fields">
          <label>
            Matière
            <select value={subjectId} onChange={(event) => chooseSubject(event.target.value)}>
              <option value="">Choisir…</option>
              {usual.length > 0 && (
                <optgroup label="Matières de la classe">
                  {usual.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              )}
              {others.length > 0 && (
                <optgroup label={usual.length > 0 ? "Autres matières" : "Matières"}>
                  {others.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            Formateur
            <select value={trainerId} onChange={(event) => setTrainerId(event.target.value)}>
              <option value="">À définir</option>
              {options.trainers
                .filter((item) => item.active || item.id === lesson?.trainerId)
                .map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}
            </select>
          </label>
        </div>
        <div className="fields">
          <label>
            Date
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label>
            Salle
            <input list="salles" value={room} placeholder="Ex. B12" onChange={(event) => setRoom(event.target.value)} />
          </label>
          <datalist id="salles">{rooms.map((item) => <option key={item} value={item} />)}</datalist>
        </div>
        <div className="fields">
          <label>
            Début
            <input type="time" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
          </label>
          <label>
            Fin
            <input type="time" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
          </label>
        </div>
        {!lesson && (
          <div className="fields">
            <label>
              Répétition
              <select value={everyWeeks} onChange={(event) => setEveryWeeks(Number(event.target.value))}>
                <option value={0}>Aucune</option>
                <option value={1}>Chaque semaine</option>
                <option value={2}>Une semaine sur deux</option>
              </select>
            </label>
            {everyWeeks > 0 && (
              <label>
                Jusqu'au
                <input type="date" value={until} min={date} onChange={(event) => setUntil(event.target.value)} />
              </label>
            )}
          </div>
        )}
        {!lesson && planned.length > 0 && planned.length <= MAX_REPEATS && (
          <fieldset className="dates">
            <legend>Décoche les vacances et les semaines en entreprise</legend>
            {planned.map((item) => (
              <label key={item} className="check">
                <input
                  type="checkbox"
                  checked={!skipped.includes(item)}
                  onChange={(event) =>
                    setSkipped(event.target.checked ? skipped.filter((other) => other !== item) : [...skipped, item])
                  }
                />
                {shortDay(item)}
              </label>
            ))}
          </fieldset>
        )}
        {lesson?.seriesId && (
          <fieldset>
            <legend>Appliquer à</legend>
            <label className="check">
              <input type="radio" name="portee" checked={!following} onChange={() => setFollowing(false)} /> Cette séance
            </label>
            <label className="check">
              <input type="radio" name="portee" checked={following} onChange={() => setFollowing(true)} /> Cette séance et les suivantes
            </label>
          </fieldset>
        )}
        {message && <p className="error" role="alert">{message}</p>}
        {busy.length > 0 && (
          <div className="error" role="alert">
            <strong>Déjà pris au même moment :</strong>
            <ul>
              {busy.slice(0, 5).map((item, index) => (
                <li key={index}>{longDay(item.date)}, {item.startsAt} – {item.endsAt}, {item.subject} : {busyReasons(item)}</li>
              ))}
              {busy.length > 5 && <li>et {busy.length - 5} de plus</li>}
            </ul>
            <button type="button" disabled={pending} onClick={() => save(true)}>Enregistrer quand même</button>
          </div>
        )}
        <div className="actions">
          <button className="primary" disabled={pending}>Enregistrer</button>
          <button type="button" onClick={onClose}>Retour</button>
          {lesson && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                void run(async () =>
                  count(await api.setCancelled(target!, !lesson.cancelled), lesson.cancelled ? "rétablie" : "annulée"),
                )
              }
            >
              {lesson.cancelled ? "Rétablir la séance" : "Annuler la séance"}
            </button>
          )}
          {lesson && !confirming && (
            <button type="button" className="danger" onClick={() => setConfirming(true)}>Supprimer</button>
          )}
        </div>
        {confirming && (
          <p className="error">
            {following ? "Supprimer cette séance et les suivantes" : "Supprimer cette séance"} ? C'est définitif, et les étudiants
            ne la verront plus. Pour les prévenir, annule-la plutôt.{" "}
            <button
              type="button"
              className="danger"
              disabled={pending}
              onClick={() => void run(async () => count(await api.deleteLessons(target!), "supprimée"))}
            >
              Supprimer définitivement
            </button>
          </p>
        )}
      </form>
    </Dialog>
  );
}
