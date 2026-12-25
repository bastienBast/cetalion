import { useEffect } from "react";
import type { Lesson } from "../planning/lessons";

/** Cadre du tracé, en unités de dessin. La base refuse tout autre contenu qu'un tracé. */
export const PAD = { width: 300, height: 100 };
const SHORTEST = 20;
const LONGEST = 20_000;

/** Un simple point n'est pas une signature. */
export const isDrawn = (path: string) => path.length >= SHORTEST;

export function addPoint(path: string, x: number, y: number, first: boolean): string {
  if (path.length > LONGEST - 20) return path;
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));
  return `${path}${path && " "}${first ? "M" : "L"}${clamp(x, PAD.width)} ${clamp(y, PAD.height)}`;
}

const clock = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const dayAndClock = new Intl.DateTimeFormat("fr-FR", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
});
/** Toujours l'heure de Paris, même si l'appareil est réglé autrement. */
export const signedTime = (iso: string) => clock.format(new Date(iso));
export const signedDateTime = (iso: string) => dayAndClock.format(new Date(iso)).replace(", ", " à ").replace(/(\d{4}) (\d)/, "$1 à $2");

/** Les financeurs attendent une signature par demi-journée. */
export const coversBothHalves = (lesson: Pick<Lesson, "startsAt" | "endsAt">) => lesson.startsAt < "12:00" && lesson.endsAt > "14:00";

/** Recharge à intervalle régulier, seulement quand la page est affichée. */
export function useRefresh(reload: () => Promise<void>, seconds: number, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void reload();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [reload, seconds, active]);
}
