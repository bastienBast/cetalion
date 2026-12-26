import { Navigate, Route, Routes } from "react-router";
import { AdminPage } from "./admin/AdminPage";
import { AccountPage } from "./auth/AccountPage";
import { ForgotPasswordPage } from "./auth/ForgotPasswordPage";
import { RequireRole } from "./auth/RequireRole";
import { ResetPasswordPage } from "./auth/ResetPasswordPage";
import { SessionProvider } from "./auth/SessionProvider";
import { SignedIn } from "./auth/SignedIn";
import { HOME, useSession } from "./auth/session";
import { GradesPage } from "./grades/GradesPage";
import { OpcoPage } from "./opco/OpcoPage";
import { AttendancePage } from "./attendance/AttendancePage";
import { MyAttendancePage } from "./attendance/MyAttendancePage";
import { MySchedulePage } from "./planning/MySchedulePage";
import { SchedulePage } from "./planning/SchedulePage";
import { ReportsPage } from "./reports/ReportsPage";
import { MyGradesPage } from "./student/MyGradesPage";

function Home() {
  const [role] = useSession().profile!.roles;
  return role ? <Navigate to={HOME[role]} replace /> : <p>Ton compte n'a encore aucun rôle. Préviens l'administrateur.</p>;
}

function Application() {
  return (
    <SignedIn>
      <Routes>
        <Route path="/admin" element={<RequireRole role="admin"><AdminPage /></RequireRole>} />
        <Route path="/notes" element={<RequireRole role="trainer"><GradesPage /></RequireRole>} />
        <Route path="/bulletins" element={<RequireRole role="admin"><ReportsPage /></RequireRole>} />
        <Route path="/opco" element={<RequireRole role="admin"><OpcoPage /></RequireRole>} />
        <Route path="/mes-notes" element={<RequireRole role="student"><MyGradesPage /></RequireRole>} />
        <Route path="/planning" element={<RequireRole role="trainer"><SchedulePage /></RequireRole>} />
        <Route path="/presence" element={<RequireRole role="trainer"><AttendancePage /></RequireRole>} />
        <Route path="/ma-presence" element={<RequireRole role="student"><MyAttendancePage /></RequireRole>} />
        <Route path="/mon-planning" element={<RequireRole role="student"><MySchedulePage /></RequireRole>} />
        <Route path="/mon-compte" element={<AccountPage />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </SignedIn>
  );
}

export function App() {
  return (
    <SessionProvider>
      <Routes>
        <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
        <Route path="/nouveau-mot-de-passe" element={<ResetPasswordPage />} />
        <Route path="*" element={<Application />} />
      </Routes>
    </SessionProvider>
  );
}
