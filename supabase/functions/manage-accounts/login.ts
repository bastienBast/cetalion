export const LOGIN_PATTERN = /^[A-Za-z0-9._-]{2,40}$/;

/**
 * Supabase exige une adresse par compte. Celle-ci reste interne : le domaine « .invalid »
 * n'existe pas, donc aucun message ne peut partir.
 */
export function loginToEmail(login: string): string {
  return `${login.trim().toLowerCase()}@comptes.cetalion.invalid`;
}
