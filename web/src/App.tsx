import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { ChartNoAxesColumn, House, LogOut, Settings, Users, WalletCards } from "lucide-react";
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
import { SalesPage } from "./pages/SalesPage";
import { ReportsPage } from "./pages/ReportsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { BackupPage } from "./pages/BackupPage";
import { InvoicePage } from "./pages/InvoicePage";
import { ThemeProvider, useTheme } from "./theme/ThemeProvider";
import { PwaStatus } from "./components/PwaStatus";
import { Button, Select } from "./components/ui";

function AuthErrorPage() {
  const { error, retry } = useAuth();

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-5 text-text">
      <section className="max-w-md rounded-token border border-rule bg-surface p-7 text-center">
        <h1 className="text-2xl font-semibold">Connection unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-muted">{error ?? "Please try again."}</p>
        <Button className="mt-6" variant="primary" onClick={retry} type="button">Try again</Button>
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
  const { user, shops, activeShopId, setActiveShopId, isBusy, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, []);

  async function signOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  const navItems = [
    { to: "/", label: "Home", icon: House },
    { to: "/sales", label: "Sales", icon: ChartNoAxesColumn },
    { to: "/customers", label: "Customers", icon: Users },
    { to: "/reports", label: "Reports", icon: WalletCards },
    ...(user?.role === "admin" ? [{ to: "/settings", label: "Settings", icon: Settings }] : [])
  ];
  const pageTitle = location.pathname.startsWith("/sales/") ? "Sale detail" : location.pathname.startsWith("/customers/") ? "Customer" : navItems.find((item) => item.to === location.pathname)?.label ?? theme.appName;
  return (
    <div className="min-h-screen bg-bg text-fg">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-rule bg-bg px-5 py-6 lg:flex lg:flex-col">
        <div className="px-3"><p className="font-display text-xl font-bold">{theme.appName}</p><p className="mt-1 text-sm text-muted">{user?.name}</p></div>
        <nav className="mt-10 space-y-1" aria-label="Primary navigation">{navItems.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-token px-3 text-sm font-semibold ${isActive ? "bg-fg text-bg" : "text-muted hover:bg-surface hover:text-fg"}`}><Icon className="size-5" strokeWidth={1.8} />{label}</NavLink>)}</nav>
        <div className="mt-auto border-t border-rule pt-4"><p className="px-3 text-sm font-medium">{user?.name}</p><Button className="mt-2 w-full justify-start px-3" variant="ghost" type="button" disabled={isBusy} onClick={() => void signOut()}><LogOut className="size-5" />{isBusy ? "Signing out" : "Sign out"}</Button></div>
      </aside>
      <header className="border-b border-rule bg-bg lg:pl-64"><div className="mx-auto flex min-h-16 max-w-[1100px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8"><p className="font-display text-lg font-bold lg:hidden">{pageTitle}</p><div className="ml-auto flex items-center gap-3">{!online ? <span className="offline-status" aria-live="polite">Offline</span> : null}{shops.length > 1 ? <Select aria-label="Change shop" unwrapped controlSize="sm" className="max-w-44" value={activeShopId ?? ""} onChange={(event) => setActiveShopId(event.target.value)}>{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</Select> : null}<Button className="lg:hidden" variant="ghost" size="icon" aria-label="Profile" type="button" disabled={isBusy} onClick={() => void signOut()}><LogOut className="size-4" /></Button></div></div></header>
      <main className="pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pl-64 lg:pb-0"><Outlet /></main>
      <nav className={`fixed bottom-0 left-0 right-0 z-40 grid ${user?.role === "admin" ? "grid-cols-5" : "grid-cols-4"} border-t border-rule bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden`} aria-label="Primary navigation">{navItems.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-semibold ${isActive ? "bg-fg text-bg" : "text-muted"}`}><Icon className="size-5" strokeWidth={1.8} />{label}</NavLink>)}</nav>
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
        <Route path="sale/new" element={<SaleWizardPage />} />
        <Route element={<AppShell />}>
          <Route index element={<HomePage />} />
          <Route element={<AdminRoute />}>
            <Route path="admin-check" element={<AdminCheckPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="settings/backup" element={<BackupPage />} />
          </Route>
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:id" element={<CustomerDetailPage />} />
          <Route path="sales" element={<SalesPage />} />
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
