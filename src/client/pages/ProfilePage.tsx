import React, { useState } from "react";
import { Eye, EyeOff, KeyRound, LogOut, Store } from "lucide-react";
import { PasswordInput } from "../components/PasswordInput";
import { ToastBanner } from "../components/ui/AlertBanner";
import { PageHeader } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { ApiError, apiFetch } from "../lib/api";

export function ProfilePage() {
  const { member, refreshMember, logout } = useAuth();
  const [fullName, setFullName] = useState(member?.full_name || "");
  const [cityState, setCityState] = useState(member?.city_state || "");
  const [email, setEmail] = useState(member?.email || "");
  const [circleName, setCircleName] = useState(member?.circle_name || "");
  const [businessName, setBusinessName] = useState(member?.business_name || "");
  const [businessCategory, setBusinessCategory] = useState(member?.business_category || "");
  const [directoryListed, setDirectoryListed] = useState(member?.directory_listed !== 0);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (!member) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch("/api/member/profile", {
        method: "PUT",
        body: { fullName, cityState, email, circleName, businessName, businessCategory, directoryListed },
      });
      await refreshMember();
      setToast({ tone: "success", text: "Your shop and profile details have been saved." });
    } catch (err) {
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not save profile." });
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch("/api/auth/change-password", { body: { currentPassword, newPassword } });
      setCurrentPassword("");
      setNewPassword("");
      setToast({ tone: "success", text: "Your password has been updated." });
    } catch (err) {
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not update password." });
    } finally {
      setBusy(false);
    }
  };

  const handleLogoutAll = async () => {
    setBusy(true);
    try {
      await apiFetch("/api/auth/logout-all", { method: "POST" });
      await logout();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-7">
      <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

      <PageHeader
        title="My Shop, Profile & Password"
        subtitle="Update how your name and shop appear in the Member Shops directory."
      />

      <form onSubmit={handleSaveProfile} className="card-surface p-6 space-y-4">
        <div className="flex items-center gap-2 text-emerald-deep">
          <Store className="w-5 h-5" />
          <h2 className="font-display text-2xl font-semibold">Profile &amp; Shop Listing</h2>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2 space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="profName">Full Name</label>
            <input id="profName" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-field" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="profCity">City &amp; State</label>
            <input id="profCity" required value={cityState} onChange={(e) => setCityState(e.target.value)} className="input-field" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="profEmail">Email (for receipts)</label>
            <input id="profEmail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input-field" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="profCircle">Fellowship / Circle Name</label>
            <input id="profCircle" value={circleName} onChange={(e) => setCircleName(e.target.value)} className="input-field" />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="profBiz">Shop / Business Name</label>
            <input id="profBiz" value={businessName} onChange={(e) => setBusinessName(e.target.value)} className="input-field" />
          </div>
          <div className="sm:col-span-2 space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="profCat">Trade / Category</label>
            <input id="profCat" value={businessCategory} onChange={(e) => setBusinessCategory(e.target.value)} className="input-field" />
          </div>
        </div>

        <label className="flex items-center gap-3 text-sm font-medium text-ink cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={directoryListed}
            onChange={(e) => setDirectoryListed(e.target.checked)}
            className="w-5 h-5 accent-emerald-deep"
          />
          Show my name and shop in the Member Shops directory
        </label>

        <button type="submit" disabled={busy} className="btn-primary">
          {busy ? "Saving..." : "Save Profile Changes"}
        </button>
      </form>

      <form onSubmit={handleChangePassword} className="card-surface p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-emerald-deep">
            <KeyRound className="w-5 h-5" />
            <h2 className="font-display text-2xl font-semibold">Change Sign-In Password</h2>
          </div>
          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-border-warm bg-paper px-3 py-1 text-xs font-semibold text-emerald-deep hover:border-emerald-deep/50 cursor-pointer shrink-0"
          >
            {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showPasswords ? "Hide" : "Show"}
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="curPassword">Current password</label>
            <PasswordInput
              id="curPassword"
              value={currentPassword}
              onChange={setCurrentPassword}
              showAll={showPasswords}
              autoComplete="current-password"
              required
              placeholder="Current password"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold" htmlFor="newPassword">New password</label>
            <PasswordInput
              id="newPassword"
              value={newPassword}
              onChange={setNewPassword}
              showAll={showPasswords}
              autoComplete="new-password"
              enterKeyHint="done"
              required
              placeholder="At least 4 characters"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={busy || currentPassword.length < 4 || newPassword.length < 4}
            className="btn-secondary"
          >
            Update Password
          </button>
          <button type="button" disabled={busy} onClick={() => void handleLogoutAll()} className="btn-danger">
            <LogOut className="w-4 h-4" /> Sign Out All Devices
          </button>
        </div>
      </form>
    </div>
  );
}
