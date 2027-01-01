import type { Role } from "../auth/session";

export type RoleChoice = { value: string; label: string; roles: Role[] };

export const STAFF_CHOICES: RoleChoice[] = [
  { value: "trainer", label: "Formateur", roles: ["trainer"] },
  { value: "admin", label: "Administrateur", roles: ["admin"] },
  { value: "both", label: "Formateur et administrateur", roles: ["admin", "trainer"] },
];
export const ROLE_CHOICES: RoleChoice[] = [{ value: "student", label: "Étudiant", roles: ["student"] }, ...STAFF_CHOICES];
