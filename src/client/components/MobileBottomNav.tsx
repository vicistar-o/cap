import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  BookOpen,
  CreditCard,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  Settings,
  ShieldCheck,
  Store,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { triggerHaptic } from "../lib/haptics";
import { TierBadge } from "./SealMark";

export function MobileBottomNav() {
  const { member, logout } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  const navigate = useNavigate();

  if (!member || member.status !== "active") return null;

  const tabs = [
    { to: "/dashboard", label: "Today", icon: LayoutDashboard },
    { to: "/card", label: "My Card", icon: CreditCard },
    { to: "/circle", label: "Circle", icon: Users },
    { to: "/wallet", label: "Money", icon: Wallet },
  ];

  const handleLogout = async () => {
    triggerHaptic("medium");
    setMoreOpen(false);
    await logout();
    navigate("/");
  };

  return (
    <>
      <div
        className="no-print lg:hidden fixed inset-x-0 z-40 pointer-events-none flex justify-center px-3"
        style={{ bottom: "max(0.65rem, env(safe-area-inset-bottom, 0px))" }}
      >
        <nav
          aria-label="Member navigation"
          className="pointer-events-auto w-full max-w-[430px] rounded-[24px] bg-paper/95 backdrop-blur border border-border-warm px-2 py-1.5"
          style={{ boxShadow: "0 12px 32px -10px rgba(14, 75, 58, 0.22)" }}
        >
          <div className="grid grid-cols-5 items-center">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  onClick={() => {
                    triggerHaptic("light");
                    setMoreOpen(false);
                  }}
                  className={({ isActive }) =>
                    `relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[11px] transition-all active:scale-95 ${
                      isActive ? "text-emerald-deep font-bold" : "text-ink-muted font-medium"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={`w-5 h-5 transition-transform ${isActive ? "scale-105 text-emerald-deep stroke-[2.2]" : "stroke-[1.9]"}`} />
                      <span>{tab.label}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 h-1 w-5 rounded-full bg-gold"
                        />
                      )}
                    </>
                  )}
                </NavLink>
              );
            })}
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setMoreOpen(true);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[11px] transition-all active:scale-95 cursor-pointer ${
                moreOpen ? "text-emerald-deep font-bold" : "text-ink-muted font-medium"
              }`}
              aria-label="More options"
            >
              <MoreHorizontal className="w-5 h-5 stroke-[1.9]" />
              <span>More</span>
            </button>
          </div>
        </nav>
      </div>

      {/* Bottom Sheet for Community, Profile, Help & Operator */}
      {moreOpen && (
        <div
          className="no-print lg:hidden fixed inset-0 z-50 flex items-end bg-ink/45 backdrop-blur-[2px]"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full bg-paper rounded-t-3xl border-t border-border-warm p-5 pb-safe space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-warm pb-3">
              <div className="min-w-0">
                <div className="font-semibold text-base text-ink truncate">{member.full_name}</div>
                <div className="text-sm text-ink-muted num">{member.member_code}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <TierBadge tier={member.tier} />
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="p-2 rounded-xl text-ink-muted hover:bg-parchment cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              {[
                { to: "/directory", label: "Member Shops Directory", icon: Store },
                { to: "/transparency", label: "How It Works (Transparency)", icon: BookOpen },
                { to: "/profile", label: "My Shop, Profile & Password", icon: Settings },
                ...(member.role === "operator" ? [{ to: "/operator/users", label: "Admin Console", icon: ShieldCheck }] : []),
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => {
                      triggerHaptic("light");
                      setMoreOpen(false);
                    }}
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
            </div>

            <button type="button" onClick={() => void handleLogout()} className="btn-danger w-full">
              <LogOut className="w-5 h-5" />
              Sign Out
            </button>
          </div>
        </div>
      )}
    </>
  );
}
