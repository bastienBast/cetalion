import { today } from "../lib/dates";

// Les dates sont des textes « 2026-12-21 ». Le calcul en UTC évite les décalages de l'heure d'été.
const DAY = 86_400_000;
const time = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const toIso = (value: number) => new Date(value).toISOString().slice(0, 10);

export function isDate(text: string | null): text is string {
  return text !== null && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(time(text)) && toIso(time(text)) === text;
}

export function addDays(iso: string, days: number): string {
  return toIso(time(iso) + days * DAY);
}

/** 1 pour lundi, 7 pour dimanche. */
export function weekday(iso: string): number {
  return new Date(time(iso)).getUTCDay() || 7;
}

export function mondayOf(iso: string): string {
  return addDays(iso, 1 - weekday(iso));
}

/** Numéro de semaine du calendrier français : la semaine 1 contient le premier jeudi de l'année. */
export function weekNumber(iso: string): number {
  const thursday = addDays(mondayOf(iso), 3);
  return Math.floor((time(thursday) - time(`${thursday.slice(0, 4)}-01-01`)) / (7 * DAY)) + 1;
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" });
  return (iso: string) => formatter.format(time(iso));
};
export const longDay = format({ weekday: "long", day: "numeric", month: "long" });
export const shortDay = format({ weekday: "short", day: "numeric", month: "short" });
const dayMonthYear = format({ day: "numeric", month: "long", year: "numeric" });

/** « Du 21 décembre 2026 au 3 janvier 2027 ». */
export function periodLabel(from: string, to: string): string {
  return `Du ${dayMonthYear(from)} au ${dayMonthYear(to)}`;
}

export function weekTitle(monday: string): string {
  const current = mondayOf(today());
  const relative = monday === current ? "Cette semaine" : monday === addDays(current, 7) ? "Semaine prochaine" : null;
  return relative ?? `Semaine ${weekNumber(monday)}`;
}

export const MAX_REPEATS = 60;

/** Les dates d'une répétition, de la première à la dernière incluse. */
export function repeatedDates(first: string, until: string, everyWeeks: number): string[] {
  const dates: string[] = [];
  for (let date = first; date <= until && dates.length <= MAX_REPEATS; date = addDays(date, everyWeeks * 7)) dates.push(date);
  return dates;
}
