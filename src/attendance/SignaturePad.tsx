import { Eraser } from "lucide-react";
import { type PointerEvent, useRef } from "react";
import { addPoint, PAD } from "./attendance";
import "./attendance.css";

const VIEW = `0 0 ${PAD.width} ${PAD.height}`;

export function Signature({ path, label }: { path: string; label: string }) {
  return (
    <svg className="signature" viewBox={VIEW} role="img" aria-label={label}><path d={path} /></svg>
  );
}

/** Zone où l'on signe au doigt, au stylet ou à la souris. */
export function SignaturePad({ value, onChange }: { value: string; onChange(path: string): void }) {
  const drawing = useRef(false);
  // Plusieurs points peuvent arriver avant le prochain affichage : on part toujours du dernier tracé.
  const path = useRef(value);
  path.current = value;

  function add(event: PointerEvent<SVGSVGElement>, first: boolean) {
    const box = event.currentTarget.getBoundingClientRect();
    path.current = addPoint(
      path.current,
      ((event.clientX - box.left) / box.width) * PAD.width,
      ((event.clientY - box.top) / box.height) * PAD.height,
      first,
    );
    onChange(path.current);
  }

  return (
    <div className="pad">
      <svg
        viewBox={VIEW}
        role="img"
        aria-label="Zone de signature"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          drawing.current = true;
          add(event, true);
        }}
        onPointerMove={(event) => drawing.current && add(event, false)}
        onPointerUp={() => (drawing.current = false)}
        onPointerCancel={() => (drawing.current = false)}
      >
        <line x1={20} x2={PAD.width - 20} y1={78} y2={78} />
        <path d={value} />
      </svg>
      <button type="button" className="ghost" disabled={!value} onClick={() => onChange("")}>
        <Eraser size={16} aria-hidden /> Effacer
      </button>
    </div>
  );
}
