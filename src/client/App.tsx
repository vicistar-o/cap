import { Suspense, lazy, useEffect, useRef } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { getRouteSeo } from "../shared/seo";
import { AppUpdateWatcher } from "./components/AppUpdateWatcher";
import { Layout } from "./components/Layout";
import { ActiveMemberRoute, GuestOnlyRoute, NotFoundPage, OperatorRoute, ProtectedRoute } from "./components/RouteGuards";
import { PageLoadingSkeleton } from "./components/ui/AsyncState";
import { ErrorBoundary, ScrollToTop } from "./components/ui/ErrorBoundary";
import { captureMetaAttributionFromUrl } from "./lib/metaAttribution";
import { trackMetaPageView } from "./lib/metaPixel";
import { captureReferralFromSearch } from "./lib/referral";
import { DirectoryPage } from "./pages/DirectoryPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { HomePage } from "./pages/HomePage";
import { JoinPage } from "./pages/JoinPage";
import { LoginPage } from "./pages/LoginPage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { TermsPage } from "./pages/TermsPage";
import { TransparencyPage } from "./pages/TransparencyPage";

// Code-split authenticated & operator pages so cold public visitors never download gated tier/admin chunks
const DashboardPage = lazy(() => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const CardAndWhatsAppPage = lazy(() =>
  import("./pages/CardAndWhatsAppPage").then((m) => ({ default: m.CardAndWhatsAppPage })),
);
const CirclePage = lazy(() => import("./pages/CirclePage").then((m) => ({ default: m.CirclePage })));
const WalletPage = lazy(() => import("./pages/WalletPage").then((m) => ({ default: m.WalletPage })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const PaymentVerifyPage = lazy(() =>
  import("./pages/PaymentVerifyPage").then((m) => ({ default: m.PaymentVerifyPage })),
);
const OperatorPage = lazy(() => import("./pages/OperatorPage").then((m) => ({ default: m.OperatorPage })));
const UsersPage = lazy(() => import("./pages/admin/UsersPage").then((m) => ({ default: m.UsersPage })));
const UserDetailPage = lazy(() => import("./pages/admin/UserDetailPage").then((m) => ({ default: m.UserDetailPage })));
const TelemetryPage = lazy(() => import("./pages/admin/TelemetryPage").then((m) => ({ default: m.TelemetryPage })));
const SystemConfigPage = lazy(() =>
  import("./pages/admin/SystemConfigPage").then((m) => ({ default: m.SystemConfigPage })),
);

function GlobalParamAndPixelTracker() {
  const { pathname, search } = useLocation();
  const initialSearchRef = useRef(true);
  const initialViewRef = useRef(true);

  useEffect(() => {
    const seo = getRouteSeo(pathname);
    document.title = seo.title;
  }, [pathname]);

  useEffect(() => {
    if (initialSearchRef.current) {
      initialSearchRef.current = false;
      return;
    }
    if (search) {
      captureReferralFromSearch(search);
      captureMetaAttributionFromUrl(search);
    }
  }, [search]);

  useEffect(() => {
    if (initialViewRef.current) {
      initialViewRef.current = false;
      return;
    }
    if (pathname.startsWith("/operator")) {
      return;
    }
    trackMetaPageView();
  }, [pathname]);

  return null;
}

function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const { pathname, search } = useLocation();
  return <ErrorBoundary resetKey={`${pathname}${search}`}>{children}</ErrorBoundary>;
}

export default function App() {
  return (
    <>
      <AppUpdateWatcher />
      <GlobalParamAndPixelTracker />
      <RouteErrorBoundary>
        <ScrollToTop />
        <Layout>
          <Suspense fallback={<PageLoadingSkeleton message="Loading page..." />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/transparency" element={<TransparencyPage />} />
              <Route path="/draws" element={<Navigate to="/" replace />} />
              <Route path="/directory" element={<DirectoryPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />

              <Route
                path="/join"
                element={
                  <GuestOnlyRoute>
                    <JoinPage />
                  </GuestOnlyRoute>
                }
              />
              <Route
                path="/login"
                element={
                  <GuestOnlyRoute>
                    <LoginPage />
                  </GuestOnlyRoute>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <GuestOnlyRoute>
                    <ForgotPasswordPage />
                  </GuestOnlyRoute>
                }
              />

              <Route
                path="/payment/verify"
                element={
                  <ProtectedRoute>
                    <PaymentVerifyPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/card"
                element={
                  <ActiveMemberRoute>
                    <CardAndWhatsAppPage />
                  </ActiveMemberRoute>
                }
              />
              <Route
                path="/circle"
                element={
                  <ActiveMemberRoute>
                    <CirclePage />
                  </ActiveMemberRoute>
                }
              />
              <Route
                path="/wallet"
                element={
                  <ActiveMemberRoute>
                    <WalletPage />
                  </ActiveMemberRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ActiveMemberRoute>
                    <ProfilePage />
                  </ActiveMemberRoute>
                }
              />

              <Route
                path="/operator"
                element={
                  <OperatorRoute>
                    <Navigate to="/operator/users" replace />
                  </OperatorRoute>
                }
              />
              <Route
                path="/operator/users"
                element={
                  <OperatorRoute>
                    <UsersPage />
                  </OperatorRoute>
                }
              />
              <Route
                path="/operator/users/:memberId"
                element={
                  <OperatorRoute>
                    <UserDetailPage />
                  </OperatorRoute>
                }
              />
              <Route
                path="/operator/telemetry"
                element={
                  <OperatorRoute>
                    <TelemetryPage />
                  </OperatorRoute>
                }
              />
              <Route
                path="/operator/overview"
                element={
                  <OperatorRoute>
                    <OperatorPage />
                  </OperatorRoute>
                }
              />
              <Route
                path="/operator/operations"
                element={
                  <OperatorRoute>
                    <Navigate to="/operator/overview" replace />
                  </OperatorRoute>
                }
              />
              <Route
                path="/operator/config"
                element={
                  <OperatorRoute>
                    <SystemConfigPage />
                  </OperatorRoute>
                }
              />

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </Layout>
      </RouteErrorBoundary>
    </>
  );
}
