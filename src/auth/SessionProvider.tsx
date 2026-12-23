import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { loadProfile, onSessionChange, signOut as endSession } from "./authApi";
import { type Profile, SessionContext } from "./session";

export function SessionProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setProfile(await loadProfile());
      setError(null);
    } catch {
      setError("Ton compte n'a pas pu être chargé. Vérifie ta connexion internet.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return onSessionChange(() => void refresh());
  }, [refresh]);

  const signOut = useCallback(async () => {
    await endSession();
    setProfile(null);
    // La prochaine personne à se connecter arrive sur son accueil, pas sur la dernière page ouverte.
    await navigate("/", { replace: true });
  }, [navigate]);

  const session = useMemo(
    () => ({ profile, loading, error, refresh, signOut }),
    [profile, loading, error, refresh, signOut],
  );
  return <SessionContext value={session}>{children}</SessionContext>;
}
