import { expect, test } from "vitest";
import { matches } from "./search";

test("ignore les accents, les majuscules et l'ordre des mots", () => {
  expect(matches("ECONOMIE", "Économie et droit")).toBe(true);
  expect(matches("droit éco", "Économie", "Droit")).toBe(true);
  expect(matches("droit anglais", "Économie et droit")).toBe(false);
});

test("une recherche vide garde tout", () => {
  expect(matches("  ", "Droit")).toBe(true);
});
