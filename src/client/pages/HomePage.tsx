import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  CreditCard,
  Handshake,
  ShieldCheck,
  Sparkles,
  Store,
  UserCheck,
} from "lucide-react";
import { sanitizeReferralCode } from "../../shared/format";
import { SealMark } from "../components/SealMark";
import { useAuth } from "../context/AuthContext";
import { ApiError, apiFetch } from "../lib/api";
import {
  clearStoredReferralCodeIfMatches,
  getJoinHref,
  setStoredReferralCode,
  useStoredReferralCode,
} from "../lib/referral";

const MEMBER_SPACE_HIGHLIGHTS = [
  {
    icon: UserCheck,
    title: "2-Minute Free Sign-Up",
    text: "Just your name, state, and phone number.",
  },
  {
    icon: CreditCard,
    title: "Personal Member Card",
    text: "A clean digital card carrying your name and Member ID.",
  },
  {
    icon: Store,
    title: "Member Shops Directory",
    text: "Put your shop, service, or trade where peers can find it.",
  },
  {
    icon: Sparkles,
    title: "Simple Daily Habits",
    text: "Short 10-second check-ins and community activities for any phone.",
  },
];

const THREE_HABITS = [
  {
    num: "01",
    title: "Check In Daily",
    text: "Spend ten seconds each day marking your presence and keeping up with simple community activities right on your phone.",
  },
  {
    num: "02",
    title: "Grow Your Circle",
    text: "Share your personal Member Card with trusted family, friends, and fellowship members who value a calm, honest space.",
  },
  {
    num: "03",
    title: "Put Your Shop on the Map",
    text: "List your trade, store, or craft in our Member Shops Directory and use activity credits to feature your business at the top.",
  },
];

const GET_STARTED_STEPS = [
  {
    num: "1",
    title: "Create Your Free Account",
    text: "Answer a few short, friendly questions — your name, state, and Nigerian phone number. It takes under two minutes.",
  },
  {
    num: "2",
    title: "Open Your Member Dashboard",
    text: "Receive your personal Member ID, explore your space, and listen to a short welcome guide written in plain English.",
  },
  {
    num: "3",
    title: "Participate at Your Own Pace",
    text: "Join simple daily community habits, browse member shops, and decide how deeply you want to take part whenever you are ready.",
  },
];

const PROMISES = [
  {
    num: 1,
    title: "Real participation comes first",
    text: "Every milestone in our community comes from genuine, visible daily activity.",
  },
  {
    num: 2,
    title: "Plain words, clear rules",
    text: "No fine print or confusing language — everything is written clearly for easy reading.",
  },
  {
    num: 3,
    title: "Respect for experience",
    text: "Built with large text, clear buttons, and calm guidance that works comfortably on any phone.",
  },
  {
    num: 4,
    title: "Small daily habits matter",
    text: "Short check-ins and community activities build credits you can use to feature your shop in the directory.",
  },
  {
    num: 5,
    title: "One verified person, one Member ID",
    text: "Every member registers with their own Nigerian phone number so the directory stays real and trustworthy.",
  },
  {
    num: 6,
    title: "Move at your own pace",
    text: "Creating your account is free; take your time looking around inside before deciding anything further.",
  },
  {
    num: 7,
    title: "Every rule in plain sight",
    text: "Our community standards, privacy policy, and terms are open for anyone to read from day one.",
  },
];

export function HomePage() {
  const { member } = useAuth();
  const [searchParams] = useSearchParams();
  const storedRef = useStoredReferralCode();
  const urlRef = sanitizeReferralCode(searchParams.get("ref") || searchParams.get("referral"));
  const refCode = urlRef.length >= 3 ? urlRef : storedRef;
  const [refState, setRefState] = useState<{
    status: "idle" | "valid" | "invalid";
    queriedCode: string;
    referrer: { referralCode: string; displayName: string; city: string } | null;
  }>({ status: "idle", queriedCode: "", referrer: null });

  useEffect(() => {
    if (member || refCode.length < 3) return;
    let cancelled = false;
    void apiFetch<{ referralCode: string; displayName: string; city: string }>(
      `/api/public/referral/${encodeURIComponent(refCode)}`,
    )
      .then((res) => {
        if (!cancelled) {
          setStoredReferralCode(res.referralCode, { verified: true });
          setRefState({ status: "valid", queriedCode: refCode, referrer: res });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (err instanceof ApiError && err.status === 404) {
            clearStoredReferralCodeIfMatches(refCode);
          }
          setRefState({ status: "invalid", queriedCode: refCode, referrer: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [member, refCode]);

  const activeReferrer =
    refCode.length >= 3 && refState.status === "valid" && refState.queriedCode === refCode
      ? refState.referrer
      : null;
  const refLookupFailed =
    refCode.length >= 3 && refState.status === "invalid" && refState.queriedCode === refCode;
  const joinHref = activeReferrer
    ? getJoinHref(activeReferrer.referralCode, false)
    : refLookupFailed
      ? getJoinHref(storedRef && storedRef !== refCode ? storedRef : undefined, false)
      : getJoinHref(urlRef.length >= 3 ? urlRef : storedRef, false);

  return (
    <div>
      {/* Personal Referral Invitation Banner (guests only — prevents logged-in /join bounce loop) */}
      {!member && activeReferrer && (
        <div className="bg-emerald-deep text-white border-b border-emerald-dark">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-sm sm:text-base">
              <Handshake className="w-5 h-5 text-gold-highlight shrink-0" />
              <span>
                Invited by <strong>{activeReferrer.displayName}</strong> ({activeReferrer.city}) · Code{" "}
                <span className="font-mono bg-white/15 px-2 py-0.5 rounded">{activeReferrer.referralCode}</span>
              </span>
            </div>
            <Link to={joinHref} className="btn-gold btn-sm shrink-0">
              Accept Invitation
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      )}

      {/* BAND 1: Hero on Ivory */}
      <section className="px-4 sm:px-6 pt-10 sm:pt-14 pb-12 sm:pb-16">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gold-soft border border-border-gold text-gold-ink text-sm font-semibold">
              <Award className="w-4 h-4 shrink-0" />
              For Nigerian traders, business owners &amp; community groups
            </div>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.35rem] font-semibold text-emerald-deep leading-[1.1]">
              The hand that works.
              <br />
              The hand that builds.
            </h1>
            <p className="text-base sm:text-lg text-ink-body max-w-[54ch] leading-relaxed">
              A calm, dignified community network built for people who already lead their markets, trades,
              associations, and family circles.
            </p>

            {/* Proverb callout */}
            <div className="border-l-4 border-gold pl-4 py-1">
              <div className="font-display text-xl sm:text-2xl text-emerald-deep font-semibold leading-snug">
                One hand washes the other. Together, our circle stands stronger.
              </div>
              <div className="text-sm text-ink-muted mt-1 leading-relaxed">
                Create your free member profile in two minutes — join simple daily community activities, feature your
                trade in our directory, and connect with trusted peers across Nigeria.
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <div className="flex flex-col sm:flex-row gap-3">
                {member ? (
                  <Link to="/dashboard" className="btn-primary btn-lg">
                    Go to My Dashboard
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                ) : (
                  <Link to={joinHref} className="btn-primary btn-lg">
                    Create Your Free Account
                    <ArrowRight className="w-5 h-5" />
                  </Link>
                )}
                <Link to="/transparency" className="btn-secondary btn-lg">
                  See How It Works
                </Link>
              </div>
              {!member && (
                <p className="text-xs sm:text-sm text-ink-muted">
                  Free to register · Optional membership levels are explained clearly inside · Takes 2 minutes
                </p>
              )}
            </div>
          </div>

          {/* Your Member Space Inside Preview Card */}
          <div className="lg:col-span-5">
            <div className="card-raised p-6 sm:p-7 space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-border-warm pb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <SealMark size={42} variant="gold" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase tracking-wider text-gold-ink">
                      Your Member Space Inside
                    </div>
                    <div className="font-display font-semibold text-lg text-emerald-deep leading-snug">
                      Everything in One Place
                    </div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-full bg-emerald-soft text-emerald-deep shrink-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-deep" />
                  Open
                </span>
              </div>

              <ul className="space-y-3.5">
                {MEMBER_SPACE_HIGHLIGHTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.title} className="flex items-start gap-3">
                      <span className="w-9 h-9 rounded-xl bg-emerald-soft text-emerald-deep flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm sm:text-base text-ink leading-snug">
                          {item.title}
                        </div>
                        <div className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                          {item.text}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="rounded-xl bg-ivory border border-border-warm px-4 py-3 flex items-start gap-2.5 text-xs sm:text-sm text-ink-body">
                <CheckCircle2 className="w-4 h-4 text-emerald-deep shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  Built for clear reading, large buttons, and calm step-by-step guidance.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* BAND 2: Full-bleed Warm Parchment Pull-Quote */}
      <section className="bg-parchment border-y border-border-warm px-4 sm:px-6 py-10 sm:py-12">
        <div className="max-w-4xl mx-auto text-center space-y-2.5">
          <div className="text-xs sm:text-sm font-bold uppercase tracking-wider text-gold-ink">
            Simple enough to share at the family table
          </div>
          <p className="font-display italic text-2xl sm:text-3xl text-emerald-deep leading-snug">
            &ldquo;Trusted people helping one another stay active, connected, and seen — with every rule open for us
            to read.&rdquo;
          </p>
        </div>
      </section>

      {/* BAND 3: Three Simple Habits — Open Editorial Columns */}
      <section className="px-4 sm:px-6 py-12 sm:py-16">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
              Three Simple Habits. Real Community Value.
            </h2>
            <p className="text-base sm:text-lg text-ink-muted mt-2">
              Simple daily actions that keep your circle connected and your trade visible.
            </p>
          </div>
          <div className="grid md:grid-cols-3 gap-8">
            {THREE_HABITS.map((item) => (
              <div key={item.num} className="border-t-2 border-emerald-deep pt-4 space-y-2">
                <div className="font-display text-2xl font-bold text-gold num">{item.num}</div>
                <h3 className="text-xl font-bold text-ink">{item.title}</h3>
                <p className="text-base text-ink-body leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BAND 4: How to Get Started in 3 Easy Steps (Replaces public tier pricing) */}
      <section className="bg-parchment border-y border-border-warm px-4 sm:px-6 py-12 sm:py-16" id="get-started">
        <div className="max-w-3xl mx-auto space-y-8">
          <div className="text-center space-y-2">
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
              How to Get Started in 3 Easy Steps
            </h2>
            <p className="text-base text-ink-muted">
              No paperwork, no rush. Open your free account and explore inside comfortably.
            </p>
          </div>

          <div className="space-y-3.5">
            {GET_STARTED_STEPS.map((step) => (
              <div
                key={step.num}
                className="card-surface p-5 sm:p-6 flex items-start gap-4"
              >
                <span className="w-10 h-10 rounded-full bg-emerald-deep text-white font-display font-bold text-lg flex items-center justify-center shrink-0 num">
                  {step.num}
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-lg sm:text-xl font-bold text-ink leading-snug">{step.title}</h3>
                  <p className="text-sm sm:text-base text-ink-body leading-relaxed">{step.text}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="max-w-md mx-auto space-y-2.5 pt-1 text-center">
            <Link
              to={member ? "/dashboard" : joinHref}
              className="btn-primary btn-lg w-full"
            >
              {member ? "Open My Dashboard" : "Create Your Free Account"}
              <ArrowRight className="w-5 h-5" />
            </Link>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs sm:text-sm text-ink-muted">
              <span>
                {member
                  ? "Your member dashboard is ready inside."
                  : "Free to register · Browse at your own pace."}
              </span>
              <Link
                to="/directory"
                className="text-emerald-deep font-semibold inline-flex items-center gap-1 hover:underline"
              >
                Browse Member Shops <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* BAND 5: Seven Promises — Plain Human Language */}
      <section className="px-4 sm:px-6 py-12 sm:py-16">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep">
                Seven Promises You Can Hold Us To
              </h2>
              <p className="text-base sm:text-lg text-ink-muted mt-1.5">
                Built with respect for local leaders and traders who already guide their own circles.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-deep">
              <ShieldCheck className="w-5 h-5" />
              Clear community standards
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-x-10 border-t border-border-warm">
            {PROMISES.map((p) => (
              <div key={p.num} className="flex gap-4 py-4 border-b border-border-warm">
                <span className="font-display font-bold text-lg text-gold num w-7 shrink-0">{p.num}.</span>
                <div>
                  <div className="font-semibold text-ink text-base">{p.title}</div>
                  <p className="text-sm text-ink-muted mt-0.5 leading-relaxed">{p.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BAND 6: Closing CTA Band */}
      <section className="bg-emerald-deep text-white px-4 sm:px-6 py-12 sm:py-14">
        <div className="max-w-4xl mx-auto text-center space-y-4">
          <h2 className="font-display text-3xl sm:text-4xl font-semibold">
            Start With Dignity. Take Your Place in the Circle.
          </h2>
          <p className="text-base sm:text-lg text-emerald-soft max-w-2xl mx-auto leading-relaxed">
            Create your free account in two minutes, receive your Member ID, and look around inside at your own pace.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <Link to={member ? "/dashboard" : joinHref} className="btn-gold btn-lg">
              {member ? "Open My Dashboard" : "Create Your Free Account"}
              <ArrowRight className="w-5 h-5" />
            </Link>
            {!member && (
              <Link to="/login" className="btn btn-lg bg-white/10 text-white border border-white/30 hover:bg-white/20">
                Sign In to My Account
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
