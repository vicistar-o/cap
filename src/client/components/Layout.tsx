import React, { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Award,
  BookOpen,
  ChevronDown,
  Home,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { sanitizeReferralCode } from "../../shared/format";
import { PROGRAM_RULES, formatNgn } from "../../shared/tiers";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { getJoinHref, useStoredReferralCode } from "../lib/referral";
import { MobileBottomNav } from "./MobileBottomNav";
import { SealMark, TierBadge } from "./SealMark";

export function Layout({ children }: { children: React.ReactNode }) {
  const { member, logout } = useAuth();
  const { config } = useSystemConfig();
  const location = useLocation();
  const storedRef = useStoredReferralCode();
  const searchParams = new URLSearchParams(location.search);
  const urlRef = sanitizeReferralCode(searchParams.get("ref") || searchParams.get("referral"));
  const joinHref = getJoinHref(urlRef.length >= 3 ? urlRef : storedRef, false);
  const minPayoutNgn = config?.rules.minPayoutNgn ?? PROGRAM_RULES.MIN_PAYOUT_NGN;
  const isAdminRoute = location.pathname.startsWith("/operator");
  const isActiveMember = member?.status === "active";
  const isAuthPage =
    location.pathname === "/join" ||
    location.pathname === "/login" ||
    location.pathname === "/forgot-password" ||
    (location.pathname === "/dashboard" && Boolean(member) && !isActiveMember);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState<"community" | "account" | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (isAdminRoute) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        setMenuOpen(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAdminRoute]);

  if (isAdminRoute) {
    return <>{children}</>;
  }

  const publicNav = [
    { to: "/", label: "Home", icon: Home },
    { to: "/transparency", label: "How It Works", icon: BookOpen },
    { to: "/directory", label: "Shops", icon: Store },
  ];

  const memberPrimaryNav = [
    { to: "/dashboard", label: "Today" },
    { to: "/card", label: "My Card" },
    { to: "/circle", label: "My Circle" },
    { to: "/wallet", label: "Money" },
  ];

  const handleLogout = async () => {
    setMenuOpen(null);
    setMobileOpen(false);
    await logout();
    navigate("/");
  };

  return (
    <div className="min-h-screen flex flex-col bg-ivory text-ink">
      <header className="no-print sticky top-0 z-40 bg-ivory/95 backdrop-blur border-b border-border-warm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-[72px] sm:h-20 flex items-center justify-between gap-3">
          {/* Logo (goes to /dashboard when signed in) — never squishes mobile hamburger */}
          <Link
            to={member ? "/dashboard" : "/"}
            className="flex items-center gap-2.5 min-w-0 shrink"
            onClick={() => {
              setMobileOpen(false);
              setMenuOpen(null);
            }}
          >
            <SealMark size={38} />
            <div className="leading-tight min-w-0">
              <div className="font-display font-bold text-base sm:text-xl text-emerald-deep tracking-tight truncate">
                Community Agent Program
              </div>
              <div className="hidden sm:block text-sm text-ink-muted font-medium truncate">
                The hand that works. The hand that earns.
              </div>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1 shrink-0" aria-label="Primary">
            {isActiveMember ? (
              <>
                {memberPrimaryNav.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `px-3.5 py-2 rounded-lg text-[15px] font-semibold whitespace-nowrap transition-colors ${
                        isActive ? "bg-emerald-deep text-white" : "text-ink hover:bg-emerald-soft hover:text-emerald-deep"
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}

                {/* Community dropdown so signed-in members NEVER lose public trust/community pages */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuOpen((m) => (m === "community" ? null : "community"))}
                    aria-expanded={menuOpen === "community"}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-[15px] font-semibold whitespace-nowrap text-ink hover:bg-emerald-soft hover:text-emerald-deep cursor-pointer"
                  >
                    Community
                    <ChevronDown className="w-4 h-4" />
                  </button>
                  {menuOpen === "community" && (
                    <div
                      className="absolute right-0 mt-2 w-60 card-raised p-2 space-y-0.5 z-50"
                      onMouseLeave={() => setMenuOpen(null)}
                    >
                      <Link
                        to="/directory"
                        onClick={() => setMenuOpen(null)}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold text-ink hover:bg-parchment"
                      >
                        <Store className="w-4 h-4 text-emerald-deep" /> Member Shops Directory
                      </Link>
                      <Link
                        to="/transparency"
                        onClick={() => setMenuOpen(null)}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold text-ink hover:bg-parchment"
                      >
                        <BookOpen className="w-4 h-4 text-emerald-deep" /> How It Works
                      </Link>
                    </div>
                  )}
                </div>
              </>
            ) : !member ? (
              publicNav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) =>
                    `px-3.5 py-2 rounded-lg text-[15px] font-semibold whitespace-nowrap transition-colors ${
                      isActive ? "bg-emerald-deep text-white" : "text-ink hover:bg-emerald-soft hover:text-emerald-deep"
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))
            ) : null}
          </nav>

          {/* Desktop Right Actions */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            {member && isActiveMember ? (
              <div className="relative pl-2 border-l border-border-warm">
                <button
                  type="button"
                  onClick={() => setMenuOpen((m) => (m === "account" ? null : "account"))}
                  aria-expanded={menuOpen === "account"}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-parchment cursor-pointer"
                >
                  <TierBadge tier={member.tier} />
                  <ChevronDown className="w-4 h-4 text-ink-muted" />
                </button>
                {menuOpen === "account" && (
                  <div
                    className="absolute right-0 mt-2 w-64 card-raised p-2 space-y-0.5 z-50"
                    onMouseLeave={() => setMenuOpen(null)}
                  >
                    <div className="px-3 py-2 border-b border-border-warm mb-1">
                      <div className="font-semibold text-sm text-ink truncate">{member.full_name}</div>
                      <div className="text-xs text-ink-muted num">{member.member_code}</div>
                    </div>
                    <Link
                      to="/profile"
                      onClick={() => setMenuOpen(null)}
                      className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold text-ink hover:bg-parchment"
                    >
                      <Settings className="w-4 h-4 text-emerald-deep" /> My Shop, Profile &amp; Password
                    </Link>
                    {member.role === "operator" && (
                      <Link
                        to="/operator/users"
                        onClick={() => setMenuOpen(null)}
                        className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold text-ink hover:bg-parchment"
                      >
                        <ShieldCheck className="w-4 h-4 text-gold-ink" /> Admin Console
                      </Link>
                    )}
                    <div className="border-t border-border-warm my-1" />
                    <button
                      type="button"
                      onClick={() => void handleLogout()}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold text-crimson hover:bg-crimson-soft cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : member ? (
              <>
                {member.role === "operator" && (
                  <Link to="/operator/users" className="btn-secondary btn-sm">
                    <ShieldCheck className="w-4 h-4 text-gold-ink" /> Admin Console
                  </Link>
                )}
                <button type="button" onClick={() => void handleLogout()} className="btn-secondary btn-sm cursor-pointer">
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-secondary btn-sm">
                  Sign In
                </Link>
                <Link to={joinHref} className="btn-primary btn-sm">
                  Join a Circle
                </Link>
              </>
            )}
          </div>

          {/* Mobile Right Control */}
          {!isActiveMember && (
            <button
              type="button"
              className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-xl border border-border-warm bg-paper text-emerald-deep shrink-0 cursor-pointer"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
            >
              {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          )}
        </div>

        {/* Mobile menu drawer (signed-out OR unpaid accounts) */}
        {!isActiveMember && mobileOpen && (
          <div className="lg:hidden border-t border-border-warm bg-paper px-4 py-4 space-y-2 shadow-lg">
            {member ? (
              <>
                <div className="px-4 py-2 border-b border-border-warm mb-1">
                  <div className="font-semibold text-base text-ink break-words">{member.full_name}</div>
                  <div className="text-xs text-ink-muted font-mono">{member.member_code}</div>
                </div>
                {member.role === "operator" && (
                  <Link
                    to="/operator/users"
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-3 px-4 py-3.5 rounded-xl font-semibold text-base text-ink hover:bg-parchment"
                  >
                    <ShieldCheck className="w-5 h-5 text-gold-ink shrink-0" />
                    Admin Console
                  </Link>
                )}
                <button type="button" onClick={() => void handleLogout()} className="btn-danger w-full">
                  <LogOut className="w-5 h-5" /> Sign Out
                </button>
              </>
            ) : (
              <>
                {publicNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.to === "/"}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-4 py-3.5 rounded-xl font-semibold text-base ${
                          isActive ? "bg-emerald-deep text-white" : "text-ink hover:bg-parchment"
                        }`
                      }
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      {item.label}
                    </NavLink>
                  );
                })}
                <div className="pt-3 border-t border-border-warm flex flex-col gap-2.5">
                  <Link to={joinHref} onClick={() => setMobileOpen(false)} className="btn-primary w-full">
                    Create Your Free Account
                  </Link>
                  <Link to="/login" onClick={() => setMobileOpen(false)} className="btn-secondary w-full">
                    Sign In to My Account
                  </Link>
                </div>
              </>
            )}
          </div>
        )}
      </header>

      <main className={`flex-1 ${isActiveMember ? "pb-20 lg:pb-0" : ""}`}>{children}</main>

      <MobileBottomNav />

      {!isAuthPage && (
        <footer className={`no-print bg-emerald-band text-[#E9E4D8] mt-12 border-t border-emerald-deep ${isActiveMember ? "mb-16 lg:mb-0" : ""}`}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid gap-8 md:grid-cols-3">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <SealMark size={38} variant="gold" />
              <div className="font-display font-bold text-lg text-white">Community Agent Program</div>
            </div>
            <p className="text-sm leading-relaxed text-[#CFD8D3]">
              A dignified cooperation circle built for Nigerians aged 51 and above — traders, retirees, church
              fellowships, and market associations.
            </p>
          </div>

          <div className="space-y-2 text-sm">
            <div className="font-semibold text-white uppercase tracking-wider text-xs mb-3">Explore</div>
            <Link to="/transparency" className="block hover:text-white hover:underline py-0.5">
              How It Works &amp; Rules
            </Link>
            <Link to="/directory" className="block hover:text-white hover:underline py-0.5">
              Member Shops Directory
            </Link>
            {member ? (
              <Link to="/profile" className="block hover:text-white hover:underline py-0.5">
                My Shop &amp; Profile
              </Link>
            ) : (
              <>
                <Link to={joinHref} className="block hover:text-white hover:underline py-0.5">
                  Join a Circle
                </Link>
                <Link to="/login" className="block hover:text-white hover:underline py-0.5">
                  Returning Agent Sign In
                </Link>
              </>
            )}
          </div>

          <div className="space-y-2.5 text-sm text-[#CFD8D3]">
            <div className="font-semibold text-white uppercase tracking-wider text-xs mb-3">Our Promise</div>
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-gold-highlight shrink-0" />
              <span>Wednesday payday · {formatNgn(minPayoutNgn)} minimum</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-gold-highlight shrink-0" />
              <span>Open rules · Verified member standing</span>
            </div>
            <p className="pt-1 text-xs text-[#A5B8B0]">
              Payments powered by Korapay (NGN bank transfer &amp; card). One phone number = one Agent ID.
            </p>
          </div>
        </div>
      </footer>
      )}
    </div>
  );
}
