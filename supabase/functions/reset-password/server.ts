import type { Settings } from "../send-mails/mails.ts";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const BASE = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

export const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

/** Appelle Supabase avec les droits du serveur. */
export async function server(path: string, init: { method?: string; body?: unknown } = {}) {
  const response = await fetch(`${BASE}/${path}`, {
    method: init.method ?? "GET",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Supabase : ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
export const database = (path: string, init?: { method?: string; body?: unknown }) => server(`rest/v1/${path}`, init);

export const loadSettings = async (): Promise<Settings> =>
  (await database("mail_settings?select=enabled,sender_name,sender_email,app_url"))[0];
