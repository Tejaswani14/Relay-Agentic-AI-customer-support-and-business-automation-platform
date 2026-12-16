import { Suspense, lazy, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Spinner, ToastProvider, TooltipProvider } from "./components/ui";
import { LoginPage } from "./pages/LoginPage";
import { SupportAppProvider, useSupportApp } from "./services/ServiceContext";
import type { UserRole } from "./services/supportService";

const HelpHomePage = lazy(() =>
  import("./pages/HelpHomePage").then((m) => ({ default: m.HelpHomePage }))
);
const ConversationPage = lazy(() =>
  import("./pages/ConversationPage").then((m) => ({ default: m.ConversationPage }))
);
const TicketsPage = lazy(() =>
  import("./pages/TicketsPage").then((m) => ({ default: m.TicketsPage }))
);
const KnowledgePage = lazy(() =>
  import("./pages/KnowledgePage").then((m) => ({ default: m.KnowledgePage }))
);
const ReportsPage = lazy(() =>
  import("./pages/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const DeskPage = lazy(() =>
  import("./pages/DeskPage").then((m) => ({ default: m.DeskPage }))
);

const DevDesignSystemPreview = import.meta.env.DEV
  ? lazy(() => import("./dev/DesignSystemPreview"))
  : null;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function defaultRouteForRole(role: UserRole): string {
  if (role === "admin") return "/knowledge";
  if (role === "staff") return "/desk";
  return "/help";
}

function RequireRole({
  roles,
  children,
}: {
  roles: UserRole[];
  children: ReactNode;
}) {
  const { session, sessionReady } = useSupportApp();

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-6">
        <Spinner size="lg" label="Loading workspace" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!roles.includes(session.role)) {
    return <Navigate to={defaultRouteForRole(session.role)} replace />;
  }

  return <>{children}</>;
}

function DefaultRedirect() {
  const { session, sessionReady } = useSupportApp();

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-6">
        <Spinner size="lg" label="Checking session" />
      </div>
    );
  }

  return <Navigate to={session ? defaultRouteForRole(session.role) : "/login"} replace />;
}

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--canvas)] p-6">
      <Spinner size="lg" label="Loading workspace" />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        <Route path="/" element={<DefaultRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/help"
          element={
            <RequireRole roles={["shopper"]}>
              <HelpHomePage />
            </RequireRole>
          }
        />
        <Route
          path="/help/:id"
          element={
            <RequireRole roles={["shopper"]}>
              <ConversationPage />
            </RequireRole>
          }
        />
        <Route
          path="/tickets"
          element={
            <RequireRole roles={["shopper"]}>
              <TicketsPage />
            </RequireRole>
          }
        />
        <Route
          path="/knowledge"
          element={
            <RequireRole roles={["admin"]}>
              <KnowledgePage />
            </RequireRole>
          }
        />
        <Route
          path="/reports"
          element={
            <RequireRole roles={["admin"]}>
              <ReportsPage />
            </RequireRole>
          }
        />
        <Route
          path="/desk"
          element={
            <RequireRole roles={["staff"]}>
              <DeskPage />
            </RequireRole>
          }
        />
        {import.meta.env.DEV && DevDesignSystemPreview && (
          <Route path="/design-system" element={<DevDesignSystemPreview />} />
        )}
        <Route path="*" element={<DefaultRedirect />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <SupportAppProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </SupportAppProvider>
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
