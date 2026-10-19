import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Component, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { ChartNoAxesColumn, ChevronDown, House, KeyRound, LogOut, PanelLeftClose, PanelLeftOpen, Settings, UserRound, Users, WalletCards } from "lucide-react";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { AdminCheckPage } from "./pages/AdminCheckPage";
import { CustomerDetailPage } from "./pages/CustomerDetailPage";
import { CustomersPage } from "./pages/CustomersPage";
import { ForbiddenPage } from "./pages/ForbiddenPage";
import { HomePage } from "./pages/HomePage";
import { LoadingPage } from "./pages/LoadingPage";
import { LoginPage } from "./pages/LoginPage";
import { SetupPage } from "./pages/SetupPage";
import { SettingsWorkspacePage } from "./pages/SettingsWorkspacePage";
import { SaleWizardPage } from "./pages/SaleWizardPage";
import { SaleDetailPage } from "./pages/SaleDetailPage";
import { SalesPage } from "./pages/SalesPage";
import { ReportsPage } from "./pages/ReportsPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { BackupPage } from "./pages/BackupPage";
import { InvoicePage } from "./pages/InvoicePage";
import { ThemeProvider, useTheme } from "./theme/ThemeProvider";
import { PwaStatus } from "./components/PwaStatus";
import { ApiError, jsonRequest } from "./lib/api";
import { BottomSheet, Button, Input, Select, ToastProvider, useToast } from "./components/ui";
import { createChangePasswordInputSchema } from "../../shared/schemas";
import { useSchemaForm } from "./hooks/useSchemaForm";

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

function ChangePasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validation = useSchemaForm(createChangePasswordInputSchema(user?.role ?? "shopkeeper"), { current_password: currentPassword, new_password: newPassword, confirm_password: confirmPassword });
  useEffect(() => { if (open) { setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setError(null); validation.reset(); } }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = validation.validate();
    if (!input) return;
    setBusy(true);
    setError(null);
    try {
      await jsonRequest("/api/auth/change-password", "POST", input);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onClose();
    } catch (caught) {
      validation.acceptServerError(caught);
      setError(caught instanceof ApiError ? caught.message : "Unable to change password");
    } finally {
      setBusy(false);
    }
  }

  return <BottomSheet open={open} title="Change password" onClose={onClose}>
    <form {...validation.formProps} className="space-y-4" onSubmit={(event) => void submit(event)}>
      <Input {...validation.field("current_password")} label="Current password or PIN" type="password" maxLength={256} autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
      <Input {...validation.field("new_password")} label="New password or PIN" type="password" maxLength={256} autoComplete="new-password" helper={user?.role === "admin" ? "At least 10 characters." : "At least 6 characters."} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
      <Input {...validation.field("confirm_password")} label="Confirm password" type="password" maxLength={256} autoComplete="new-password" required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
      {error ? <p className="text-sm text-danger" role="alert">{error}</p> : null}
      <Button className="w-full" variant="primary" type="submit" loading={busy}>Save password</Button>
    </form>
  </BottomSheet>;
}

function UserMenu({ name, role, isBusy, onSignOut, onChangePassword, compact = false }: { name: string; role: string; isBusy: boolean; onSignOut: () => void; onChangePassword: () => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <div className="relative">
    <button className={compact ? "grid size-11 place-items-center text-fg hover:bg-surface" : "flex min-h-12 w-full items-center gap-3 px-2 text-left hover:bg-surface"} type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((value) => !value)}>
      <span className="grid size-9 shrink-0 place-items-center bg-fg text-sm font-semibold text-bg">{name.slice(0, 1).toUpperCase()}</span>
      {!compact ? <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{name}</span><span className="block text-xs capitalize text-muted">{role}</span></span> : null}
      {!compact ? <ChevronDown className={`size-4 shrink-0 text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`} /> : <UserRound className="sr-only" />}
    </button>
    {open ? <div className={`absolute z-50 min-w-44 border border-rule bg-bg p-1 ${compact ? "right-0 top-12" : "bottom-12 left-0"}`} role="menu">
      <button className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm hover:bg-surface" type="button" role="menuitem" onClick={() => { setOpen(false); onChangePassword(); }}><KeyRound className="size-4" />Change password</button>
      <button className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm text-danger hover:bg-surface" type="button" role="menuitem" disabled={isBusy} onClick={onSignOut}><LogOut className="size-4" />{isBusy ? "Signing out" : "Sign out"}</button>
    </div> : null}
  </div>;
}

const SIDEBAR_KEY = "optical-pos-sidebar-expanded";

function guardSettingsNavigation(event: MouseEvent<HTMLAnchorElement>, to: string): void {
  const allowed = window.dispatchEvent(new CustomEvent("optical-pos:settings-navigation", { cancelable: true, detail: { to } }));
  if (!allowed) event.preventDefault();
}

function initialSidebarExpanded(): boolean {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_KEY);
    if (saved !== null) return saved === "1";
  } catch { /* Use the responsive default when storage is unavailable. */ }
  return typeof window === "undefined" || window.innerWidth >= 1280;
}

function AppShell() {
  const { theme } = useTheme();
  const { user, shops, activeShopId, setActiveShopId, isBusy, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(initialSidebarExpanded);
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

  function toggleSidebar() {
    setSidebarExpanded((expanded) => {
      const next = !expanded;
      try { window.localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0"); } catch { /* The toggle still works for this session. */ }
      return next;
    });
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
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-rule bg-bg px-2 py-4 transition-[width] duration-150 ease-out motion-reduce:transition-none md:flex md:flex-col ${sidebarExpanded ? "w-60" : "w-16"}`}>
         <div className={`flex min-h-12 items-center ${sidebarExpanded ? "justify-between gap-2 px-1" : "justify-center"}`}>
           {sidebarExpanded ? <div className="min-w-0 px-2"><p className="truncate font-display text-xl font-bold">{theme.appName}</p><p className="mt-1 text-xs text-muted">Billing for optical shops</p></div> : null}
           <Button className="shrink-0" variant="ghost" size="icon" type="button" aria-label={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"} title={sidebarExpanded ? "Collapse sidebar" : "Expand sidebar"} onClick={toggleSidebar}>{sidebarExpanded ? <PanelLeftClose className="size-5" /> : <PanelLeftOpen className="size-5" />}</Button>
        </div>
         <nav className="mt-8 space-y-1" aria-label="Primary navigation">{navItems.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === "/"} onClick={(event) => guardSettingsNavigation(event, to)} aria-label={label} title={!sidebarExpanded ? label : undefined} className={({ isActive }) => `flex min-h-12 items-center ${sidebarExpanded ? "gap-3 px-3" : "justify-center px-0"} rounded-token text-sm font-semibold ${isActive ? "bg-fg text-bg" : "text-muted hover:bg-surface hover:text-fg"}`}><Icon className="size-5" strokeWidth={1.8} />{sidebarExpanded ? label : null}</NavLink>)}</nav>
         <div className="mt-auto border-t border-rule pt-4"><UserMenu compact={!sidebarExpanded} name={user?.name ?? "User"} role={user?.role ?? ""} isBusy={isBusy} onSignOut={() => void signOut()} onChangePassword={() => setPasswordSheetOpen(true)} />{sidebarExpanded ? <p className="mt-5 px-2 text-xs text-muted"><a className="underline-offset-2 hover:text-fg hover:underline" href="https://buildwithadil.github.io/" target="_blank" rel="noopener noreferrer">Powered by buildwithadil</a></p> : null}</div>
      </aside>
       <header className={`border-b border-rule bg-bg transition-[padding] duration-150 ease-out motion-reduce:transition-none ${sidebarExpanded ? "md:pl-60" : "md:pl-16"}`}><div className="mx-auto flex min-h-16 max-w-[1100px] items-center justify-between gap-4 px-4 sm:px-6 md:px-8"><p className="font-display text-lg font-bold md:hidden">{pageTitle}</p><div className="ml-auto flex items-center gap-3">{!online ? <span className="offline-status" aria-live="polite">Offline</span> : null}{shops.length > 1 ? <Select aria-label="Change shop" unwrapped controlSize="sm" className="max-w-44" value={activeShopId ?? ""} onChange={(event) => setActiveShopId(event.target.value)}>{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</Select> : null}<div className="md:hidden"><UserMenu compact name={user?.name ?? "User"} role={user?.role ?? ""} isBusy={isBusy} onSignOut={() => void signOut()} onChangePassword={() => setPasswordSheetOpen(true)} /></div></div></div></header>
      <main className={`pb-[calc(5rem+env(safe-area-inset-bottom))] transition-[padding] duration-150 ease-out motion-reduce:transition-none md:pb-0 ${sidebarExpanded ? "md:pl-60" : "md:pl-16"}`}><Outlet /></main>
       <nav className={`fixed bottom-0 left-0 right-0 z-40 grid ${user?.role === "admin" ? "grid-cols-5" : "grid-cols-4"} border-t border-rule bg-bg pb-[env(safe-area-inset-bottom)] md:hidden`} aria-label="Primary navigation">{navItems.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === "/"} onClick={(event) => guardSettingsNavigation(event, to)} className={({ isActive }) => `flex min-h-16 flex-col items-center justify-center gap-1 text-xs font-semibold ${isActive ? "bg-fg text-bg" : "text-muted"}`}><Icon className="size-5" strokeWidth={1.8} />{label}</NavLink>)}</nav>
      <ChangePasswordSheet open={passwordSheetOpen} onClose={() => setPasswordSheetOpen(false)} />
    </div>
  );
}

function AppErrorBoundary({ children }: { children: ReactNode }) {
  const { show } = useToast();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) show("Something went wrong. Try again.");
  }, [failed, show]);
  if (failed) return <AuthErrorPage />;
  return <ErrorBoundary onError={() => setFailed(true)}>{children}</ErrorBoundary>;
}

class ErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } { return { hasError: true }; }
  componentDidCatch(): void { this.props.onError(); }
  render(): ReactNode { return this.state.hasError ? null : this.props.children; }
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
            <Route path="settings" element={<SettingsWorkspacePage />} />
            <Route path="settings/shops" element={<SettingsWorkspacePage />} />
            <Route path="settings/users" element={<SettingsWorkspacePage />} />
            <Route path="settings/categories" element={<SettingsWorkspacePage />} />
            <Route path="settings/branding" element={<SettingsWorkspacePage />} />
            <Route path="settings/data-audit" element={<SettingsWorkspacePage />} />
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
    <ToastProvider>
      <ThemeProvider>
        <PwaStatus />
        <AuthProvider>
          <BrowserRouter>
            <AppErrorBoundary>
              <AppRoutes />
            </AppErrorBoundary>
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </ToastProvider>
  );
}

export default App;
