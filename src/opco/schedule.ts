export type Instalment = { label: string; amount: number; dueOn: string };

const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);

function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

/** Le 31 août plus six mois donne le dernier jour de février. */
function addMonths(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return toIso(new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay))));
}

const daysBetween = (from: string, to: string) => (toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000 + 1;

/** Partage un montant en centimes. La dernière part reçoit l'arrondi. */
function split(cents: number, shares: number[]): number[] {
  const parts = shares.slice(0, -1).map((share) => Math.round((cents * share) / 100));
  return [...parts, cents - parts.reduce((sum, part) => sum + part, 0)];
}

/**
 * Échéances d'un contrat d'apprentissage conclu depuis le 1er juillet 2025 (article R. 6332-25 du Code du travail).
 * Un an ou plus : 40 %, 30 % au 7e mois, 20 % au 10e mois, puis le solde, pour chaque année. Le solde d'une année
 * est versé avec l'avance de la suivante. Moins d'un an : 50 %, puis le solde. Une année incomplète compte au jour près.
 */
export function buildSchedule(startsOn: string, endsOn: string, annualAmount: number): Instalment[] {
  const annualCents = Math.round(annualAmount * 100);
  const prorata = (from: string) => Math.round((annualCents * daysBetween(from, endsOn)) / 365);

  if (addDays(addMonths(startsOn, 12), -1) > endsOn) {
    const [advance, balance] = split(prorata(startsOn), [50, 50]);
    return [
      { label: "Avance (50\u00a0%)", amount: advance / 100, dueOn: startsOn },
      { label: "Solde (50\u00a0%)", amount: balance / 100, dueOn: endsOn },
    ];
  }

  const schedule: Instalment[] = [];
  let previousBalance = { label: "", cents: 0 };
  for (let year = 1; addMonths(startsOn, 12 * (year - 1)) <= endsOn; year += 1) {
    const start = addMonths(startsOn, 12 * (year - 1));
    const complete = addDays(addMonths(startsOn, 12 * year), -1) <= endsOn;
    const steps = [
      { name: "avance", share: 40, dueOn: start },
      { name: "7e mois", share: 30, dueOn: addMonths(startsOn, 12 * (year - 1) + 6) },
      { name: "10e mois", share: 20, dueOn: addMonths(startsOn, 12 * (year - 1) + 9) },
      // Une étape prévue après la fin du contrat rejoint le solde.
    ].filter((step) => step.dueOn <= endsOn);
    const balanceShare = 100 - steps.reduce((sum, step) => sum + step.share, 0);
    const cents = split(complete ? annualCents : prorata(start), [...steps.map((step) => step.share), balanceShare]);
    steps.forEach((step, index) => {
      const carried = index === 0 ? previousBalance : { label: "", cents: 0 };
      schedule.push({
        label: `${carried.label}Année ${year}, ${step.name} (${step.share}\u00a0%)`,
        amount: (carried.cents + cents[index]) / 100,
        dueOn: step.dueOn,
      });
    });
    previousBalance = { label: `Année ${year}, solde (${balanceShare}\u00a0%) + `, cents: cents.at(-1)! };
  }
  schedule.push({
    label: previousBalance.label.replace(/ \+ $/, ""),
    amount: previousBalance.cents / 100,
    dueOn: endsOn,
  });
  return schedule.filter((item) => item.amount > 0);
}
