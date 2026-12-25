import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { useCallback, useState } from "react";
import { useSearchParams } from "react-router";
import { useSession } from "../auth/session";
import { today } from "../lib/dates";
import { errorMessage } from "../lib/supabase";
import { useLoad } from "../lib/useLoad";
import type { Lesson } from "../planning/lessons";
import { loadLessons } from "../planning/scheduleApi";
import { addDays, isDate, longDay, mondayOf, periodLabel } from "../planning/weeks";
import { AttendanceSheet } from "./AttendanceSheet";
import "./attendance.css";
import { loadSheetStates, loadSignedSheets, type SheetState } from "./attendanceApi";
import { downloadSheets } from "./attendancePdf";

const ALL = "toutes";

function stateOf(lesson: Lesson, state: SheetState | undefined): { label: string; tone: "good" | "bad" | "" } {
  if (state?.closedAt) {
    return { label: `Signée, ${state.absent === 0 ? "aucun absent" : state.absent > 1 ? `${state.absent} absents` : "1 absent"}`, tone: "good" };
  }
  if (state) return { label: lesson.date < today() ? "À terminer" : "En cours", tone: "bad" };
  if (lesson.date > today()) return { label: "À venir", tone: "" };
  return lesson.date === today() ? { label: "À ouvrir", tone: "" } : { label: "Non signée", tone: "bad" };
}

/** Les séances de la semaine et leur feuille de présence. Un formateur voit les siennes, l'administrateur toutes. */
export function AttendancePage() {
  const profile = useSession().profile!;
  const isAdmin = profile.roles.includes("admin");
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const start = params.get("debut");
  const from = mondayOf(isDate(start) ? start : today());
  const to = addDays(from, 6);
  const classId = params.get("classe") ?? ALL;

  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [lessons, states] = await Promise.all([loadLessons(from, to), loadSheetStates(from, to)]);
      return { states, lessons: lessons.filter((lesson) => !lesson.cancelled && (isAdmin || lesson.trainerId === profile.id)) };
    }, [from, to, isAdmin, profile.id]),
  );
  function change(values: Record<string, string | null>) {
    setMessage("");
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(values)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    });
  }

  const selected = data?.lessons.find((lesson) => lesson.id === params.get("seance"));
  if (selected) {
    return (
      <AttendanceSheet
        key={selected.id}
        lesson={selected}
        onBack={() => {
          change({ seance: null });
          void reload();
        }}
      />
    );
  }

  const classes = [...new Map(data?.lessons.flatMap((lesson) => lesson.classes).map((item) => [item.id, item])).values()].sort((a, b) =>
    a.name.localeCompare(b.name, "fr"),
  );
  const shown = data?.lessons.filter((lesson) => classId === ALL || lesson.classes.some((item) => item.id === classId)) ?? [];
  const signed = shown.filter((lesson) => data?.states.get(lesson.id)?.closedAt);
  const days = [...new Set(shown.map((lesson) => lesson.date))];

  async function download() {
    setBusy(true);
    setMessage("");
    try {
      await downloadSheets(await loadSignedSheets(signed));
    } catch (reason) {
      setMessage(errorMessage(reason));
    }
    setBusy(false);
  }

  return (
    <>
      <h1>Présence</h1>
      <div className="toolbar">
        <div className="tabs" role="group" aria-label="Semaine">
          <button className="icon" aria-label="Semaine précédente" onClick={() => change({ debut: addDays(from, -7) })}>
            <ChevronLeft size={20} aria-hidden />
          </button>
          <button aria-pressed={from === mondayOf(today())} onClick={() => change({ debut: null })}>Aujourd'hui</button>
          <button className="icon" aria-label="Semaine suivante" onClick={() => change({ debut: addDays(from, 7) })}>
            <ChevronRight size={20} aria-hidden />
          </button>
        </div>
        <label>
          Classe
          <select value={classId} onChange={(event) => change({ classe: event.target.value === ALL ? null : event.target.value })}>
            <option value={ALL}>Toutes les classes</option>
            {classes.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.session})</option>)}
          </select>
        </label>
        {isAdmin && (
          <button disabled={busy || signed.length === 0} onClick={() => void download()}>
            <Download size={16} aria-hidden /> Feuilles signées en PDF ({signed.length})
          </button>
        )}
      </div>
      <p className="period">{periodLabel(from, to)}</p>
      {message && <p className="error" role="alert">{message}</p>}
      {error && <p className="error" role="alert">{error} <button onClick={() => void reload()}>Réessayer</button></p>}
      {!data && !error && <p role="status">Chargement…</p>}
      {data && shown.length === 0 && (
        <p className="empty">Aucune séance cette semaine-là. La feuille de présence se crée à partir du planning.</p>
      )}
      {days.map((day) => (
        <section key={day} className="attendance-day" aria-label={longDay(day)}>
          <h2>{longDay(day)}</h2>
          {shown
            .filter((lesson) => lesson.date === day)
            .map((lesson) => {
              const { label, tone } = stateOf(lesson, data?.states.get(lesson.id));
              return (
                <button key={lesson.id} className="attendance-lesson" onClick={() => change({ seance: lesson.id })}>
                  <span className="when">{lesson.startsAt} – {lesson.endsAt}</span>
                  <span>
                    <strong>{lesson.subject}</strong>
                    <small>{[lesson.classes.map((item) => item.name).join(" + "), lesson.trainer ?? "Formateur à définir"].join(", ")}</small>
                  </span>
                  <span className={`badge ${tone}`}>{label}</span>
                </button>
              );
            })}
        </section>
      ))}
    </>
  );
}
