import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { type Role, useSession } from "./session";

/** L'administrateur peut aussi saisir des notes et gérer le planning. La base vérifie les mêmes droits de son côté. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const roles = useSession().profile?.roles ?? [];
  const allowed = roles.includes(role) || (role === "trainer" && roles.includes("admin"));
  return allowed ? children : <Navigate to="/" replace />;
}
