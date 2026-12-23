import { brevoBody, type Delivery, type Message, readReply, senderProblem, type Settings } from "./mails.ts";

/** Confie un mail à Brevo. À n'appeler que si « findProblem » ne trouve rien. */
export async function postMail(key: string, settings: Settings, message: Message): Promise<Delivery> {
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(brevoBody(settings, message)),
      signal: AbortSignal.timeout(10_000),
    });
    return readReply(response.status, await response.json().catch(() => null));
  } catch {
    return { result: "stop", error: "Brevo ne répond pas." };
  }
}

/** Renvoie ce qui empêche tout envoi, ou null. */
export async function findProblem(key: string | undefined, settings: Settings): Promise<string | null> {
  if (!key) return "La clé Brevo n'est pas encore enregistrée dans Supabase.";
  if (!settings.sender_email) return "Enregistre d'abord l'adresse de l'expéditeur.";
  try {
    const [senders, domains] = await Promise.all(
      ["senders", "senders/domains"].map(async (path) => {
        const response = await fetch(`https://api.brevo.com/v3/${path}`, {
          headers: { "api-key": key, Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        });
        const body = await response.json().catch(() => null);
        const answer = readReply(response.status, body);
        return answer.result === "sent" ? { body } : { error: answer.error };
      }),
    );
    const error = senders.error ?? domains.error;
    return error ?? senderProblem(settings.sender_email, senders.body?.senders ?? [], domains.body?.domains ?? []);
  } catch {
    return "Brevo ne répond pas.";
  }
}
