import { createContext, useContext } from "react";

export type Role = "admin" | "trainer" | "student";
export type Profile = { id: string; login: string; fullName: string; roles: Role[]; mustChangePassword: boolean };
export type Session = {
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
};

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession doit être utilisé dans SessionProvider.");
  return session;
}

export const HOME: Record<Role, string> = { admin: "/admin", trainer: "/notes", student: "/mes-notes" };
