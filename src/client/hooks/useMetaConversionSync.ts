// Background safety-net hook for Meta Ads conversions (modeled on Viketa's useFBPurchaseSync).
// Ensures CompleteRegistration and Purchase events are captured even if a member
// completes payment via webhook/bank app switch and returns hours later.

import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { buildPurchaseEventId, buildRegistrationEventId } from "../../shared/meta";
import type { MemberMe, RecentMemberPaymentItem } from "../../shared/types";
import { apiFetch } from "../lib/api";
import {
  isMetaPurchaseTracked,
  isMetaRegistrationTracked,
  markMetaPurchaseTracked,
  setMetaAdvancedMatching,
  trackMetaCompleteRegistration,
  trackMetaPurchase,
} from "../lib/metaPixel";

const SYNC_INTERVAL_MS = 180_000; // 3 minutes
const REGISTRATION_LOOKBACK_MS = 24 * 60 * 60 * 1000; // 24 hours

let globalSyncInFlight = false;

export function useMetaConversionSync(member: MemberMe | null): void {
  const { pathname } = useLocation();
  const memberId = member?.id;
  const memberStatus = member?.status;

  // Keep Advanced Matching synced whenever member profile updates
  useEffect(() => {
    if (!member) return;
    setMetaAdvancedMatching(member);

    // Registration safety-net (catches rare cases where tab reloaded right after /join)
    const createdMs = member.created_at ? new Date(member.created_at).getTime() : 0;
    const isFresh = createdMs > 0 && Date.now() - createdMs <= REGISTRATION_LOOKBACK_MS;
    if (isFresh && !isMetaRegistrationTracked([member.id, buildRegistrationEventId(member.id)])) {
      trackMetaCompleteRegistration(member.id, member);
    }
  }, [member]);

  // Purchase reconciliation safety-net
  useEffect(() => {
    if (!memberId) return;

    let cancelled = false;

    const syncRecentPurchases = async (fromWakeup = false) => {
      if (globalSyncInFlight || cancelled) return;
      // Fast skip for unpaid members on background mount/interval unless verifying or returning from a banking app
      if (!fromWakeup && memberStatus === "pending_payment" && pathname !== "/payment/verify") {
        return;
      }

      globalSyncInFlight = true;
      try {
        const res = await apiFetch<{ payments: RecentMemberPaymentItem[] }>("/api/member/recent-payments");
        if (cancelled) return;
        const payments = Array.isArray(res.payments) ? res.payments : [];
        for (const p of payments) {
          const canonicalId = buildPurchaseEventId(p.reference);
          const aliases = [
            canonicalId,
            p.reference,
            p.id,
            p.purpose === "initial_stake" ? `membership_user_${memberId}` : null,
          ];
          if (isMetaPurchaseTracked(aliases)) {
            markMetaPurchaseTracked(aliases);
            continue;
          }
          trackMetaPurchase({
            reference: p.reference,
            txId: p.id,
            memberId,
            purpose: p.purpose,
            value: p.amount_ngn,
            tierId: p.target_tier,
            tierName: p.target_tier,
            member,
          });
        }
      } catch {
        // Silent background retry
      } finally {
        globalSyncInFlight = false;
      }
    };

    void syncRecentPurchases();

    const intervalId = window.setInterval(() => {
      void syncRecentPurchases();
    }, SYNC_INTERVAL_MS);

    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        void syncRecentPurchases(true);
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, memberStatus, pathname]);
}
