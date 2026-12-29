import { useEffect, useRef } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppUpdateWatcher } from "./components/AppUpdateWatcher";
import { Layout } from "./components/Layout";
import { ActiveMemberRoute, GuestOnlyRoute, NotFoundPage, OperatorRoute, ProtectedRoute } from "./components/RouteGuards";
import { ErrorBoundary, ScrollToTop } from "./components/ui/ErrorBoundary";
import { captureMetaAttributionFromUrl } from "./lib/metaAttribution";
import { trackMetaPageView } from "./lib/metaPixel";
import { captureReferralFromSearch } from "./lib/referral";
import { SystemConfigPage } from "./pages/admin/SystemConfigPage";
import { TelemetryPage } from "./pages/admin/TelemetryPage";
import { UserDetailPage } from "./pages/admin/UserDetailPage";
import { UsersPage } from "./pages/admin/UsersPage";
import { CardAndWhatsAppPage } from "./pages/CardAndWhatsAppPage";
import { CirclePage } from "./pages/CirclePage";
import { DashboardPage } from "./pages/DashboardPage";
import { DirectoryPage } from "./pages/DirectoryPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { HomePage } from "./pages/HomePage";
import { JoinPage } from "./pages/JoinPage";
import { LoginPage } from "./pages/LoginPage";
import { OperatorPage } from "./pages/OperatorPage";
import { PaymentVerifyPage } from "./pages/PaymentVerifyPage";
import { ProfilePage } from "./pages/ProfilePage";
import { TransparencyPage } from "./pages/TransparencyPage";
import { WalletPage } from "./pages/WalletPage";

function GlobalParamAndPixelTracker() {
  const { pathname, search } = useLocation();
  const initialMountRef = useRef(true);

  useEffect(() => {
    if (search) {
      captureReferralFromSearch(search);
      captureMetaAttributionFromUrl(search);
    }
  }, [search]);

  useEffect(() => {
    if (initialMountRef.current) {
      initialMountRef.current = false;
      return;
    }
    trackMetaPageView();
  }, [pathname]);

  return null;
}

export default function App() {
  return (
    <>
      <AppUpdateWatcher />
      <GlobalParamAndPixelTracker />
      <ErrorBoundary>
        <ScrollToTop />
        <Layout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/transparency" element={<TransparencyPage />} />
          <Route path="/draws" element={<Navigate to="/" replace />} />
          <Route path="/directory" element={<DirectoryPage />} />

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
        </Layout>
      </ErrorBoundary>
    </>
  );
}
