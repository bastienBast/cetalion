import { type FormEvent, useState } from "react";
import { formatGrade } from "../lib/averages";
import { today } from "../lib/dates";
import { Dialog } from "../lib/Dialog";
import { positiveNumber } from "../lib/numbers";
import { errorMessage } from "../lib/supabase";
import type { Assessment, AssessmentInput } from "./gradesApi";

type Props = {
  assessment: Assessment | null;
  onSubmit(input: AssessmentInput): Promise<void>;
  onDelete(): Promise<void>;
  onClose(): void;
};

export function AssessmentForm({ assessment, onSubmit, onDelete, onClose }: Props) {
  const [title, setTitle] = useState(assessment?.title ?? "");
  const [heldOn, setHeldOn] = useState(assessment?.heldOn ?? today());
  const [maxScore, setMaxScore] = useState(formatGrade(assessment?.maxScore ?? 20));
  const [coefficient, setCoefficient] = useState(formatGrade(assessment?.coefficient ?? 1));
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(errorMessage(error));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const input = { title: title.trim(), heldOn, maxScore: positiveNumber(maxScore), coefficient: positiveNumber(coefficient) };
    if (!input.title) return setMessage("Donne un titre à l'évaluation.");
    if (input.maxScore === null) return setMessage("Le barème doit être un nombre positif.");
    if (input.coefficient === null) return setMessage("Le coefficient doit être un nombre positif.");
    void run(() => onSubmit(input as AssessmentInput));
  }

  return (
    <Dialog title={assessment ? "Modifier l'évaluation" : "Nouvelle évaluation"} onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Titre
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex. Contrôle 1" autoFocus />
        </label>
        <div className="fields">
          <label>
            Date
            <input type="date" value={heldOn} onChange={(event) => setHeldOn(event.target.value)} required />
          </label>
          <label>
            Barème
            <input inputMode="decimal" value={maxScore} onChange={(event) => setMaxScore(event.target.value)} />
          </label>
          <label>
            Coefficient
            <input inputMode="decimal" value={coefficient} onChange={(event) => setCoefficient(event.target.value)} />
          </label>
        </div>
        {message && <p className="error" role="alert">{message}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>Enregistrer</button>
          <button type="button" onClick={onClose}>Annuler</button>
          {assessment && !confirming && (
            <button type="button" className="danger" onClick={() => setConfirming(true)}>Supprimer</button>
          )}
        </div>
        {confirming && (
          <p className="error">
            Supprimer cette évaluation et toutes ses notes ? C'est définitif.{" "}
            <button type="button" className="danger" disabled={busy} onClick={() => void run(onDelete)}>
              Supprimer définitivement
            </button>
          </p>
        )}
      </form>
    </Dialog>
  );
}
