import React, { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { formatNigerianPhone } from "../../shared/phone";
import { useAuth } from "../context/AuthContext";
import { triggerHaptic } from "../lib/haptics";
import { unwindAllActiveLadders, useOverlayBackGuard } from "../lib/historyGuard";
import { SealMark } from "../components/SealMark";

export type ConfigSection = "rules" | "tiers" | "rewards" | "meta";

export type AdminRouteKey = "users" | "telemetry" | "overview" | "config";

interface AdminNavItem {
  key: AdminRouteKey;
  to: string;
  label: string;
  mobileLabel: string;
  icon: typeof Users;
}

const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  { key: "users", to: "/operator/users", label: "Members", mobileLabel: "Members", icon: Users },
  {
    key: "telemetry",
    to: "/operator/telemetry",
    label: "Funnel & Telemetry",
    mobileLabel: "Funnel",
    icon: Activity,
  },
  {
    key: "overview",
    to: "/operator/overview",
    label: "Operations",
    mobileLabel: "Ops",
    icon: LayoutDashboard,
  },
  {
    key: "config",
    to: "/operator/config",
    label: "System Config",
    mobileLabel: "Config",
    icon: SlidersHorizontal,
  },
];

function resolveActiveRoute(pathname: string): AdminRouteKey {
  if (pathname.startsWith("/operator/telemetry")) return "telemetry";
  if (pathname.startsWith("/operator/overview") || pathname.startsWith("/operator/operations")) {
    return "overview";
  }
  if (pathname.startsWith("/operator/config")) return "config";
  return "users";
}

function resolveDefaultTitle(pathname: string, activeRoute: AdminRouteKey): string {
  if (/^\/operator\/users\/[^/]+/.test(pathname)) return "Member Profile";
  switch (activeRoute) {
    case "telemetry":
      return "Funnel Insights";
    case "overview":
      return "Operations";
    case "config":
      return "System Config";
    default:
      return "Members";
  }
}

export interface AdminLayoutProps {
  children: React.ReactNode;
  /** Optional mobile header title; auto-derived from the active route if omitted. */
  pageTitle?: string;
  /** Optional right-side badge or action rendered inside the mobile compact header. */
  headerBadge?: React.ReactNode;
  /** Alias for headerBadge for flexible page integration. */
  headerRight?: React.ReactNode;
  /** Optional explicit back link shown on the left of the mobile header (e.g., on member detail). */
  backTo?: string;
  /** Accessible label for the optional mobile back link. */
  backLabel?: string;
  /** Override active navigation tab if needed. */
  activeRoute?: AdminRouteKey;
  /** Override main container max-width class (defaults to max-w-6xl). */
  maxWidthClass?: string;
  /** Contextual System Config section props (kept backward compatible). */
  activeSection?: ConfigSection;
  onSectionChange?: (section: ConfigSection) => void;
  hasUnsavedChanges?: boolean;
}

export function AdminLayout({
  children,
  pageTitle,
  headerBadge,
  headerRight,
  backTo,
  backLabel = "Back",
  activeRoute: activeRouteProp,
  maxWidthClass = "max-w-6xl",
  activeSection,
  onSectionChange,
  hasUnsavedChanges,
}: AdminLayoutProps) {
  const { member, logout } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [prevPathname, setPrevPathname] = useState(location.pathname);

  if (prevPathname !== location.pathname) {
    setPrevPathname(location.pathname);
    setDrawerOpen(false);
  }

  useOverlayBackGuard(drawerOpen, () => setDrawerOpen(false), {
    id: "admin-drawer",
  });

  const activeRoute = activeRouteProp ?? resolveActiveRoute(location.pathname);
  const mobileTitle = pageTitle ?? resolveDefaultTitle(location.pathname, activeRoute);
  const rightSlot = headerRight ?? headerBadge;
  const showDraftPill = !rightSlot && (hasUnsavedChanges !== undefined || activeRoute === "config");
  const isConfigActive = activeRoute === "config";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  const handleGuardedNav = (e: React.MouseEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const target = e.target as HTMLElement | null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href");
    if (!href || !href.startsWith("/") || href.startsWith("//")) return;
    if (href === `${location.pathname}${location.search}`) {
      setDrawerOpen(false);
      return;
    }
    e.preventDefault();
    setDrawerOpen(false);
    void unwindAllActiveLadders().then(() => {
      navigate(href);
    });
  };

  const handleLogout = async () => {
    triggerHaptic("medium");
    setDrawerOpen(false);
    await unwindAllActiveLadders();
    await logout();
    navigate("/", { replace: true });
  };

  const sectionItems: Array<{ id: ConfigSection; label: string; icon: typeof SlidersHorizontal }> = [
    { id: "rules", label: "Rules", icon: SlidersHorizontal },
    { id: "tiers", label: "Tiers", icon: Layers },
    { id: "rewards", label: "Rewards", icon: Sparkles },
    { id: "meta", label: "Meta Ads", icon: Megaphone },
  ];

  const SidebarContent = (
    <div className="h-full flex flex-col bg-emerald-band text-white">
      {/* Brand header */}
      <div className="px-5 pt-6 pb-5 border-b border-white/10 flex items-start justify-between gap-2">
        <Link
          to="/operator/users"
          onClick={() => {
            triggerHaptic("light");
            setDrawerOpen(false);
          }}
          className="flex items-center gap-3 min-w-0"
        >
          <SealMark size={38} variant="gold" />
          <div className="min-w-0 leading-tight">
            <div className="font-display font-bold text-lg text-white break-words">CAP Admin</div>
            <div className="text-xs text-[#C7D4CD]">Program Controls</div>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="Close admin menu"
          className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Primary Admin Navigation */}
      <nav className="flex-1 px-3.5 py-5 space-y-5 overflow-y-auto" aria-label="Admin navigation">
        <div className="space-y-1.5">
          <div className="px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[#9FB4AA]">
            Management
          </div>
          {ADMIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.key;
            return (
              <NavLink
                key={item.key}
                to={item.to}
                onClick={() => {
                  triggerHaptic("light");
                  setDrawerOpen(false);
                }}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 min-h-[46px] px-3.5 py-2.5 rounded-xl font-semibold text-sm leading-snug transition-colors ${
                  active
                    ? "bg-gold-cta text-white shadow-sm"
                    : "text-[#D8E1DC] hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="break-words">{item.label}</span>
              </NavLink>
            );
          })}
        </div>

        {/* Contextual section jump inside System Config */}
        {isConfigActive && onSectionChange && (
          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[#9FB4AA]">
              Config Sections
            </div>
            {sectionItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    onSectionChange(item.id);
                    setDrawerOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer text-left ${
                    active
                      ? "bg-white/15 text-gold-highlight"
                      : "text-[#D8E1DC] hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Operator Footer */}
      <div className="px-4 py-4 pb-safe border-t border-white/10 space-y-3">
        {member && (
          <div className="rounded-xl bg-white/10 px-3.5 py-2.5 space-y-0.5">
            <div className="text-sm font-semibold text-white break-words leading-snug">
              {member.full_name}
            </div>
            <div className="text-xs text-[#C7D4CD] num">{formatNigerianPhone(member.phone_e164)}</div>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Link
            to="/dashboard"
            onClick={() => setDrawerOpen(false)}
            className="flex items-center gap-2.5 min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold text-[#E5ECE8] hover:bg-white/10 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Open Member App</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center gap-2.5 min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold text-[#F6C8C8] hover:bg-white/10 transition-colors cursor-pointer text-left"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-ivory text-ink flex overflow-x-clip">
      {/* Desktop Fixed Side Panel */}
      <aside
        onClickCapture={handleGuardedNav}
        className="hidden lg:block lg:fixed lg:inset-y-0 lg:left-0 lg:w-[268px] z-30 shadow-xl"
      >
        {SidebarContent}
      </aside>

      {/* Mobile Slide-Over Side Panel Drawer */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-ink/50 backdrop-blur-[2px]"
          onClick={() => setDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
        >
          <aside
            className="w-[288px] max-w-[86vw] h-full shadow-2xl animate-step-in"
            onClick={(e) => e.stopPropagation()}
            onClickCapture={handleGuardedNav}
          >
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[268px]">
        {/* Mobile Compact Top Header */}
        <header
          onClickCapture={handleGuardedNav}
          className="lg:hidden sticky top-0 z-30 bg-ivory/95 backdrop-blur border-b border-border-warm min-h-[62px] px-3 sm:px-4 py-2 flex items-center justify-between gap-2.5"
        >
          {backTo ? (
            <Link
              to={backTo}
              onClick={() => triggerHaptic("light")}
              aria-label={backLabel}
              className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-border-warm bg-paper text-emerald-deep shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setDrawerOpen(true);
              }}
              aria-label="Open admin menu"
              className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-border-warm bg-paper text-emerald-deep shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <div className="min-w-0 flex-1 text-center px-1">
            <div className="font-display font-bold text-[1.05rem] sm:text-lg text-emerald-deep leading-tight break-words">
              {mobileTitle}
            </div>
          </div>

          {rightSlot ? (
            <div className="shrink-0 flex items-center">{rightSlot}</div>
          ) : showDraftPill ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 border whitespace-nowrap ${
                hasUnsavedChanges
                  ? "bg-gold-soft text-gold-ink border-border-gold"
                  : "bg-emerald-soft text-emerald-deep border-border-emerald"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${hasUnsavedChanges ? "bg-gold" : "bg-emerald-deep"}`}
              />
              {hasUnsavedChanges ? "Draft" : "Live"}
            </span>
          ) : (
            <div className="w-11 shrink-0" aria-hidden="true" />
          )}
        </header>

        {/* Scrollable Content */}
        <main
          className={`flex-1 px-4 sm:px-6 lg:px-8 py-5 sm:py-8 pb-28 lg:pb-14 ${maxWidthClass} w-full mx-auto min-w-0`}
        >
          {children}
        </main>
      </div>

      {/* Mobile Floating Rounded Bottom Navigation Dock */}
      <div
        className="lg:hidden fixed inset-x-0 z-40 pointer-events-none flex justify-center px-2.5 sm:px-3"
        style={{ bottom: "max(0.65rem, env(safe-area-inset-bottom, 0px))" }}
      >
        <nav
          aria-label="Admin bottom navigation"
          onClickCapture={handleGuardedNav}
          className="pointer-events-auto w-full max-w-[440px] rounded-[24px] bg-paper/95 backdrop-blur border border-border-warm px-1.5 py-1.5"
          style={{ boxShadow: "0 12px 32px -10px rgba(14, 75, 58, 0.24)" }}
        >
          <div className="grid grid-cols-5 items-center gap-0.5">
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.key;
              return (
                <NavLink
                  key={item.key}
                  to={item.to}
                  onClick={() => {
                    triggerHaptic("light");
                    setDrawerOpen(false);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[50px] py-1.5 px-1 rounded-2xl text-[11px] leading-tight transition-all active:scale-95 ${
                    active ? "text-emerald-deep font-bold" : "text-ink-muted font-medium hover:text-emerald-deep"
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 ${
                      active ? "scale-105 text-emerald-deep stroke-[2.3]" : "stroke-[1.9]"
                    }`}
                  />
                  <span className="whitespace-nowrap">{item.mobileLabel}</span>
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0.5 h-1 w-5 rounded-full bg-gold"
                    />
                  )}
                </NavLink>
              );
            })}
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setDrawerOpen(true);
              }}
              aria-label="Open admin menu"
              aria-expanded={drawerOpen}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[50px] py-1.5 px-1 rounded-2xl text-[11px] leading-tight transition-all active:scale-95 cursor-pointer ${
                drawerOpen ? "text-emerald-deep font-bold" : "text-ink-muted font-medium hover:text-emerald-deep"
              }`}
            >
              <Menu className="w-5 h-5 shrink-0 stroke-[1.9]" />
              <span className="whitespace-nowrap">Menu</span>
            </button>
          </div>
        </nav>
      </div>
    </div>
  );
}
