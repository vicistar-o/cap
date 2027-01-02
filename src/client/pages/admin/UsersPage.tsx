import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Activity, ChevronLeft, ChevronRight, RefreshCw, Users } from "lucide-react";
import {
  ADMIN_BANK_FILTERS,
  ADMIN_FUNNEL_STAGES,
  ADMIN_SELF_REF_FILTERS,
  ADMIN_TRI_STATE_FILTERS,
  ADMIN_USER_ROLES,
  ADMIN_USER_SORTS,
  ADMIN_USER_STATUSES,
  ADMIN_USER_TIERS,
  type AdminBankFilter,
  type AdminFunnelStageFilter,
  type AdminSelfRefFilter,
  type AdminTriStateFilter,
  type AdminUserListResponse,
  type AdminUserRoleFilter,
  type AdminUserSort,
  type AdminUserStatusFilter,
  type AdminUserTierFilter,
} from "../../../shared/adminUsers";
import { sanitizeUserErrorMessage } from "../../../shared/errors";
import { EmptyState, ErrorRetryState, PageLoadingSkeleton } from "../../components/ui/AsyncState";
import {
  DEFAULT_USER_FILTERS,
  UserFilterBar,
  type UserFiltersState,
} from "../../components/admin/UserFilterBar";
import { UserDesktopTable, UserListCard } from "../../components/admin/UserListCard";
import {
  UserSummaryStrip,
  type SummaryQuickFilter,
} from "../../components/admin/UserSummaryStrip";
import { AdminLayout } from "../../layouts/AdminLayout";
import { apiFetch } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";

function pickEnum<T extends string>(
  raw: string | null,
  allowed: readonly T[],
  fallback: T,
): T {
  if (raw && (allowed as readonly string[]).includes(raw)) {
    return raw as T;
  }
  return fallback;
}

function parseFiltersFromSearchParams(params: URLSearchParams): {
  filters: UserFiltersState;
  page: number;
  pageSize: number;
} {
  const pageRaw = Number(params.get("page") || 1);
  const pageSizeRaw = Number(params.get("pageSize") || 25);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.trunc(pageRaw) : 1;
  const pageSize = [15, 25, 50].includes(pageSizeRaw) ? pageSizeRaw : 25;

  return {
    page,
    pageSize,
    filters: {
      search: params.get("search") ?? "",
      status: pickEnum<AdminUserStatusFilter>(params.get("status"), ADMIN_USER_STATUSES, "all"),
      tier: pickEnum<AdminUserTierFilter>(params.get("tier"), ADMIN_USER_TIERS, "all"),
      role: pickEnum<AdminUserRoleFilter>(params.get("role"), ADMIN_USER_ROLES, "all"),
      bankVerified: pickEnum<AdminBankFilter>(
        params.get("bankVerified"),
        ADMIN_BANK_FILTERS,
        "all",
      ),
      funnelStage: pickEnum<AdminFunnelStageFilter>(
        params.get("funnelStage"),
        ADMIN_FUNNEL_STAGES,
        "all",
      ),
      selfReferral: pickEnum<AdminSelfRefFilter>(
        params.get("selfReferral"),
        ADMIN_SELF_REF_FILTERS,
        "all",
      ),
      hasInquiries: pickEnum<AdminTriStateFilter>(
        params.get("hasInquiries"),
        ADMIN_TRI_STATE_FILTERS,
        "all",
      ),
      audioQualified: pickEnum<AdminTriStateFilter>(
        params.get("audioQualified"),
        ADMIN_TRI_STATE_FILTERS,
        "all",
      ),
      readerCompleted: pickEnum<AdminTriStateFilter>(
        params.get("readerCompleted"),
        ADMIN_TRI_STATE_FILTERS,
        "all",
      ),
      state: params.get("state") ?? "",
      minDepth: params.get("minDepth") ?? "",
      maxDepth: params.get("maxDepth") ?? "",
      dateFrom: params.get("dateFrom") ?? "",
      dateTo: params.get("dateTo") ?? "",
      sort: pickEnum<AdminUserSort>(params.get("sort"), ADMIN_USER_SORTS, "newest"),
    },
  };
}

function buildSearchParams(
  filters: UserFiltersState,
  page: number,
  pageSize: number,
): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.search.trim()) sp.set("search", filters.search.trim());
  if (filters.status !== "all") sp.set("status", filters.status);
  if (filters.tier !== "all") sp.set("tier", filters.tier);
  if (filters.role !== "all") sp.set("role", filters.role);
  if (filters.bankVerified !== "all") sp.set("bankVerified", filters.bankVerified);
  if (filters.funnelStage !== "all") sp.set("funnelStage", filters.funnelStage);
  if (filters.selfReferral !== "all") sp.set("selfReferral", filters.selfReferral);
  if (filters.hasInquiries !== "all") sp.set("hasInquiries", filters.hasInquiries);
  if (filters.audioQualified !== "all") sp.set("audioQualified", filters.audioQualified);
  if (filters.readerCompleted !== "all") sp.set("readerCompleted", filters.readerCompleted);
  if (filters.state) sp.set("state", filters.state);
  if (filters.minDepth !== "") sp.set("minDepth", filters.minDepth);
  if (filters.maxDepth !== "") sp.set("maxDepth", filters.maxDepth);
  if (filters.dateFrom) sp.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) sp.set("dateTo", filters.dateTo);
  if (filters.sort !== "newest") sp.set("sort", filters.sort);
  if (page > 1) sp.set("page", String(page));
  if (pageSize !== 25) sp.set("pageSize", String(pageSize));
  return sp;
}

function detectActiveQuickFilter(filters: UserFiltersState): SummaryQuickFilter {
  if (filters.selfReferral === "flagged") return "self_referral";
  if (filters.bankVerified === "verified") return "bank_verified";
  if (filters.funnelStage === "started") return "tracked";
  if (filters.role === "operator") return "operators";
  if (filters.status === "active") return "active";
  if (filters.status === "pending_payment") return "pending_payment";
  if (filters.status === "suspended") return "suspended";
  return "all";
}

export function UsersPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const parsed = useMemo(() => parseFiltersFromSearchParams(searchParams), [searchParams]);
  const { filters, page, pageSize } = parsed;
  const listFrom = `${location.pathname}${location.search}`;

  const handleMemberLinkClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href^="/operator/users/"]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank") return;
      const href = anchor.getAttribute("href");
      if (!href) return;
      e.preventDefault();
      navigate(href, { state: { from: listFrom } });
    },
    [navigate, listFrom],
  );

  const [searchDraft, setSearchDraft] = useState<{ base: string; value: string } | null>(null);
  const searchInput =
    searchDraft && searchDraft.base === filters.search ? searchDraft.value : filters.search;
  const [data, setData] = useState<AdminUserListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const hasDataRef = useRef(false);

  const handleSearchInputChange = useCallback(
    (val: string) => {
      setSearchDraft({ base: filters.search, value: val });
    },
    [filters.search],
  );

  // Debounce free-text search updates into URL params
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === filters.search.trim()) return;
    const timer = window.setTimeout(() => {
      const next = buildSearchParams({ ...filters, search: trimmed }, 1, pageSize);
      setSearchParams(next, { replace: true });
    }, 320);
    return () => window.clearTimeout(timer);
  }, [searchInput, filters, pageSize, setSearchParams]);

  const queryString = useMemo(
    () => buildSearchParams(filters, page, pageSize).toString(),
    [filters, page, pageSize],
  );

  const fetchUsers = useCallback(
    (opts: { isRefresh?: boolean } = {}) => {
      const seq = ++requestSeqRef.current;
      const apiParams = new URLSearchParams(queryString);
      apiParams.set("page", String(page));
      apiParams.set("pageSize", String(pageSize));
      if (opts.isRefresh || hasDataRef.current) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      return apiFetch<AdminUserListResponse>(`/api/operator/users?${apiParams.toString()}`)
        .then((res) => {
          if (seq === requestSeqRef.current) {
            hasDataRef.current = true;
            setData(res);
            setError(null);
          }
        })
        .catch((err) => {
          if (seq === requestSeqRef.current) {
            setError(
              sanitizeUserErrorMessage(
                err instanceof Error ? err.message : "",
                "Could not load members right now. Please try again.",
              ),
            );
          }
        })
        .finally(() => {
          if (seq === requestSeqRef.current) {
            setLoading(false);
            setRefreshing(false);
          }
        });
    },
    [queryString, page, pageSize],
  );

  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeqRef.current;
    const apiParams = new URLSearchParams(queryString);
    apiParams.set("page", String(page));
    apiParams.set("pageSize", String(pageSize));

    void apiFetch<AdminUserListResponse>(`/api/operator/users?${apiParams.toString()}`)
      .then((res) => {
        if (!cancelled && seq === requestSeqRef.current) {
          hasDataRef.current = true;
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled && seq === requestSeqRef.current) {
          setError(
            sanitizeUserErrorMessage(
              err instanceof Error ? err.message : "",
              "Could not load members right now. Please try again.",
            ),
          );
        }
      })
      .finally(() => {
        if (!cancelled && seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [queryString, page, pageSize]);

  const updateFilters = useCallback(
    (patch: Partial<UserFiltersState>) => {
      triggerHaptic("light");
      const next = { ...filters, ...patch };
      setSearchParams(buildSearchParams(next, 1, pageSize), { replace: true });
    },
    [filters, pageSize, setSearchParams],
  );

  const resetAll = useCallback(() => {
    triggerHaptic("light");
    setSearchDraft(null);
    setSearchParams(buildSearchParams(DEFAULT_USER_FILTERS, 1, pageSize), { replace: true });
  }, [pageSize, setSearchParams]);

  const handleQuickFilter = useCallback(
    (quick: SummaryQuickFilter) => {
      triggerHaptic("light");
      const base: UserFiltersState = {
        ...DEFAULT_USER_FILTERS,
        search: filters.search,
        sort: filters.sort,
      };
      switch (quick) {
        case "active":
          base.status = "active";
          break;
        case "pending_payment":
          base.status = "pending_payment";
          break;
        case "suspended":
          base.status = "suspended";
          break;
        case "bank_verified":
          base.bankVerified = "verified";
          break;
        case "self_referral":
          base.selfReferral = "flagged";
          break;
        case "tracked":
          base.funnelStage = "started";
          base.sort = "last_seen_desc";
          break;
        case "operators":
          base.role = "operator";
          break;
        default:
          break;
      }
      setSearchParams(buildSearchParams(base, 1, pageSize), { replace: true });
    },
    [filters.search, filters.sort, pageSize, setSearchParams],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      triggerHaptic("light");
      setSearchParams(buildSearchParams(filters, nextPage, pageSize), { replace: true });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [filters, pageSize, setSearchParams],
  );

  const handlePageSizeChange = useCallback(
    (nextSize: number) => {
      triggerHaptic("light");
      setSearchParams(buildSearchParams(filters, 1, nextSize), { replace: true });
    },
    [filters, setSearchParams],
  );

  const activeQuickFilter = detectActiveQuickFilter(filters);
  const pagination = data?.pagination ?? { page, pageSize, total: 0, totalPages: 1 };
  const startRow = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const endRow = Math.min(pagination.total, pagination.page * pagination.pageSize);

  return (
    <AdminLayout
      activeRoute="users"
      pageTitle="Members"
      headerRight={
        <button
          type="button"
          onClick={() => void fetchUsers({ isRefresh: true })}
          disabled={refreshing}
          aria-label="Refresh members list"
          className="inline-flex items-center justify-center w-11 h-11 rounded-xl border border-border-warm bg-paper text-emerald-deep shrink-0 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      }
    >
      <div className="space-y-5 sm:space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-gold-ink">
              Member Directory
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-emerald-deep leading-tight">
              Members &amp; Activation Funnel
            </h1>
            <p className="text-sm text-ink-muted">
              Search accounts, inspect bank and referral standing, and review each member&apos;s
              complete activation timeline.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link to="/operator/telemetry" className="btn-secondary btn-sm">
              <Activity className="w-4 h-4" aria-hidden="true" />
              Funnel Insights
            </Link>
            <button
              type="button"
              onClick={() => void fetchUsers({ isRefresh: true })}
              disabled={refreshing}
              className="hidden sm:inline-flex btn-primary btn-sm"
            >
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <UserSummaryStrip
          summary={data?.summary ?? null}
          activeQuickFilter={activeQuickFilter}
          onQuickFilter={handleQuickFilter}
          loading={loading && !data}
        />

        {/* Search, Sort & Filter Bar / Mobile Filter Sheet */}
        <UserFilterBar
          filters={filters}
          searchInput={searchInput}
          onSearchInputChange={handleSearchInputChange}
          onUpdate={updateFilters}
          onResetAll={resetAll}
          availableStates={data?.availableStates ?? []}
          totalResults={pagination.total}
        />

        {/* Results Meta Line */}
        {!loading && !error && data && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-ink-muted px-0.5">
            <span className="num">
              {pagination.total === 0
                ? "No matching members"
                : `Showing ${startRow.toLocaleString("en-NG")}–${endRow.toLocaleString("en-NG")} of ${pagination.total.toLocaleString("en-NG")} member${pagination.total === 1 ? "" : "s"}`}
              {refreshing ? " · Updating..." : ""}
            </span>
            <label className="inline-flex items-center gap-2">
              <span className="text-xs font-semibold text-ink-muted">Per page</span>
              <select
                value={pageSize}
                onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                className="rounded-lg border border-border-warm bg-paper px-2.5 py-1.5 text-xs font-semibold text-ink min-h-[38px]"
              >
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
          </div>
        )}

        {/* Loading / Error / Empty / List */}
        {loading && !data ? (
          <PageLoadingSkeleton message="Loading members..." subtitle="Fetching accounts and funnel status…" />
        ) : error && !data ? (
          <ErrorRetryState
            title="Could not load members"
            message={error}
            onRetry={() => void fetchUsers({ isRefresh: false })}
          />
        ) : data && data.users.length === 0 ? (
          <div className="card-surface p-6">
            <EmptyState
              icon={<Users className="w-10 h-10 text-ink-muted" />}
              title="No members match these filters"
              description="Try widening your search or clearing one or more active filters."
              action={
                <button type="button" onClick={resetAll} className="btn-secondary btn-sm">
                  Clear All Filters
                </button>
              }
            />
          </div>
        ) : (
          <div
            onClickCapture={handleMemberLinkClick}
            className={`space-y-3 transition-opacity ${refreshing ? "opacity-75" : "opacity-100"}`}
          >
            {error && (
              <div className="rounded-xl bg-crimson-soft border border-crimson-border px-4 py-3 text-sm text-crimson flex flex-wrap items-center justify-between gap-2">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void fetchUsers({ isRefresh: true })}
                  className="font-bold underline cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {/* Mobile & Tablet Card Stack */}
            <div className="lg:hidden space-y-3">
              {(data?.users ?? []).map((item) => (
                <UserListCard key={item.id} item={item} />
              ))}
            </div>

            {/* Desktop Rich Table */}
            <UserDesktopTable items={data?.users ?? []} />
          </div>
        )}

        {/* Pagination Controls */}
        {data && pagination.totalPages > 1 && (
          <nav
            aria-label="Members pagination"
            className="card-surface p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3"
          >
            <button
              type="button"
              disabled={pagination.page <= 1 || refreshing}
              onClick={() => handlePageChange(pagination.page - 1)}
              className="btn-secondary btn-sm flex-1 sm:flex-initial"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              Previous
            </button>
            <span className="text-sm font-semibold text-ink-body num order-first sm:order-none w-full sm:w-auto text-center">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages || refreshing}
              onClick={() => handlePageChange(pagination.page + 1)}
              className="btn-secondary btn-sm flex-1 sm:flex-initial"
            >
              Next
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </nav>
        )}
      </div>
    </AdminLayout>
  );
}
