import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, ChevronDown, ShieldCheck, Store, Users } from "lucide-react";
import { AlertBanner } from "../components/ui/AlertBanner";
import { PageHeader } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { getJoinHref, useStoredReferralCode } from "../lib/referral";

const FLOW_STEPS = [
  {
    num: "01",
    title: "Free Registration",
    text: "Create your account with your name, birth month and year, state, and Nigerian phone number. No paperwork is needed.",
  },
  {
    num: "02",
    title: "Personal Member ID & Card",
    text: "Receive a unique Member ID and a dignified digital Member Card you can save on your phone or share with people you know.",
  },
  {
    num: "03",
    title: "Simple Daily Habits",
    text: "Complete brief 10-second daily check-ins and community activities that build credits for directory visibility and daily standing.",
  },
  {
    num: "04",
    title: "Member Shops Directory",
    text: "Add your trade, craft, or store to the public directory so fellow community members across Nigeria can find and support your work.",
  },
];

const PUBLIC_FAQS = [
  {
    q: "Is creating an account free?",
    a: "Yes. Creating your account and receiving your Member ID is completely free. Take your time exploring your dashboard at your own pace.",
  },
  {
    q: "How much time do daily activities take?",
    a: "About 10 seconds to a few minutes a day. Everything is designed with large text and simple buttons so it works comfortably on any phone.",
  },
  {
    q: "How does the Member Shops Directory work?",
    a: "Any active member can add their shop name, category, and city to the directory. Activity credits earned from daily check-ins can be used to feature your shop at the top for 7 days.",
  },
  {
    q: "How is my phone number and personal information protected?",
    a: "We use your phone number to verify your unique Member ID and help you sign in. We do not sell your personal information to third parties. Read our Privacy Policy for full details.",
  },
  {
    q: "How do optional membership levels work?",
    a: "Creating an account is free, and nothing is required during sign-up. Optional paid membership levels with additional community features are available inside your signed-in dashboard and explained in plain language before you choose any option. Participation does not promise any specific financial outcome.",
  },
  {
    q: "What if I forget my password?",
    a: "You can reset your password right from the sign-in screen by confirming the phone number and birth month and year you used when registering.",
  },
];

export function TransparencyPage() {
  const { member } = useAuth();
  const storedRef = useStoredReferralCode();
  const joinHref = getJoinHref(storedRef, false);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12">
      <PageHeader
        eyebrow="Every Rule in Plain Sight"
        title="How It Works & Community Standards"
        subtitle="Open, respectful rules written in plain English so every member knows what to expect from day one."
      />

      {/* How the Community Works */}
      <section className="card-surface p-6 sm:p-8 space-y-6">
        <div className="space-y-1">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">
            How the Community Works
          </h2>
          <p className="text-sm sm:text-base text-ink-muted">
            Four clear steps designed for comfort, clarity, and real participation.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-5">
          {FLOW_STEPS.map((step) => (
            <div key={step.num} className="rounded-2xl bg-ivory border border-border-warm p-5 space-y-2">
              <div className="font-display text-xl font-bold text-gold num">{step.num}</div>
              <h3 className="text-lg font-bold text-ink">{step.title}</h3>
              <p className="text-sm sm:text-base text-ink-body leading-relaxed">{step.text}</p>
            </div>
          ))}
        </div>

        <AlertBanner tone="info">
          <strong>Your pace always comes first:</strong> Registering gives you immediate access to look around inside
          your personal space. Every optional feature is explained clearly in your dashboard before you ever choose
          to use it.
        </AlertBanner>
      </section>

      {/* Community Standards & Fair Standing */}
      <section className="grid md:grid-cols-2 gap-8 border-t border-border-warm pt-10">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5 text-emerald-deep">
            <ShieldCheck className="w-6 h-6 shrink-0" />
            <h2 className="font-display text-2xl font-semibold">Community Standards</h2>
          </div>
          <ul className="space-y-3 text-base text-ink-body">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>One phone number = one Member ID.</strong> This keeps our community directory genuine and free
                from duplicate profiles.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Honest daily participation.</strong> Activity credits are awarded only for genuine check-ins
                and real community actions.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Respectful conduct.</strong> Every member is treated with dignity regardless of age,
                background, location, or trade.
              </span>
            </li>
          </ul>
        </div>

        <div className="space-y-4">
          <div className="flex items-center gap-2.5 text-gold-ink">
            <Users className="w-6 h-6 shrink-0" />
            <h2 className="font-display text-2xl font-semibold">Fair Standing &amp; Privacy</h2>
          </div>
          <ul className="space-y-3 text-base text-ink-body">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Private account details stay private.</strong> The public directory shows only the display
                name, city, circle, and shop details you choose to list.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-gold-ink shrink-0 mt-0.5" />
              <span>
                <strong>Real trades, real people.</strong> Shops and services in our directory come from active
                members across Nigerian cities and states.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-deep shrink-0 mt-0.5" />
              <span>
                <strong>Clear policies in plain sight.</strong> Review our{" "}
                <Link to="/privacy" className="text-emerald-deep font-semibold underline underline-offset-2">
                  Privacy Policy
                </Link>{" "}
                and{" "}
                <Link to="/terms" className="text-emerald-deep font-semibold underline underline-offset-2">
                  Terms of Participation
                </Link>{" "}
                at any time.
              </span>
            </li>
          </ul>
        </div>
      </section>

      {/* Accordion FAQ */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl sm:text-3xl font-semibold text-emerald-deep">Common Questions</h2>
        <div className="border-t border-border-warm divide-y divide-border-warm">
          {PUBLIC_FAQS.map((item) => (
            <details key={item.q} className="group py-4">
              <summary className="flex items-center justify-between gap-4 cursor-pointer list-none font-semibold text-base text-ink">
                <span>{item.q}</span>
                <ChevronDown className="w-5 h-5 text-ink-muted shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <p className="text-base text-ink-muted mt-2 pr-6 leading-relaxed">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Clean Closing CTA */}
      <section className="card-raised p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold text-emerald-deep">
            Ready to take a look inside?
          </h2>
          <p className="text-sm sm:text-base text-ink-muted">
            Create your free account in two minutes or explore shops listed by fellow members.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 shrink-0">
          <Link to={member ? "/dashboard" : joinHref} className="btn-primary">
            {member ? "Open My Dashboard" : "Create Free Account"}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link to="/directory" className="btn-secondary">
            <Store className="w-4 h-4" />
            Browse Shops
          </Link>
        </div>
      </section>
    </div>
  );
}
