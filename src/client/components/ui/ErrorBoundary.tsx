import React, { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { AlertCircle, RefreshCw } from "lucide-react";
import { forceApplyUpdate } from "../../lib/appUpdater";

export function ScrollToTop() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const prevPathnameRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevPathnameRef.current === pathname) return;
    prevPathnameRef.current = pathname;
    if (navigationType === "POP") return;
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname, navigationType]);
  return null;
}

interface BoundaryState {
  hasError: boolean;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-crimson mx-auto" />
          <h1 className="font-display text-3xl font-semibold text-ink">Something unexpected happened</h1>
          <p className="text-base text-ink-muted">
            Your money and account details are safe. Tap below to reload the page.
          </p>
          <button type="button" onClick={() => forceApplyUpdate()} className="btn-primary">
            <RefreshCw className="w-4 h-4" />
            Reload Page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
