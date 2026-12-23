import { Navigate, Route, Routes } from "react-router";
import { AdminPage } from "./admin/AdminPage";
import { RequireRole } from "./auth/RequireRole";
import { SessionProvider } from "./auth/SessionProvider";
import { SignedIn } from "./auth/SignedIn";
import { HOME, useSession } from "./auth/session";
import { GradesPage } from "./grades/GradesPage";
import { MySchedulePage } from "./planning/MySchedulePage";
import { SchedulePage } from "./planning/SchedulePage";
import { ReportsPage } from "./reports/ReportsPage";
import { MyGradesPage } from "./student/MyGradesPage";

function Home() {
  const [role] = useSession().profile!.roles;
  return role ? <Navigate to={HOME[role]} replace /> : <p>Ton compte n'a encore aucun rôle. Préviens l'administrateur.</p>;
}

export function App() {
  return (
    <SessionProvider>
      <SignedIn>
        <Routes>
          <Route path="/admin" element={<RequireRole role="admin"><AdminPage /></RequireRole>} />
          <Route path="/notes" element={<RequireRole role="trainer"><GradesPage /></RequireRole>} />
          <Route path="/bulletins" element={<RequireRole role="admin"><ReportsPage /></RequireRole>} />
          <Route path="/mes-notes" element={<RequireRole role="student"><MyGradesPage /></RequireRole>} />
          <Route path="/planning" element={<RequireRole role="trainer"><SchedulePage /></RequireRole>} />
          <Route path="/mon-planning" element={<RequireRole role="student"><MySchedulePage /></RequireRole>} />
          <Route path="*" element={<Home />} />
        </Routes>
      </SignedIn>
    </SessionProvider>
  );
}
