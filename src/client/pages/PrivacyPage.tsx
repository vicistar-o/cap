import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { PageHeader } from "../components/ui/Primitives";

const PRIVACY_SECTIONS = [
  {
    title: "1. Information You Provide",
    body: [
      "When you create an account on the Community Agent Program, we collect your gender (for respectful greetings), your name, birth month and year, state of residence, Nigerian phone number, and the password you choose.",
      "If you decide to list a business in the Member Shops Directory, you may optionally share your shop name, business category, city, and community group name. If you entered through a friend's invite link, we record that invite code.",
      "If you later choose to use optional membership features inside your signed-in dashboard, we may also process bank account verification details, alert contact preferences, and payment transaction references through our payment provider.",
    ],
  },
  {
    title: "2. Cookies, Measurement & Meta Advertising Tools",
    body: [
      "To keep the platform reliable, protect accounts from misuse, and measure how people discover our community, we use browser cookies and local storage (including first-party attribution parameters such as campaign tags and click identifiers like fbclid, _fbc, and _fbp), basic interaction telemetry, and device/browser information.",
      "When enabled, we use Meta Platforms tools (Meta Pixel and optional Conversions API) to measure visits, registrations, and optional member actions. This may include sending hashed contact details (such as phone number, name, email if provided, gender, state, country, and Member ID) together with browser/IP information so Meta can match and measure ad performance.",
      "You can restrict or clear cookies at any time through your browser settings, and manage ad personalization inside your Meta Ad Preferences.",
    ],
  },
  {
    title: "3. How We Use Your Information",
    body: [
      "We use your details to create and protect your unique Member ID, let you sign in and reset a forgotten password, display the public shop information you choose to list, run daily community activities, process optional member features you request, prevent duplicate accounts or misuse, and improve platform speed and clarity.",
      "We do not sell or rent your personal phone number, password, or private account details to third parties.",
    ],
  },
  {
    title: "4. What Appears Publicly",
    body: [
      "Your phone number and password are never shown in the public Member Shops Directory. The public directory shows only your display name, city or state, community circle, membership badge, invite code (for the share link), and any business details you intentionally add in your profile settings.",
    ],
  },
  {
    title: "5. Security & Data Retention",
    body: [
      "Passwords are protected using industry-standard cryptographic hashing (PBKDF2-SHA256 with random salt) and are never stored as plain text. We retain account information while your account remains active or as required to maintain accurate records, prevent fraud, and resolve support requests.",
    ],
  },
  {
    title: "6. Your Choices & Deletion Requests",
    body: [
      "You can update your profile and shop details inside your signed-in account at any time. To ask a question about your personal data or request access, correction, or deletion of your account and data under the Nigeria Data Protection Act (NDPA), email privacy@velocitywork.xyz with your registered phone number. We process verified requests within 7 business days.",
    ],
  },
  {
    title: "7. Changes to This Policy",
    body: [
      "If we update this Privacy Policy, we will post the revised version on this page so it always remains open and easy to read.",
    ],
  },
];

export function PrivacyPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <PageHeader
        eyebrow="Trust & Legal"
        title="Privacy Policy"
        subtitle="Plain-English explanation of what information we collect, how measurement tools work, and how we protect member data."
      />

      <div className="card-surface p-6 sm:p-8 space-y-6">
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-soft border border-border-emerald px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-emerald-deep">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Effective date: December 29, 2026
        </div>

        <p className="text-base text-ink-body leading-relaxed">
          VelocityWork Community Services (operating the Community Agent Program) respects your privacy. This policy
          explains how we handle personal information across our website and community member services in Nigeria.
        </p>

        <div className="rounded-2xl bg-ivory border border-border-warm p-4 sm:p-5 space-y-1.5 text-sm sm:text-base text-ink-body">
          <div className="font-semibold text-emerald-deep">Data Controller &amp; Contact</div>
          <div>VelocityWork Community Services (Community Agent Program) · Lagos, Federal Republic of Nigeria</div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 pt-0.5 text-sm">
            <span>
              Privacy:{" "}
              <a href="mailto:privacy@velocitywork.xyz" className="font-semibold text-emerald-deep underline underline-offset-2">
                privacy@velocitywork.xyz
              </a>
            </span>
            <span>
              Support:{" "}
              <a href="mailto:support@velocitywork.xyz" className="font-semibold text-emerald-deep underline underline-offset-2">
                support@velocitywork.xyz
              </a>
            </span>
          </div>
        </div>

        <div className="divide-y divide-border-warm">
          {PRIVACY_SECTIONS.map((section) => (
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
          <Link to="/terms" className="text-sm font-semibold text-emerald-deep underline underline-offset-4">
            Read Terms of Participation
          </Link>
        </div>
      </div>
    </div>
  );
}
