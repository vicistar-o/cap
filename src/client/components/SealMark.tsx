export function SealMark({
  size = 40,
  variant = "emerald",
  className = "",
}: {
  size?: number;
  variant?: "emerald" | "gold";
  className?: string;
}) {
  const primary = variant === "gold" ? "#B6862C" : "#0E4B3A";
  const ring = variant === "gold" ? "#F3DEC0" : "#D4E3DC";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <circle cx="32" cy="32" r="30" fill={primary} />
      <circle cx="32" cy="32" r="24" stroke={ring} strokeWidth="1.75" strokeDasharray="3 2.5" />
      {/* Dignified open hands cradling a rising sun/seed emblem */}
      <path
        d="M17 36.5C19 42.5 24.8 46.5 32 46.5C39.2 46.5 45 42.5 47 36.5C43.2 38.2 39 38.8 32 38.8C25 38.8 20.8 38.2 17 36.5Z"
        fill="#FFFFFF"
      />
      <circle cx="32" cy="27" r="7.5" fill="#E8C77B" />
      <path
        d="M32 15.5V18.5M22.5 20L24.7 22.2M41.5 20L39.3 22.2"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TierBadge({ tier, label }: { tier: "starter" | "agent" | "elder"; label?: string }) {
  const styles =
    tier === "elder"
      ? "bg-[#FAF3E3] text-[#7A5613] border-[#E5C98E]"
      : tier === "agent"
        ? "bg-[#E7F0EC] text-[#0E4B3A] border-[#BFD4CB]"
        : "bg-[#F3EEE2] text-[#3E4C46] border-[#DDD5C5]";

  const labels = {
    starter: "Starter",
    agent: "Agent",
    elder: "Elder",
  };

  return (
    <span
      className={`inline-flex items-center px-3 py-0.5 rounded-full text-sm font-semibold border ${styles}`}
    >
      {label || labels[tier]}
    </span>
  );
}
