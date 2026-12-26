import { LogOut, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { ChangePasswordPage } from "./ChangePasswordPage";
import { LoginPage } from "./LoginPage";
import { useSession } from "./session";

/** Affiche la connexion, le changement de mot de passe obligatoire, ou l'application. */
export function SignedIn({ children }: { children: ReactNode }) {
  const { profile, loading, error, refresh, signOut } = useSession();
  if (loading) return <p className="centered" role="status">Chargement…</p>;
  if (error && !profile) {
    return (
      <div className="centered">
        <p role="alert">{error}</p>
        <div className="actions">
          <button className="primary" onClick={() => void refresh()}>Réessayer</button>
          <button onClick={() => void signOut().then(refresh)}>Se déconnecter</button>
        </div>
      </div>
    );
  }
  if (!profile) return <LoginPage />;
  if (profile.mustChangePassword) return <ChangePasswordPage />;

  const isAdmin = profile.roles.includes("admin");
  const isStaff = isAdmin || profile.roles.includes("trainer");
  return (
    <>
      <header className="topbar">
        <span className="brand">Cetalion</span>
        <nav aria-label="Menu principal">
          {isAdmin && <NavLink to="/admin">Administration</NavLink>}
          {isStaff && <NavLink to="/notes">Notes</NavLink>}
          {isStaff && <NavLink to="/planning">Planning</NavLink>}
          {isStaff && <NavLink to="/presence">Présence</NavLink>}
          {isAdmin && <NavLink to="/bulletins">Bulletins</NavLink>}
          {isAdmin && <NavLink to="/opco">OPCO</NavLink>}
          {profile.roles.includes("student") && <NavLink to="/mes-notes">Mes notes</NavLink>}
          {profile.roles.includes("student") && <NavLink to="/mon-planning">Mon planning</NavLink>}
          {profile.roles.includes("student") && <NavLink to="/ma-presence">Ma présence</NavLink>}
        </nav>
        <NavLink className="who" to="/mon-compte" aria-label={`Mon compte, ${profile.fullName}`}>
          <UserRound size={16} aria-hidden /> <span className="label">{profile.fullName}</span>
        </NavLink>
        <button className="ghost" aria-label="Se déconnecter" onClick={() => void signOut()}>
          <LogOut size={16} aria-hidden /> <span className="label">Se déconnecter</span>
        </button>
      </header>
      <main>{children}</main>
    </>
  );
}
