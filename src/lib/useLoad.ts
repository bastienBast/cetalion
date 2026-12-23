import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./supabase";

/** Charge des données, et ignore une réponse arrivée après un changement de sélection. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    latest.current += 1;
    const request = latest.current;
    try {
      const value = await load();
      if (request !== latest.current) return;
      setData(value);
      setError(null);
    } catch (reason) {
      if (request === latest.current) setError(errorMessage(reason));
    }
  }, [load]);

  useEffect(() => {
    setData(null);
    void reload();
    return () => {
      latest.current += 1;
    };
  }, [reload]);

  return { data, error, reload };
}
