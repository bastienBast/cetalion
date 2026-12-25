export type Settings = { enabled: boolean; sender_name: string; sender_email: string; app_url: string };
export type StudentMail = {
  notice_ids: number[];
  full_name: string;
  email: string;
  subjects: string[];
  semesters: number[];
};
export type Message = {
  to: { email: string; name?: string };
  /** Sans précision, les réponses vont à l'expéditeur. */
  replyTo?: { email: string };
  subject: string;
  lines: string[];
  /** Sans précision, le bouton ouvre l'application. */
  button?: { url: string; label: string };
};
/** « retry » : à réessayer. « stop » : le service refuse tout pour l'instant, inutile de continuer. */
export type Delivery = { result: "sent" } | { result: "retry" | "stop"; error: string };
export type Outcome = { ids: number[]; status: "sent" | "skipped" | "pending"; error: string | null };

const RESERVED = /(^|\.)(example\.(com|net|org)|example|invalid|test|localhost)$/i;

/** Les domaines réservés aux exemples n'appartiennent à personne : on ne leur envoie jamais rien. */
export const isFictional = (email: string) => RESERVED.test(email.slice(email.lastIndexOf("@") + 1));

const list = (items: string[]) => new Intl.ListFormat("fr", { type: "conjunction" }).format(items);

/** Annonce qu'il y a du nouveau, sans jamais donner la note. */
export function writeMail({ full_name, email, subjects, semesters }: StudentMail): Message {
  const lines = [`Bonjour ${full_name},`];
  // Plusieurs notes dans la même matière ne donnent qu'un nom : le pluriel ne peut pas être affirmé.
  if (subjects.length > 0) lines.push(`Il y a du nouveau dans tes notes : ${list(subjects)}.`);
  if (semesters.length > 0) {
    lines.push(
      semesters.length === 1
        ? `Ton bulletin du semestre ${semesters[0]} est disponible.`
        : `Tes bulletins des semestres ${list(semesters.map(String))} sont disponibles.`,
    );
  }
  let subject = "Nouvelle note disponible";
  if (semesters.length > 0) subject = subjects.length > 0 ? "Nouvelle note et bulletin disponibles" : "Ton bulletin est disponible";
  return { to: { email, name: full_name }, subject, lines };
}

const escape = (text: string) =>
  text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

export function brevoBody(settings: Settings, { to, replyTo, subject, lines, button }: Message) {
  const footer = `Message automatique de ${settings.sender_name}.`;
  const { url, label } = button ?? { url: settings.app_url, label: "Ouvrir mon espace" };
  const html = [
    ...lines.map((line) => `<p>${escape(line)}</p>`),
    ...(url
      ? [
          `<p><a href="${escape(url)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#b84f1c;color:#ffffff;text-decoration:none">${escape(label)}</a></p>`,
        ]
      : []),
    `<p style="color:#5b6472;font-size:13px">${escape(footer)}</p>`,
  ].join("");
  return {
    sender: { name: settings.sender_name, email: settings.sender_email },
    to: [to],
    ...(replyTo && { replyTo }),
    subject,
    htmlContent: `<div style="font:16px/1.5 Arial,sans-serif;color:#16233f">${html}</div>`,
    textContent: [...lines, ...(url ? [`${label} : ${url}`] : []), footer].join("\n\n"),
  };
}

/** Traduit la réponse de Brevo. */
export function readReply(status: number, body: { code?: string; message?: string } | null): Delivery {
  if (status >= 200 && status < 300) return { result: "sent" };
  const detail = [status, body?.code, body?.message].filter(Boolean).join(" ").slice(0, 300);
  if (status === 401 || status === 403) return { result: "stop", error: `Brevo refuse la clé ou l'accès (${detail}).` };
  if (status === 402 || status === 429 || body?.code === "not_enough_credits") {
    return { result: "stop", error: `La limite d'envoi de Brevo est atteinte (${detail}).` };
  }
  // Un refus peut ne concerner que cette adresse : les suivantes gardent leur chance.
  if (status === 400) return { result: "retry", error: `Brevo a refusé ce mail (${detail}).` };
  return { result: "stop", error: `Brevo ne répond pas correctement (${detail}).` };
}

type Senders = { email: string; active: boolean }[];
type Domains = { domain_name: string; authenticated: boolean }[];

/** Brevo accepte aussi les mails d'un expéditeur non validé, mais ne les distribue pas : on vérifie donc avant. */
export function senderProblem(email: string, senders: Senders, domains: Domains): string | null {
  const wanted = email.toLowerCase();
  const domain = wanted.slice(wanted.lastIndexOf("@") + 1);
  if (domains.some((item) => item.authenticated && item.domain_name.toLowerCase() === domain)) return null;
  if (senders.some((item) => item.active && item.email.toLowerCase() === wanted)) return null;
  return `L'expéditeur ${email} n'est pas encore validé dans Brevo.`;
}

/** Envoie les mails l'un après l'autre et note le résultat de chacun aussitôt. */
export async function deliver(
  mails: StudentMail[],
  post: (message: Message) => Promise<Delivery>,
  record: (outcome: Outcome) => Promise<void>,
): Promise<void> {
  let stopped: string | null = null;
  for (const mail of mails) {
    const ids = mail.notice_ids;
    if (isFictional(mail.email)) {
      await record({ ids, status: "skipped", error: null });
      continue;
    }
    const delivery: Delivery = stopped ? { result: "stop", error: stopped } : await post(writeMail(mail));
    if (delivery.result === "sent") {
      await record({ ids, status: "sent", error: null });
      continue;
    }
    if (delivery.result === "stop") stopped = delivery.error;
    await record({ ids, status: "pending", error: delivery.error });
  }
}
