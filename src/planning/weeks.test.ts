import { expect, test } from "vitest";
import { addDays, isDate, mondayOf, periodLabel, repeatedDates, weekNumber } from "./weeks";

test("trouve le lundi de la semaine, même au changement d'année et d'heure", () => {
  expect(mondayOf("2026-12-23")).toBe("2026-12-21");
  expect(mondayOf("2027-01-03")).toBe("2026-12-28");
  expect(mondayOf("2026-12-28")).toBe("2026-12-28");
  expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
});

test("numérote les semaines comme le calendrier français", () => {
  expect(weekNumber("2026-12-21")).toBe(52);
  expect(weekNumber("2026-12-28")).toBe(53);
  expect(weekNumber("2027-01-04")).toBe(1);
});

test("refuse une date impossible venue de l'adresse", () => {
  expect(isDate("2026-02-30")).toBe(false);
  expect(isDate("demain")).toBe(false);
  expect(isDate(null)).toBe(false);
  expect(isDate("2028-02-29")).toBe(true);
});

test("affiche une période", () => {
  expect(periodLabel("2026-12-21", "2027-01-03")).toBe("Du 21 décembre 2026 au 3 janvier 2027");
});

test("répète une date jusqu'à la dernière incluse, chaque semaine ou une sur deux", () => {
  expect(repeatedDates("2027-01-04", "2027-01-25", 1)).toEqual(["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  expect(repeatedDates("2027-01-04", "2027-01-31", 2)).toEqual(["2027-01-04", "2027-01-18"]);
  expect(repeatedDates("2027-01-04", "2099-01-01", 1)).toHaveLength(61);
});
