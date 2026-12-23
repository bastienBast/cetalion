import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { CSSProperties } from "react";
import { today } from "../lib/dates";
import { type Lesson, minutes, placeLessons } from "./lessons";
import "./planning.css";
import { HORIZONS, type Schedule } from "./useSchedule";
import { addDays, isDate, longDay, mondayOf, periodLabel, shortDay, weekTitle } from "./weeks";

export function ScheduleControls({ schedule }: { schedule: Schedule }) {
  const { from, to, chosenDate, weeks, display, change } = schedule;
  return (
    <div className="schedule-controls">
      <div className="toolbar">
        <div className="tabs" role="group" aria-label="Période">
          <button className="icon" aria-label="Semaine précédente" onClick={() => change({ debut: addDays(from, -7) })}>
            <ChevronLeft size={20} aria-hidden />
          </button>
          <button aria-pressed={from === mondayOf(today())} onClick={() => change({ debut: null })}>Aujourd'hui</button>
          <button className="icon" aria-label="Semaine suivante" onClick={() => change({ debut: addDays(from, 7) })}>
            <ChevronRight size={20} aria-hidden />
          </button>
        </div>
        <label>
          Aller au
          <input
            type="date"
            value={chosenDate}
            onChange={(event) => isDate(event.target.value) && change({ debut: event.target.value }, { replace: true })}
          />
        </label>
        <label>
          Durée
          <select value={weeks} onChange={(event) => change({ semaines: event.target.value })}>
            {HORIZONS.map((item) => <option key={item} value={item}>{item} {item > 1 ? "semaines" : "semaine"}</option>)}
          </select>
        </label>
        <div className="tabs" role="group" aria-label="Affichage">
          <button aria-pressed={display === "grille"} onClick={() => change({ affichage: "grille" })}>Grille</button>
          <button aria-pressed={display === "liste"} onClick={() => change({ affichage: "liste" })}>Liste</button>
        </div>
      </div>
      <p className="period" aria-live="polite">{periodLabel(from, to)}</p>
    </div>
  );
}

type WeeksProps = {
  schedule: Schedule;
  lessons: Lesson[];
  /** Donne la même couleur aux séances d'un même groupe : une matière pour l'étudiant, une classe pour l'équipe. */
  colorOf(lesson: Lesson): number;
  conflicting?: Set<string>;
  onSelect?(lesson: Lesson): void;
  onAdd?(date: string): void;
};

function LessonBlock({ lesson, conflicting, colorOf, onSelect, style }: Omit<WeeksProps, "schedule" | "lessons" | "onAdd"> & {
  lesson: Lesson;
  style?: CSSProperties;
}) {
  const conflict = conflicting?.has(lesson.id) ?? false;
  const content = (
    <>
      <span className="when">{lesson.startsAt} – {lesson.endsAt}</span>
      <strong>{lesson.subject}</strong>
      {(lesson.cancelled || conflict) && <span className="state">{lesson.cancelled ? "Annulé" : "Conflit"}</span>}
      {lesson.room && <span>Salle {lesson.room}</span>}
      <span>{lesson.classes.map((item) => item.name).join(" + ")}</span>
      <span>{lesson.trainer ?? "Formateur à définir"}</span>
    </>
  );
  const className = `lesson color-${colorOf(lesson) % 8}${lesson.cancelled ? " cancelled" : ""}${conflict ? " conflict" : ""}`;
  return onSelect ? (
    <button className={className} style={style} onClick={() => onSelect(lesson)}>{content}</button>
  ) : (
    <div className={className} style={style}>{content}</div>
  );
}

/** Du lundi au samedi. Le dimanche n'apparaît que s'il contient une séance. */
function daysOf(monday: string, lessons: Lesson[]) {
  const days = [0, 1, 2, 3, 4, 5, 6].map((offset) => addDays(monday, offset));
  return days
    .map((date) => ({ date, lessons: lessons.filter((lesson) => lesson.date === date) }))
    .filter((day, index) => index < 6 || day.lessons.length > 0);
}

function WeekGrid({ monday, lessons, onAdd, ...block }: Omit<WeeksProps, "schedule"> & { monday: string }) {
  const days = daysOf(monday, lessons);
  const firstHour = Math.min(8, ...lessons.map((lesson) => Math.floor(minutes(lesson.startsAt) / 60)));
  const lastHour = Math.max(18, ...lessons.map((lesson) => Math.ceil(minutes(lesson.endsAt) / 60)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, index) => firstHour + index);
  return (
    <div className="week-scroll">
      <div className="week-grid" style={{ "--days": days.length, "--hours": hours.length } as CSSProperties}>
        <div className="hours" aria-hidden>
          {hours.map((hour) => <span key={hour}>{hour} h</span>)}
        </div>
        {days.map((day) => (
          <section key={day.date} aria-label={longDay(day.date)} className={day.date === today() ? "day today" : "day"}>
            <h3>
              {shortDay(day.date)}
              {onAdd && (
                <button className="ghost icon" aria-label={`Ajouter une séance le ${longDay(day.date)}`} onClick={() => onAdd(day.date)}>
                  <Plus size={16} aria-hidden />
                </button>
              )}
            </h3>
            <div className="slots">
              {placeLessons(day.lessons).map(({ lesson, lane, lanes }) => (
                <LessonBlock
                  key={lesson.id}
                  {...block}
                  lesson={lesson}
                  style={{
                    top: `calc(var(--hour) * ${(minutes(lesson.startsAt) - firstHour * 60) / 60})`,
                    height: `calc(var(--hour) * ${(minutes(lesson.endsAt) - minutes(lesson.startsAt)) / 60} - 2px)`,
                    left: `${(lane * 100) / lanes}%`,
                    width: `calc(${100 / lanes}% - 3px)`,
                  }}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function WeekList({ monday, lessons, onAdd, ...block }: Omit<WeeksProps, "schedule"> & { monday: string }) {
  const days = daysOf(monday, lessons).filter((day) => onAdd || day.lessons.length > 0);
  if (days.length === 0) return <p className="empty">Aucun cours cette semaine-là.</p>;
  return (
    <div className="week-list">
      {days.map((day) => (
        <section key={day.date} aria-label={longDay(day.date)} className={day.date === today() ? "day today" : "day"}>
          <h3>
            {longDay(day.date)}
            {onAdd && (
              <button className="ghost icon" aria-label={`Ajouter une séance le ${longDay(day.date)}`} onClick={() => onAdd(day.date)}>
                <Plus size={16} aria-hidden />
              </button>
            )}
          </h3>
          {day.lessons.length === 0 && <p className="hint">Aucun cours</p>}
          {day.lessons.map((lesson) => <LessonBlock key={lesson.id} {...block} lesson={lesson} />)}
        </section>
      ))}
    </div>
  );
}

export function ScheduleWeeks({ schedule, ...rest }: WeeksProps) {
  const Week = schedule.display === "grille" ? WeekGrid : WeekList;
  return Array.from({ length: schedule.weeks }, (_, index) => addDays(schedule.from, index * 7)).map((monday) => (
    <section key={monday} className="week" aria-label={`Semaine du ${longDay(monday)}`}>
      <h2>{weekTitle(monday)} <small>{shortDay(monday)} – {shortDay(addDays(monday, 5))}</small></h2>
      <Week
        {...rest}
        monday={monday}
        lessons={rest.lessons.filter((lesson) => lesson.date >= monday && lesson.date <= addDays(monday, 6))}
      />
    </section>
  ));
}

export function LoadState({ schedule }: { schedule: Schedule }) {
  if (schedule.error) {
    return (
      <p className="error" role="alert">
        {schedule.error} <button onClick={() => void schedule.reload()}>Réessayer</button>
      </p>
    );
  }
  return schedule.data ? null : <p role="status">Chargement…</p>;
}
