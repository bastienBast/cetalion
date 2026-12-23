import type { Message } from "../send-mails/mails.ts";

export type Recipient = { login: string; full_name: string; email: string };

/** Le jeton est placé après « # » : le navigateur ne le transmet pas au serveur qui héberge le site. */
export function writeResetMail({ login, full_name, email }: Recipient, appUrl: string, token: string): Message {
  const link = new URL("/nouveau-mot-de-passe", appUrl);
  link.hash = new URLSearchParams({ jeton: token }).toString();
  return {
    to: { email, name: full_name },
    subject: "Choisis un nouveau mot de passe",
    lines: [
      `Bonjour ${full_name},`,
      `Un nouveau mot de passe a été demandé pour le compte ${login}.`,
      "Le lien ci-dessous est valable une heure et ne sert qu'une fois. Si tu en as demandé plusieurs, seul le dernier fonctionne.",
      "Si tu n'as rien demandé, ignore ce mail : ton mot de passe ne change pas.",
    ],
    button: { url: link.href, label: "Choisir mon mot de passe" },
  };
}
