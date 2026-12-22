import { expect, test, vi } from "vitest";

vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({}) }));

test("lit les 1 125 notes d'un grand cours, au-delà de la limite de 1 000", async () => {
  const { fetchAll } = await import("../lib/supabase");
  const all = Array.from({ length: 1125 }, (_, i) => i);
  const page = vi.fn(async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }));
  expect(await fetchAll(page)).toEqual(all);
  expect(page).toHaveBeenCalledTimes(2);
});
