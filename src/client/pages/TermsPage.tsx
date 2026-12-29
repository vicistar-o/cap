import { Link } from "react-router-dom";
import { ArrowLeft, FileText } from "lucide-react";
import { PageHeader } from "../components/ui/Primitives";

const TERMS_SECTIONS = [
  {
    title: "1. About the Community",
    body: [
      "The Community Agent Program is a digital community network for adults across Nigeria — including traders, artisans, small-business owners, and local community groups — offering a personal Member ID, simple daily community activities, and a public Member Shops Directory.",
    ],
  },
  {
    title: "2. Account Registration & Eligibility",
    body: [
      "Creating an account is free. You must be an adult (18 years or older) and provide accurate details using your own Nigerian phone number. Each phone number may hold only one Member ID.",
      "You are responsible for keeping your password private and for activity carried out under your account.",
    ],
  },
  {
    title: "3. Honest Participation & Conduct",
    body: [
      "Members agree to treat fellow members with dignity and respect, avoid duplicate or misleading accounts, and list only genuine businesses or services in the Member Shops Directory.",
      "Any misuse, impersonation, or spam may lead to temporary review or suspension of an account to protect the rest of the community.",
    ],
  },
  {
    title: "4. Optional Paid Features & Clear Expectations",
    body: [
      "Free registration lets you explore your member space at your own pace. Optional paid membership levels with additional community features exist inside your signed-in dashboard, and every term, fee, and eligibility rule is explained clearly there before you choose any option.",
      "Participation in the Community Agent Program does not constitute financial advice, employment, or any promise of a specific income or outcome. Results depend on individual effort and genuine community activity.",
    ],
  },
  {
    title: "5. Privacy & Member Directory Listings",
    body: [
      "Your use of the platform is also governed by our Privacy Policy. By adding a shop or business listing to the directory, you confirm you have the right to share that listing and agree that it may be viewed publicly by visitors.",
    ],
  },
  {
    title: "6. Changes & Governing Context",
    body: [
      "We may update these Terms of Participation from time to time to keep rules clear and accurate. Continued use of the platform after updates are posted means you accept the revised terms. These terms operate in accordance with applicable laws of the Federal Republic of Nigeria.",
    ],
  },
  {
    title: "7. Operator & Contact",
    body: [
      "The Community Agent Program is operated by VelocityWork Community Services, Lagos, Federal Republic of Nigeria. For general support, account questions, or feedback, contact support@velocitywork.xyz.",
    ],
  },
];

export function TermsPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <PageHeader
        eyebrow="Trust & Legal"
        title="Terms of Participation"
        subtitle="Clear, straightforward terms governing membership and respectful participation in the community."
      />

      <div className="card-surface p-6 sm:p-8 space-y-6">
        <div className="inline-flex items-center gap-2 rounded-full bg-gold-soft border border-border-gold px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-gold-ink">
          <FileText className="w-4 h-4 shrink-0" />
          Effective date: December 29, 2026
        </div>

        <p className="text-base text-ink-body leading-relaxed">
          Please read these terms calmly before using the Community Agent Program, operated by VelocityWork Community
          Services. By creating an account or using our public pages, you agree to these simple rules.
        </p>

        <div className="rounded-2xl bg-ivory border border-border-warm p-4 sm:p-5 space-y-1.5 text-sm sm:text-base text-ink-body">
          <div className="font-semibold text-emerald-deep">Operator &amp; Contact</div>
          <div>VelocityWork Community Services (Community Agent Program) · Lagos, Federal Republic of Nigeria</div>
          <div className="text-sm pt-0.5">
            Support:{" "}
            <a href="mailto:support@velocitywork.xyz" className="font-semibold text-emerald-deep underline underline-offset-2">
              support@velocitywork.xyz
            </a>
          </div>
        </div>

        <div className="divide-y divide-border-warm">
          {TERMS_SECTIONS.map((section) => (
            <section key={section.title} className="py-5 space-y-2.5">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-emerald-deep">
                {section.title}
              </h2>
              {section.body.map((paragraph) => (
                <p key={paragraph} className="text-sm sm:text-base text-ink-body leading-relaxed">
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </div>

        <div className="pt-4 border-t border-border-warm flex flex-wrap items-center justify-between gap-4">
          <Link to="/" className="btn-secondary btn-sm">
            <ArrowLeft className="w-4 h-4" /> Back to Home
          </Link>
          <Link to="/privacy" className="text-sm font-semibold text-emerald-deep underline underline-offset-4">
            Read Privacy Policy
          </Link>
        </div>
      </div>
    </div>
  );
}
