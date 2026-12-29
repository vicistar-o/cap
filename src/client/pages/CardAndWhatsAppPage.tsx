import React, { useEffect, useState } from "react";
import { Award, Download, Printer, Share2, Truck } from "lucide-react";
import {
  buildIntroScript,
  buildInviteMessage,
  buildPosterMessage,
  buildProofScript,
  buildWhatsAppUrl,
  getCardStatusLabel,
} from "../../shared/labels";
import { formatReadableDate } from "../../shared/schedule";
import { TIERS, formatNgn } from "../../shared/tiers";
import type { DashboardSummary } from "../../shared/types";
import { SealMark, TierBadge } from "../components/SealMark";
import { AlertBanner, ToastBanner } from "../components/ui/AlertBanner";
import { CopyButton } from "../components/ui/CopyButton";
import { PageHeader, StatusBadge, Tabs } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { ApiError, apiFetch } from "../lib/api";
import { getCanonicalOrigin } from "../lib/referral";

type CardTab = "credentials" | "whatsapp" | "delivery";

export function CardAndWhatsAppPage() {
  const { member, refreshMember } = useAuth();
  const { config } = useSystemConfig();
  const [tab, setTab] = useState<CardTab>("credentials");
  const [address, setAddress] = useState(member?.physical_card_address || "");
  const [editingAddress, setEditingAddress] = useState(!member?.physical_card_address);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [refProof, setRefProof] = useState<{ verifiedCount: number; totalInstantCashEarnedNgn: number }>({
    verifiedCount: 0,
    totalInstantCashEarnedNgn: 0,
  });

  const [refProofLoaded, setRefProofLoaded] = useState(false);

  // Lazy-fetch real referral stats only when the WhatsApp Kit tab is opened (avoids 15-query load on Credentials tab)
  useEffect(() => {
    if (!member || tab !== "whatsapp" || refProofLoaded) return;
    let cancelled = false;
    void apiFetch<DashboardSummary>("/api/member/dashboard")
      .then((res) => {
        if (!cancelled) {
          setRefProof({
            verifiedCount: res.referrals.verifiedCount,
            totalInstantCashEarnedNgn: res.referrals.totalInstantCashEarnedNgn,
          });
          setRefProofLoaded(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [member, tab, refProofLoaded]);

  if (!member) return null;

  const isElder = member.tier === "elder";
  const isActive = member.status === "active";
  const hasCertificate = member.tier === "agent" || isElder;
  const origin = getCanonicalOrigin(config?.publicBaseUrl);
  const displayHost = origin.replace(/^https?:\/\//i, "");
  const inviteUrl = `${origin}/?ref=${encodeURIComponent(member.referral_code)}`;
  const tierName = config?.tiers[member.tier].name ?? TIERS[member.tier].name;
  const starterStake = config?.tiers.starter.stakeNgn ?? TIERS.starter.stakeNgn;

  // Live-config + proof-honest scripts
  const inviteMessage = buildInviteMessage({
    fullName: member.full_name,
    tier: member.tier,
    referralCode: member.referral_code,
    inviteUrl,
    config,
  });
  const posterMessage = buildPosterMessage({
    fullName: member.full_name,
    referralCode: member.referral_code,
    inviteUrl,
    config,
  });
  const introScript = buildIntroScript({ tier: member.tier, referralCode: member.referral_code, config });
  const proofScript = buildProofScript({
    tier: member.tier,
    referralCode: member.referral_code,
    inviteUrl,
    config,
    verifiedCount: refProof.verifiedCount,
    totalInstantCashEarnedNgn: refProof.totalInstantCashEarnedNgn,
  });

  const handleDownloadCardPng = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 660;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 1080, 660);
    grad.addColorStop(0, "#0E3F31");
    grad.addColorStop(1, isElder ? "#7A5613" : "#16634D");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 660);

    ctx.strokeStyle = "#E5C98E";
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 24, 1032, 612);

    ctx.fillStyle = "#E8C77B";
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("COMMUNITY AGENT PROGRAM · NIGERIA", 70, 90, 940);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 44px Georgia, serif";
    ctx.fillText(`Official ${tierName} Card`, 70, 148, 940);

    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(70, 186);
    ctx.lineTo(1010, 186);
    ctx.stroke();

    ctx.fillStyle = "#C7DED3";
    ctx.font = "22px sans-serif";
    ctx.fillText("VERIFIED MEMBER", 70, 250, 940);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 50px Georgia, serif";
    ctx.fillText(member.full_name, 70, 314, 940);

    ctx.fillStyle = "#E9EFEA";
    ctx.font = "26px sans-serif";
    ctx.fillText(`${member.city_state}${member.circle_name ? ` · ${member.circle_name}` : ""}`, 70, 364, 940);

    ctx.fillStyle = "#C7DED3";
    ctx.font = "20px sans-serif";
    ctx.fillText("MEMBER ID", 70, 462, 340);
    ctx.fillText("REFERRAL CODE", 440, 462, 320);
    ctx.fillText("JOINED", 790, 462, 220);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px monospace";
    ctx.fillText(member.member_code, 70, 504, 340);
    ctx.fillStyle = "#F3DEC0";
    ctx.fillText(member.referral_code, 440, 504, 320);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText(formatReadableDate(member.activated_at || member.created_at), 790, 504, 220);

    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(70, 548);
    ctx.lineTo(1010, 548);
    ctx.stroke();

    ctx.fillStyle = "#E8C77B";
    ctx.font = "bold 22px sans-serif";
    ctx.fillText(`Join online: ${displayHost}/?ref=${member.referral_code}`, 70, 594, 940);

    const fileName = `CAP-Card-${member.referral_code}.png`;
    const fallbackDownload = (href: string, revoke?: () => void) => {
      const a = document.createElement("a");
      a.download = fileName;
      a.href = href;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (revoke) window.setTimeout(revoke, 1500);
      setToast({ tone: "success", text: "Card image saved! You can now share it on WhatsApp." });
    };

    if (canvas.toBlob) {
      canvas.toBlob(async (blob) => {
        if (!blob) {
          fallbackDownload(canvas.toDataURL("image/png"));
          return;
        }
        try {
          const file = new File([blob], fileName, { type: "image/png" });
          if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] }) && navigator.share) {
            await navigator.share({
              files: [file],
              title: `Official ${tierName} Card`,
              text: `Join my circle with code ${member.referral_code}: ${inviteUrl}`,
            });
            setToast({ tone: "success", text: "Card shared!" });
            return;
          }
        } catch (err) {
          // If the user dismissed the native share sheet, do NOT trigger a surprise download
          if (err instanceof Error && err.name === "AbortError") {
            return;
          }
          // Otherwise fall back to direct PNG download
        }
        const blobUrl = URL.createObjectURL(blob);
        fallbackDownload(blobUrl, () => URL.revokeObjectURL(blobUrl));
      }, "image/png");
    } else {
      fallbackDownload(canvas.toDataURL("image/png"));
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch("/api/member/physical-card-address", {
        method: "PUT",
        body: { address },
      });
      await refreshMember();
      setEditingAddress(false);
      setToast({ tone: "success", text: "Delivery address saved for your physical Elder card." });
    } catch (err) {
      setToast({ tone: "error", text: err instanceof ApiError ? err.message : "Could not save address." });
    } finally {
      setBusy(false);
    }
  };

  const lockedAddress =
    member.physical_card_status === "dispatched" || member.physical_card_status === "delivered";

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-7">
      <ToastBanner tone={toast?.tone ?? "success"} message={toast?.text ?? null} onDismiss={() => setToast(null)} />

      <div className="no-print">
        <PageHeader
          title="My Card & WhatsApp Kit"
          subtitle="Save or print your official credential, and forward ready-made messages in one tap."
          actions={
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleDownloadCardPng} className="btn-primary btn-sm">
                <Download className="w-4 h-4" /> Save Card Image
              </button>
              <button type="button" onClick={() => window.print()} className="btn-secondary btn-sm">
                <Printer className="w-4 h-4" /> Print Cards
              </button>
            </div>
          }
        />
      </div>

      {!isActive && (
        <div className="no-print">
          <AlertBanner tone="warning">
            Your referral code (<span className="font-mono font-bold">{member.referral_code}</span>) will only work for
            friends once your membership is active.
          </AlertBanner>
        </div>
      )}

      <div className="no-print">
        <Tabs<CardTab>
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "credentials", label: "ID & Certificate" },
            { id: "whatsapp", label: "WhatsApp Kit" },
            ...(isElder ? [{ id: "delivery" as const, label: "Physical Card" }] : []),
          ]}
        />
      </div>

      {/* TAB 1: Digital Card, Certificate & PRINTABLE Face-to-Face Intro Card (OUTSIDE .no-print!) */}
      {tab === "credentials" && (
        <div className="space-y-8">
          {/* Official Member ID Card */}
          <div
            className={`print-card mx-auto rounded-3xl p-6 sm:p-8 text-white border-2 max-w-xl ${
              isElder
                ? "bg-gradient-to-br from-[#0E3F31] via-[#134D3C] to-gold-ink border-border-gold"
                : "bg-gradient-to-br from-emerald-deep to-emerald-mid border-gold"
            }`}
            style={{ boxShadow: "var(--shadow-raised)" }}
          >
            <div className="flex items-start justify-between gap-3 pb-5 border-b border-white/20">
              <div className="flex items-center gap-3 min-w-0">
                <SealMark size={48} variant="gold" />
                <div className="min-w-0">
                  <div className="text-xs uppercase tracking-widest text-gold-highlight font-bold">
                    Community Agent Network
                  </div>
                  <div className="font-display text-xl sm:text-2xl font-bold leading-tight">
                    Official {tierName} Card
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-white/15 border border-white/30 text-xs font-bold whitespace-nowrap shrink-0">
                {member.age_bracket}
              </span>
            </div>

            <div className="py-5 space-y-1">
              <div className="text-xs uppercase tracking-wider text-emerald-soft">Verified Member</div>
              <div className="font-display text-2xl sm:text-3xl font-bold">{member.full_name}</div>
              <div className="text-sm text-[#E9EFEA]">
                {member.city_state}
                {member.circle_name ? ` · ${member.circle_name}` : ""}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-white/20 text-sm">
              <div>
                <div className="text-xs uppercase tracking-wider text-emerald-soft">Member ID</div>
                <div className="font-mono font-semibold mt-0.5 num">{member.member_code}</div>
              </div>
              <div>
                <div className="text-xs uppercase tracking-wider text-emerald-soft">Referral Code</div>
                <div className="font-mono font-bold text-[#F3DEC0] mt-0.5">{member.referral_code}</div>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <div className="text-xs uppercase tracking-wider text-emerald-soft">Joined</div>
                <div className="font-semibold mt-0.5">{formatReadableDate(member.activated_at || member.created_at)}</div>
              </div>
            </div>
          </div>

          {/* Official Certificate (Agent & Elder) */}
          {hasCertificate && (
            <div className="print-card mx-auto rounded-2xl bg-paper-warm border-[6px] border-double border-gold p-7 sm:p-10 text-center space-y-4 max-w-2xl">
              <div className="flex justify-center">
                <SealMark size={58} variant="gold" />
              </div>
              <div className="text-sm uppercase tracking-[0.2em] text-gold-ink font-bold">
                Community Agent Program · Nigeria
              </div>
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
                Certificate of {tierName} Standing
              </h2>
              <p className="text-base text-ink-muted">This certifies that</p>
              <div className="font-display text-3xl font-bold text-ink border-b-2 border-border-gold pb-2 inline-block px-6">
                {member.full_name}
              </div>
              <p className="text-base text-ink-body max-w-lg mx-auto">
                is a verified <strong>{tierName}</strong> member of the Community Agent Network (ID:{" "}
                <span className="font-mono num">{member.member_code}</span>) in {member.city_state}.
              </p>
              <div className="pt-2 flex items-center justify-center gap-4 text-sm">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-deep">
                  <Award className="w-4 h-4" /> Official Member
                </span>
                <TierBadge tier={member.tier} label={tierName} />
              </div>
            </div>
          )}

          {/* Printable Face-to-Face Introduction Card */}
          <div className="print-card mx-auto card-surface p-6 border-2 border-emerald-deep bg-ivory max-w-lg space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-border-warm pb-3">
              <div className="flex items-center gap-2.5">
                <SealMark size={34} />
                <div className="font-display font-bold text-lg text-emerald-deep">Community Agent Program</div>
              </div>
              <TierBadge tier={member.tier} label={tierName} />
            </div>
            <p className="font-display italic text-lg text-emerald-deep">
              &ldquo;The hand that works. The hand that earns.&rdquo;
            </p>
            <p className="text-sm text-ink-body">
              One hand washes the other. Yours never leaves empty. Join from{" "}
              <strong className="num">{formatNgn(starterStake)}</strong> with clear rules and earn real Wednesday
              money for every person you guide in.
            </p>
            <div className="text-xs font-semibold text-emerald-deep break-all">
              Visit: {displayHost}/?ref={member.referral_code}
            </div>
            <div className="pt-2 border-t border-border-warm flex items-center justify-between gap-2 text-sm">
              <div className="min-w-0">
                <div className="font-semibold text-ink truncate">Introduced by {member.full_name}</div>
                <div className="text-xs text-ink-muted truncate">{member.circle_name || member.city_state}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-bold text-ink-muted">Referral Code</div>
                <div className="font-mono font-bold text-emerald-deep">{member.referral_code}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WhatsApp Share Kit (live-config + 1-tap invite link strip!) */}
      {tab === "whatsapp" && (
        <div className="no-print space-y-5">
          {/* Quick 1-Tap Invite Link Strip */}
          <div className="card-surface p-4 sm:p-5 bg-emerald-soft/60 border-border-emerald flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-deep">Your Personal Invite Link</div>
              <div className="font-mono text-sm font-semibold text-ink break-all mt-0.5">{inviteUrl}</div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <CopyButton text={inviteUrl} label="Copy Link" copiedLabel="Link Copied" />
              <CopyButton text={member.referral_code} label={`Code: ${member.referral_code}`} copiedLabel="Code Copied" />
              <a href={buildWhatsAppUrl(inviteMessage)} target="_blank" rel="noreferrer" className="btn-whatsapp btn-sm">
                <Share2 className="w-4 h-4" /> WhatsApp
              </a>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-5">
            <div className="card-surface p-5 space-y-4">
              <h3 className="font-semibold text-lg text-ink">1. Personal Invitation</h3>
              <pre className="whitespace-pre-wrap font-sans text-sm bg-ivory border border-border-warm rounded-xl p-4 text-ink-body">
                {inviteMessage}
              </pre>
              <div className="flex flex-wrap gap-2.5">
                <a href={buildWhatsAppUrl(inviteMessage)} target="_blank" rel="noreferrer" className="btn-whatsapp btn-sm flex-1">
                  <Share2 className="w-4 h-4" /> Send on WhatsApp
                </a>
                <CopyButton text={inviteMessage} />
              </div>
            </div>

            <div className="card-surface p-5 space-y-4">
              <h3 className="font-semibold text-lg text-ink">2. Group Poster Text</h3>
              <pre className="whitespace-pre-wrap font-sans text-sm bg-ivory border border-border-warm rounded-xl p-4 text-ink-body">
                {posterMessage}
              </pre>
              <div className="flex flex-wrap gap-2.5">
                <a href={buildWhatsAppUrl(posterMessage)} target="_blank" rel="noreferrer" className="btn-whatsapp btn-sm flex-1">
                  <Share2 className="w-4 h-4" /> Post to Group
                </a>
                <CopyButton text={posterMessage} />
              </div>
            </div>

            <div className="card-surface p-5 space-y-3 bg-emerald-soft/60 border-border-emerald">
              <h3 className="font-semibold text-lg text-emerald-deep">3. Voice-Note Intro Script</h3>
              <p className="text-base text-ink leading-relaxed">&ldquo;{introScript}&rdquo;</p>
              <CopyButton text={introScript} label="Copy Script" />
            </div>

            <div className="card-surface p-5 space-y-3 bg-paper-warm border-border-gold">
              <h3 className="font-semibold text-lg text-gold-ink">
                4. {refProof.verifiedCount >= 1 && refProof.totalInstantCashEarnedNgn > 0 ? "Your Real Proof Script" : "Welcome Intro Script"}
              </h3>
              <p className="font-display italic text-lg text-ink leading-relaxed">&ldquo;{proofScript}&rdquo;</p>
              <div className="flex flex-wrap gap-2.5">
                <a href={buildWhatsAppUrl(proofScript)} target="_blank" rel="noreferrer" className="btn-whatsapp btn-sm">
                  <Share2 className="w-4 h-4" /> Forward Message
                </a>
                <CopyButton text={proofScript} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Elder Physical Card Delivery */}
      {tab === "delivery" && isElder && (
        <div className="no-print card-surface p-6 max-w-2xl space-y-4 border-border-gold bg-paper-warm">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-gold-ink">
              <Truck className="w-6 h-6" />
              <h2 className="font-display text-2xl font-semibold">Physical {tierName} Card</h2>
            </div>
            <StatusBadge status={getCardStatusLabel(member.physical_card_status)} />
          </div>

          {!editingAddress && member.physical_card_address ? (
            <div className="rounded-xl bg-paper border border-border-warm p-4 space-y-2">
              <div className="text-sm text-ink-muted font-medium">Delivery Address</div>
              <div className="text-base text-ink">{member.physical_card_address}</div>
              {!lockedAddress && (
                <button
                  type="button"
                  onClick={() => setEditingAddress(true)}
                  className="text-sm font-semibold text-emerald-deep underline cursor-pointer pt-1"
                >
                  Change address
                </button>
              )}
              {lockedAddress && (
                <AlertBanner tone="info" className="mt-2">
                  Your card has already been sent out and is on its way to this address.
                </AlertBanner>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveAddress} className="space-y-3">
              <label className="block text-sm font-semibold text-ink" htmlFor="cardAddress">
                Nigerian Delivery Address
              </label>
              <textarea
                id="cardAddress"
                rows={3}
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House/shop number, street, town, and state..."
                className="input-field"
              />
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="btn-gold">
                  {busy ? "Saving..." : "Save Delivery Address"}
                </button>
                {member.physical_card_address && (
                  <button type="button" onClick={() => setEditingAddress(false)} className="btn-secondary">
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
