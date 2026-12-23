type Database = { name: string; url: string; key: string };
type Env = { ASSETS: { fetch(request: Request): Promise<Response> }; DATABASES: Database[] };

/** Une vraie requête à la base : c'est elle qui compte comme activité pour Supabase. */
async function ping({ name, url, key }: Database): Promise<void> {
  const response = await fetch(`${url}/rest/v1/rpc/ping`, {
    headers: { apikey: key },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${name} : réponse ${response.status}`);
}

export default {
  /** Cloudflare sert presque tout le site sans passer ici. Le reste ouvre l'application. */
  fetch(request: Request, env: Env): Promise<Response> {
    return env.ASSETS.fetch(request);
  },

  /** Chaque jour (voir wrangler.jsonc). Une base en panne n'empêche pas de réveiller les autres. */
  async scheduled(_event: unknown, env: Pick<Env, "DATABASES">): Promise<void> {
    const results = await Promise.allSettled(env.DATABASES.map(ping));
    const failures = results.flatMap((result) => (result.status === "rejected" ? [String(result.reason)] : []));
    if (failures.length > 0) throw new Error(failures.join(" ; "));
  },
};
