import { useCallback, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router";
import { today } from "../lib/dates";
import { useLoad } from "../lib/useLoad";
import { loadLessons } from "./scheduleApi";
import { addDays, isDate, mondayOf } from "./weeks";

export const HORIZONS = [1, 2, 4, 8, 12];
export type Display = "grille" | "liste";

const phone = () => window.matchMedia?.("(max-width: 48rem)");
const subscribe = (notify: () => void) => {
  const query = phone();
  query?.addEventListener("change", notify);
  return () => query?.removeEventListener("change", notify);
};

/** La période et l'affichage sont dans l'adresse : ils résistent au rechargement et au bouton Retour. */
export function useSchedule(defaultWeeks: number) {
  const [params, setParams] = useSearchParams();
  const isPhone = useSyncExternalStore(subscribe, () => phone()?.matches ?? false);
  const start = params.get("debut");
  const from = mondayOf(isDate(start) ? start : today());
  // La date choisie reste telle quelle dans le champ, sinon on ne pourrait pas la taper au clavier.
  const chosenDate = isDate(start) ? start : from;
  const weeks = HORIZONS.find((item) => String(item) === params.get("semaines")) ?? defaultWeeks;
  const to = addDays(from, weeks * 7 - 1);
  const chosen = params.get("affichage");
  const display: Display = chosen === "grille" || chosen === "liste" ? chosen : isPhone ? "liste" : "grille";

  const change = useCallback(
    (values: Record<string, string | null>, options?: { replace: boolean }) =>
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(values)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      }, options),
    [setParams],
  );
  const loaded = useLoad(useCallback(() => loadLessons(from, to), [from, to]));
  return { params, change, from, to, chosenDate, weeks, display, ...loaded };
}
export type Schedule = ReturnType<typeof useSchedule>;
