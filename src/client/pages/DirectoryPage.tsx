import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MapPin, Search, Share2, Sparkles, Store } from "lucide-react";
import { buildWhatsAppUrl } from "../../shared/labels";
import { CIRCLE_TYPES } from "../../shared/tiers";
import type { MemberPublicProfile } from "../../shared/types";
import { TierBadge } from "../components/SealMark";
import { AlertBanner } from "../components/ui/AlertBanner";
import { EmptyState, Skeleton } from "../components/ui/AsyncState";
import { PageHeader } from "../components/ui/Primitives";
import { useAuth } from "../context/AuthContext";
import { useSystemConfig } from "../context/ConfigContext";
import { apiFetch } from "../lib/api";
import { getCanonicalOrigin } from "../lib/referral";

export function DirectoryPage() {
  const { member } = useAuth();
  const { config } = useSystemConfig();
  const [members, setMembers] = useState<MemberPublicProfile[]>([]);
  const [circle, setCircle] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (circle) params.set("circle", circle);
    if (debouncedSearch) params.set("q", debouncedSearch);

    void apiFetch<{ members: MemberPublicProfile[] }>(`/api/public/directory?${params.toString()}`)
      .then((res) => setMembers(res.members))
      .catch(() => {
        setMembers([]);
        setError("Could not load member shops right now.");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (circle) params.set("circle", circle);
    if (debouncedSearch) params.set("q", debouncedSearch);

    void apiFetch<{ members: MemberPublicProfile[] }>(`/api/public/directory?${params.toString()}`)
      .then((res) => {
        if (!cancelled) {
          setMembers(res.members);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMembers([]);
          setError("Could not load member shops right now.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [circle, debouncedSearch]);

  const clearFilters = () => {
    setLoading(true);
    setError(null);
    setCircle("");
    setSearch("");
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <PageHeader
        eyebrow="Real Faces · Real Shops"
        title="Member Shops Directory"
        subtitle="Support active community members across Nigeria. Feature your shop at the top for 7 days from your member dashboard."
        actions={
          member && (
            <Link to="/profile" className="btn-secondary btn-sm">
              <Store className="w-4 h-4" /> Edit My Shop
            </Link>
          )
        }
      />

      <div className="card-surface p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-5 h-5 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setLoading(true);
              setError(null);
              setSearch(e.target.value);
            }}
            placeholder="Search by name, city, shop, or fellowship..."
            className="input-field !pl-11"
          />
        </div>
        <select
          value={circle}
          onChange={(e) => {
            setLoading(true);
            setError(null);
            setCircle(e.target.value);
          }}
          className="input-field md:w-64 md:shrink-0"
          aria-label="Filter by circle"
        >
          <option value="">All Circles</option>
          {CIRCLE_TYPES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <AlertBanner tone="error">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span>{error}</span>
            <button type="button" onClick={load} className="underline font-semibold cursor-pointer">
              Retry
            </button>
          </div>
        </AlertBanner>
      )}

      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <Skeleton key={i} className="h-48" />
          ))}
        </div>
      ) : members.length === 0 && !error ? (
        <div className="card-surface">
          <EmptyState
            icon={<Store className="w-10 h-10" />}
            title="No shops matched your search"
            description="Try a different city, shop name, or clear your filters to browse everyone."
            action={
              (circle || search) && (
                <button type="button" onClick={clearFilters} className="btn-secondary btn-sm">
                  Clear Filters
                </button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {members.map((m) => {
            const isBoosted = Boolean(m.directory_boost_until && new Date(m.directory_boost_until).getTime() > now);
            const shareOrigin = getCanonicalOrigin(config?.publicBaseUrl);
            const shareShop = `Meet ${m.full_name} (${m.city_state})${m.business_name ? ` — ${m.business_name}` : ""} in the Community Agent Program! Join with code ${m.referral_code}: ${shareOrigin}/?ref=${encodeURIComponent(m.referral_code)}`;
            return (
              <div
                key={m.id}
                className={`card-surface p-5 flex flex-col justify-between gap-4 h-full ${
                  isBoosted ? "border-border-gold border-t-4 border-t-gold bg-paper-warm" : ""
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <TierBadge tier={m.tier} />
                      {isBoosted && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-gold-soft text-gold-ink border border-border-gold">
                          <Sparkles className="w-3 h-3" /> Featured
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-xl font-semibold text-ink leading-snug break-words">{m.full_name}</h3>
                    {m.circle_name && <div className="text-sm font-medium text-emerald-deep mt-0.5 break-words">{m.circle_name}</div>}
                  </div>

                  {m.business_name && (
                    <div className="rounded-xl bg-ivory border border-border-warm p-3 flex items-start gap-2.5">
                      <Store className="w-5 h-5 text-gold-ink shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-base text-ink break-words">{m.business_name}</div>
                        {m.business_category && <div className="text-sm text-ink-muted">{m.business_category}</div>}
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-sand text-sm text-ink-muted">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span className="break-words">{m.city_state}</span>
                  </span>
                  <a
                    href={buildWhatsAppUrl(shareShop)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-whatsapp hover:underline shrink-0"
                  >
                    <Share2 className="w-4 h-4" /> Share
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
