import React from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, Compass, LogOut, ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useMetaConversionSync } from "../hooks/useMetaConversionSync";
import { getSafeRedirectPath } from "../lib/navigation";
import { PageLoadingSkeleton } from "./ui/AsyncState";

export function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  const { member, loading } = useAuth();
  const [searchParams] = useSearchParams();

  if (loading) {
    return <PageLoadingSkeleton message="Checking your account..." />;
  }
  if (member) {
    const dest = getSafeRedirectPath(searchParams.get("next"), "/dashboard");
    return <Navigate to={dest} replace />;
  }
  return <>{children}</>;
}

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { member, loading, logout } = useAuth();
  const location = useLocation();
  useMetaConversionSync(member);

  if (loading) {
    return <PageLoadingSkeleton message="Loading your account..." />;
  }
  if (!member) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  if (member.status === "suspended") {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-crimson-soft text-crimson flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h1 className="font-display text-3xl font-semibold text-crimson">Account Paused</h1>
        <p className="text-base text-ink-muted">
          Your account is currently paused. Please contact a Community Agent Program operator to have it reviewed.
        </p>
        <div className="flex justify-center pt-2">
          <button type="button" onClick={() => void logout()} className="btn-secondary">
            <LogOut className="w-5 h-5" /> Sign Out
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

/** Keeps unpaid (pending_payment) accounts focused on level selection & activation at /dashboard */
export function ActiveMemberRoute({ children }: { children: React.ReactNode }) {
  const { member, loading } = useAuth();
  return (
    <ProtectedRoute>
      {loading || !member ? null : member.status !== "active" ? (
        <Navigate to="/dashboard" replace />
      ) : (
        <>{children}</>
      )}
    </ProtectedRoute>
  );
}

export function OperatorRoute({ children }: { children: React.ReactNode }) {
  const { member, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <PageLoadingSkeleton message="Verifying operator access..." />;
  }
  if (!member) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (member.role !== "operator") {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-crimson-soft text-crimson flex items-center justify-center mx-auto">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h1 className="font-display text-3xl font-semibold text-crimson">Operator Access Required</h1>
        <p className="text-base text-ink-muted">
          This area is reserved for Community Agent Program operators. Your member dashboard is ready below.
        </p>
        <div className="pt-2">
          <Link to="/dashboard" className="btn-primary">
            <ArrowLeft className="w-5 h-5" /> Back to My Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

export function NotFoundPage() {
  const { member } = useAuth();
  return (
    <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
      <div className="w-14 h-14 rounded-2xl bg-emerald-soft text-emerald-deep flex items-center justify-center mx-auto">
        <Compass className="w-7 h-7" />
      </div>
      <h1 className="font-display text-3xl font-semibold text-emerald-deep">Page Not Found</h1>
      <p className="text-base text-ink-muted">
        We could not find the page you opened. Let&apos;s take you back safely.
      </p>
      <div className="pt-2">
        <Link to={member ? "/dashboard" : "/"} className="btn-primary">
          <ArrowLeft className="w-5 h-5" /> {member ? "Go to My Dashboard" : "Go to Home Page"}
        </Link>
      </div>
    </div>
  );
}
