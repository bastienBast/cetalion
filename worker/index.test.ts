import worker from "./index";

const database = (name: string) => ({ name, url: `https://${name}.invalid`, key: `cle-${name}` });

test("interroge chaque base avec sa clé", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("true"));
  await worker.scheduled(null, { DATABASES: [database("a"), database("b")] });
  expect(request.mock.calls.map(([url, init]) => [url, init?.headers])).toEqual([
    ["https://a.invalid/rest/v1/rpc/ping", { apikey: "cle-a" }],
    ["https://b.invalid/rest/v1/rpc/ping", { apikey: "cle-b" }],
  ]);
});

test("signale la base en panne après avoir réveillé les autres", async () => {
  const request = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response("", { status: 540 }))
    .mockResolvedValueOnce(new Response("true"));
  await expect(worker.scheduled(null, { DATABASES: [database("a"), database("b")] })).rejects.toThrow("a : réponse 540");
  expect(request).toHaveBeenCalledTimes(2);
});
