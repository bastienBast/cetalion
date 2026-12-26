import { expect, test } from "vitest";
import { total } from "./payments";
import { buildSchedule } from "./schedule";

test("un BTS de deux ans : le solde d'une année part avec l'avance de la suivante", () => {
  expect(buildSchedule("2026-09-01", "2028-08-31", 7500)).toEqual([
    { label: "Année 1, avance (40\u00a0%)", amount: 3000, dueOn: "2026-09-01" },
    { label: "Année 1, 7e mois (30\u00a0%)", amount: 2250, dueOn: "2027-03-01" },
    { label: "Année 1, 10e mois (20\u00a0%)", amount: 1500, dueOn: "2027-06-01" },
    { label: "Année 1, solde (10\u00a0%) + Année 2, avance (40\u00a0%)", amount: 3750, dueOn: "2027-09-01" },
    { label: "Année 2, 7e mois (30\u00a0%)", amount: 2250, dueOn: "2028-03-01" },
    { label: "Année 2, 10e mois (20\u00a0%)", amount: 1500, dueOn: "2028-06-01" },
    { label: "Année 2, solde (10\u00a0%)", amount: 750, dueOn: "2028-08-31" },
  ]);
});

test("moins d'un an : moitié au début, moitié à la fin, au jour près", () => {
  const schedule = buildSchedule("2026-09-01", "2027-06-30", 7300);
  expect(schedule.map((item) => [item.label, item.dueOn])).toEqual([
    ["Avance (50\u00a0%)", "2026-09-01"], ["Solde (50\u00a0%)", "2027-06-30"],
  ]);
  expect(total(schedule)).toBe(303 * 20);
});

test("dernière année incomplète : une étape après la fin rejoint le solde", () => {
  const schedule = buildSchedule("2026-09-15", "2028-05-31", 7300);
  // Du 15 septembre 2027 au 31 mai 2028 : 260 jours.
  expect(total(schedule)).toBe(7300 + 260 * 20);
  expect(schedule.at(-1)).toEqual({ label: "Année 2, solde (30\u00a0%)", amount: 1560, dueOn: "2028-05-31" });
});

test("les centimes tombent juste et la fin de mois est respectée", () => {
  const schedule = buildSchedule("2026-08-31", "2027-08-30", 6789.13);
  expect(total(schedule)).toBe(6789.13);
  expect(schedule[1].dueOn).toBe("2027-02-28");
});
