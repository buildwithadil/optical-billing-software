import { BrowserRouter, Navigate, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { AdminCheckPage } from "./pages/AdminCheckPage";
import { CustomerDetailPage } from "./pages/CustomerDetailPage";
import { CustomersPage } from "./pages/CustomersPage";
import { ForbiddenPage } from "./pages/ForbiddenPage";
import { HomePage } from "./pages/HomePage";
import { LoadingPage } from "./pages/LoadingPage";
import { LoginPage } from "./pages/LoginPage";
import { SetupPage } from "./pages/SetupPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SaleWizardPage } from "./pages/SaleWizardPage";
import { SaleDetailPage } from "./pages/SaleDetailPage";
import { ReportsPage } from "./pages/ReportsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { BackupPage } from "./pages/BackupPage";
import { InvoicePage } from "./pages/InvoicePage";
import { ThemeProvider, useTheme } from "./theme/ThemeProvider";
import { PwaStatus } from "./components/PwaStatus";

function AuthErrorPage() {
  const { error, retry } = useAuth();

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-text">
      <section className="max-w-md rounded-token border border-border bg-surface p-7 text-center shadow-soft">
        <h1 className="text-2xl font-semibold">Connection unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-muted">{error ?? "Please try again."}</p>
        <button className="mt-6 h-11 rounded-token bg-accent px-5 font-medium text-accent-contrast" onClick={retry} type="button">
          Try again
        </button>
      </section>
    </main>
  );
}

function SetupGuard() {
  const { status, setupOpen, user } = useAuth();
  if (status === "loading") return <LoadingPage />;
  if (status === "error") return <AuthErrorPage />;
  if (user) return <Navigate replace to="/" />;
  if (!setupOpen) return <Navigate replace to="/login" />;
  return <SetupPage />;
}

function LoginGuard() {
  const { status, setupOpen, user } = useAuth();
  if (status === "loading") return <LoadingPage />;
  if (status === "error") return <AuthErrorPage />;
  if (user) return <Navigate replace to="/" />;
  if (setupOpen) return <Navigate replace to="/setup" />;
  return <LoginPage />;
}

function ProtectedRoute() {
  const { status, setupOpen, user } = useAuth();
  if (status === "loading") return <LoadingPage />;
  if (status === "error") return <AuthErrorPage />;
  if (user) return <Outlet />;
  return <Navigate replace to={setupOpen ? "/setup" : "/login"} />;
}

function AdminRoute() {
  const { user } = useAuth();
  return user?.role === "admin" ? <Outlet /> : <ForbiddenPage />;
}

function AppShell() {
  const { theme } = useTheme();
  const { user, isBusy, logout } = useAuth();
  const navigate = useNavigate();

  async function signOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="border-b border-border bg-surface/80 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-4 px-5 sm:px-8">
          <div>
            <p className="font-semibold tracking-tight">{theme.appName}</p>
            <p className="text-xs text-muted">{user?.name}</p>
          </div>
          <div className="flex items-center gap-2">
            <button className="h-11 rounded-token bg-accent px-4 text-sm font-medium text-accent-contrast" type="button" onClick={() => navigate("/sale/new")}>New sale</button>
            <button className="h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => navigate("/customers")}>Customers</button>
            <button className="h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => navigate("/reports")}>Reports</button>
            {user?.role === "admin" ? <><button className="h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => navigate("/settings")}>Settings</button><button className="h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg" type="button" onClick={() => navigate("/settings/backup")}>Backup</button></> : null}
            <button
              className="h-11 rounded-token border border-border px-4 text-sm font-medium hover:bg-bg disabled:opacity-60"
              type="button"
              disabled={isBusy}
              onClick={() => void signOut()}
            >
              {isBusy ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      </header>
      <Outlet />
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/setup" element={<SetupGuard />} />
      <Route path="/login" element={<LoginGuard />} />
      <Route element={<ProtectedRoute />}>
        <Route path="invoice/:saleId" element={<InvoicePage />} />
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route element={<AdminRoute />}>
            <Route path="admin-check" element={<AdminCheckPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="settings/backup" element={<BackupPage />} />
          </Route>
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:id" element={<CustomerDetailPage />} />
          <Route path="sale/new" element={<SaleWizardPage />} />
          <Route path="sales/:id" element={<SaleDetailPage />} />
          <Route path="reports" element={<ReportsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function App() {
  return (
    <ThemeProvider>
      <PwaStatus />
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
