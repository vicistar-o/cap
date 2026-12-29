import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanBankName, NIGERIAN_BANKS_FALLBACK, sortNigerianBanks } from "../src/shared/banks";
import { formatValidationError, isTechnicalErrorMessage, sanitizeUserErrorMessage } from "../src/shared/errors";
import {
  isLikelySameAccountHolder,
  normalizeAccountName,
  normalizeAccountNameTokens,
  sanitizeReferralCode,
  shortCity,
  shortName,
} from "../src/shared/format";
import {
  buildDownlineReminderMessage,
  buildIntroScript,
  buildInviteMessage,
  buildPosterMessage,
  buildProofScript,
  getBonusStatusLabel,
} from "../src/shared/labels";
import {
  formatNigerianPhone,
  formatNigerianPhoneDraft,
  inspectNigerianPhone,
  maskPhone,
  normalizeNigerianPhone,
  sanitizeNigerianPhoneDraft,
} from "../src/shared/phone";
import { getNextWednesdayWat, getWatDateString, getWatWeekKey } from "../src/shared/schedule";
import {
  TIERS,
  CONTRIBUTION_ACTIONS,
  CREDIT_STORE_ITEMS,
  getEffectiveReferralTier,
  getUpgradeCost,
  getStakeFlowBreakdown,
  PROGRAM_RULES,
} from "../src/shared/tiers";
import { getSafeRedirectPath } from "../src/client/lib/navigation";
import {
  buildReferralSlugFromName,
  hashPin,
  verifyPin,
  hmacSha256Hex,
  verifyKorapaySignature,
  secureRandomInt,
} from "../src/worker/lib/crypto";

describe("CAP Shared Domain Rules", () => {
  it("matches exact specification membership tiers and recovery staircases", () => {
    expect(TIERS.starter.stakeNgn).toBe(15000);
    expect(TIERS.starter.referralInstantCashNgn).toBe(6000);
    expect(TIERS.starter.referralActivityCreditsNgn).toBe(0);
    expect(TIERS.starter.referralTotalNgn).toBe(6000);
    expect(TIERS.starter.recoveryReferrals).toBe(3);
    expect(TIERS.starter.dailySlots).toBe(1);
    expect(TIERS.starter.teamDripCreditsNgn).toBe(0);

    expect(TIERS.agent.stakeNgn).toBe(45000);
    expect(TIERS.agent.referralInstantCashNgn).toBe(12000);
    expect(TIERS.agent.referralActivityCreditsNgn).toBe(0);
    expect(TIERS.agent.referralTotalNgn).toBe(12000);
    expect(TIERS.agent.recoveryReferrals).toBe(4);
    expect(TIERS.agent.dailySlots).toBe(3);
    expect(TIERS.agent.teamDripCreditsNgn).toBe(1000);

    expect(TIERS.elder.stakeNgn).toBe(90000);
    expect(TIERS.elder.referralInstantCashNgn).toBe(18000);
    expect(TIERS.elder.referralActivityCreditsNgn).toBe(0);
    expect(TIERS.elder.referralTotalNgn).toBe(18000);
    expect(TIERS.elder.recoveryReferrals).toBe(5);
    expect(TIERS.elder.dailySlots).toBe(6);
    expect(TIERS.elder.maxSlots).toBe(200);
    expect(TIERS.elder.teamDripCreditsNgn).toBe(1000);

    expect("draw_entry" in CREDIT_STORE_ITEMS).toBe(false);
    expect(CREDIT_STORE_ITEMS.slot_boost).toBeDefined();
    expect(CREDIT_STORE_ITEMS.directory_boost).toBeDefined();

    expect(PROGRAM_RULES.MIN_PAYOUT_NGN).toBe(2000);
    expect(PROGRAM_RULES.MANUAL_REVIEW_THRESHOLD_NGN).toBe(20000);
    expect(PROGRAM_RULES.CAPITAL_REFUND_DAYS).toBe(90);
    expect(PROGRAM_RULES.CAPITAL_REFUND_FEE_NGN).toBe(0);
    expect(PROGRAM_RULES.GROWTH_LOCK_DAYS).toBe(30);
    expect(PROGRAM_RULES.GROWTH_LOCK_BONUS_RATE).toBe(0.1);
  });

  it("computes upgrade completion differences accurately", () => {
    expect(getUpgradeCost("starter", "agent")).toBe(30000);
    expect(getUpgradeCost("starter", "elder")).toBe(75000);
    expect(getUpgradeCost("agent", "elder")).toBe(45000);
    expect(getUpgradeCost("elder", "agent")).toBe(0);
    expect(getUpgradeCost("agent", "agent")).toBe(0);
  });

  it("keeps transparent stake flow summing exactly to stake amount with zero draw allocation", () => {
    for (const tier of ["starter", "agent", "elder"] as const) {
      const flow = getStakeFlowBreakdown(tier);
      expect(flow.drawShare).toBe(0);
      expect(flow.instantCash + flow.drawShare + flow.refundReserve + flow.operationsAndCards).toBe(
        flow.stakeNgn,
      );
    }
  });

  it("normalizes Nigerian phone numbers across paste, autofill, WhatsApp Unicode, and typo edge cases", () => {
    // Standard local & international forms
    expect(normalizeNigerianPhone("08031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("0803 123 4567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("8031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("2348031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("+2348031234567")).toBe("+2348031234567");
    // Redundant leading zero after country code & 00 exit code
    expect(normalizeNigerianPhone("+234 0803-123-4567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("(+234) 0803.123.4567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("23408031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("002348031234567")).toBe("+2348031234567");
    expect(normalizeNigerianPhone("00234 0803 123 4567")).toBe("+2348031234567");
    // Invisible WhatsApp LTR/RTL directional marks & non-breaking spaces
    expect(normalizeNigerianPhone("\u200E+234\u00A0810\u00A0323\u00A04894\u202C")).toBe("+2348103234894");
    // Valid Nigerian network prefixes
    expect(normalizeNigerianPhone("07012345678")).toBe("+2347012345678");
    expect(normalizeNigerianPhone("09161234567")).toBe("+2349161234567");
    // Reject invalid prefixes, short numbers, extra junk, and fake repeated tails
    expect(normalizeNigerianPhone("0123456789")).toBeNull();
    expect(normalizeNigerianPhone("08212345678")).toBeNull();
    expect(normalizeNigerianPhone("09212345678")).toBeNull();
    expect(normalizeNigerianPhone("08000000000")).toBeNull();
    expect(normalizeNigerianPhone("080312345678")).toBeNull();
    expect(normalizeNigerianPhone("invalid")).toBeNull();

    // Live draft sanitization & readable spacing (including immediate 234 stripping!)
    expect(sanitizeNigerianPhoneDraft("+234 0803-123-4567")).toBe("8031234567");
    expect(sanitizeNigerianPhoneDraft("\u200E+234 803 123 4567")).toBe("8031234567");
    expect(sanitizeNigerianPhoneDraft("08031234567999")).toBe("08031234567");
    expect(sanitizeNigerianPhoneDraft("234 810 3234")).toBe("8103234");
    expect(sanitizeNigerianPhoneDraft("234 810 323 4894")).toBe("8103234894");
    expect(sanitizeNigerianPhoneDraft("23480312345")).toBe("80312345");
    expect(sanitizeNigerianPhoneDraft("2348031234567")).toBe("8031234567");
    expect(sanitizeNigerianPhoneDraft("+234 +234 810 323 4894")).toBe("8103234894");
    expect(sanitizeNigerianPhoneDraft("00234 0810 323 4894")).toBe("8103234894");
    expect(sanitizeNigerianPhoneDraft("008103234894")).toBe("08103234894");
    expect(sanitizeNigerianPhoneDraft("234")).toBe("");
    expect(normalizeNigerianPhone("2342348103234894")).toBe("+2348103234894");
    expect(normalizeNigerianPhone("008103234894")).toBe("+2348103234894");
    expect(formatNigerianPhoneDraft("08031234567")).toBe("0803 123 4567");
    expect(formatNigerianPhoneDraft("234 810 3234")).toBe("810 323 4");
    expect(formatNigerianPhoneDraft("8031234567")).toBe("803 123 4567");

    // Live inspection states
    expect(inspectNigerianPhone("234 810 3234").digits).toBe("8103234");
    expect(inspectNigerianPhone("234 810 3234").remainingDigits).toBe(3);
    expect(inspectNigerianPhone("234").statusMessage).toContain("+234");
    expect(inspectNigerianPhone("0803 123").remainingDigits).toBe(4);
    expect(inspectNigerianPhone("0803 123").invalidPrefix).toBe(false);
    expect(inspectNigerianPhone("082").invalidPrefix).toBe(true);
    expect(inspectNigerianPhone("08000000000").repeatedDigits).toBe(true);
    expect(inspectNigerianPhone("08030000001").isValid).toBe(true);
    expect(inspectNigerianPhone("8103234894").e164).toBe("+2348103234894");

    expect(formatNigerianPhone("+2348031234567")).toBe("0803 123 4567");
    expect(maskPhone("+2348031234567")).toContain("080");
  });

  it("computes Africa/Lagos (WAT) dates and Wednesday payday batch accurately", () => {
    // Monday 2026-12-28 08:00 UTC (09:00 WAT) -> next Wednesday 2026-12-30
    const monday = new Date("2026-12-28T08:00:00Z");
    expect(getWatDateString(monday)).toBe("2026-12-28");
    expect(getWatWeekKey(monday)).toBe("2026-W53");
    expect(getNextWednesdayWat(monday)).toBe("2026-12-30");

    // Wednesday 2026-12-30 07:00 UTC (08:00 WAT, before 09:00 batch) -> same Wednesday
    expect(getNextWednesdayWat(new Date("2026-12-30T07:00:00Z"))).toBe("2026-12-30");

    // Wednesday 2026-12-30 09:00 UTC (10:00 WAT, after batch) -> next week's Wednesday 2027-01-06
    expect(getNextWednesdayWat(new Date("2026-12-30T09:00:00Z"))).toBe("2027-01-06");
  });
});

describe("Web Crypto Security & Korapay Signature", () => {
  it("hashes and verifies 4-digit PINs with PBKDF2-SHA256", async () => {
    const hash = await hashPin("5151");
    expect(hash.startsWith("pbkdf2:100000:")).toBe(true);
    expect(await verifyPin("5151", hash)).toBe(true);
    expect(await verifyPin("1234", hash)).toBe(false);
  });

  it("generates unbiased random integers within bounds", () => {
    for (let i = 0; i < 30; i++) {
      const n = secureRandomInt(5);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(5);
    }
  });

  it("enforces DESIGN-RATIONALE §9 trust vocabulary across shared catalog copy", () => {
    const banned = [
      "guaranteed",
      "double your money",
      "unlock",
      "fee to exit",
      "frozen",
      "sorted",
      "exclusive",
      "urgent",
      "limited time",
      "earn from us",
      "passive income",
      "risk-free",
      "act now",
      "house edge",
      "the odds",
    ];
    const haystack = JSON.stringify({ TIERS, CONTRIBUTION_ACTIONS, CREDIT_STORE_ITEMS }).toLowerCase();
    for (const phrase of banned) {
      expect(haystack).not.toContain(phrase);
    }
  });

  it("verifies Korapay x-korapay-signature HMAC-SHA256 on payload.data", async () => {
    const secret = "sk_test_example_secret_123";
    const data = { reference: "CAP-STK-ABC123", status: "success", amount: 15000, currency: "NGN" };
    const sig = await hmacSha256Hex(JSON.stringify(data), secret);

    expect(await verifyKorapaySignature(data, sig, secret)).toBe(true);
    expect(await verifyKorapaySignature({ ...data, amount: 90000 }, sig, secret)).toBe(false);
    expect(await verifyKorapaySignature(data, sig, "wrong_secret")).toBe(false);
    expect(await verifyKorapaySignature(data, "", secret)).toBe(false);
  });

  it("blocks open-redirect targets in ?next= redirect validation", () => {
    expect(getSafeRedirectPath("/wallet")).toBe("/wallet");
    expect(getSafeRedirectPath("/card?tab=whatsapp")).toBe("/card?tab=whatsapp");
    expect(getSafeRedirectPath("//evil.com/phish")).toBe("/dashboard");
    expect(getSafeRedirectPath("https://evil.com")).toBe("/dashboard");
    expect(getSafeRedirectPath("/\\evil.com")).toBe("/dashboard");
    expect(getSafeRedirectPath("javascript:alert(1)")).toBe("/dashboard");
    expect(getSafeRedirectPath(null)).toBe("/dashboard");
  });

  it("builds clean name-based referral slugs without honorifics, initials, accents, or phone leaks", () => {
    expect(buildReferralSlugFromName("Victor")).toBe("VICTOR");
    expect(buildReferralSlugFromName("Victor Chi")).toBe("VICTOR");
    expect(buildReferralSlugFromName("Mrs. Funke Balogun")).toBe("FUNKE");
    expect(buildReferralSlugFromName("Mrs.Funke Balogun")).toBe("FUNKE");
    expect(buildReferralSlugFromName("Dr.Okafor")).toBe("OKAFOR");
    expect(buildReferralSlugFromName("Elder Babatunde Okafor")).toBe("BABATUNDE");
    expect(buildReferralSlugFromName("Chief Alhaji Musa Bello")).toBe("MUSA");
    expect(buildReferralSlugFromName("Madam Grace Bassey")).toBe("GRACE");
    expect(buildReferralSlugFromName("Hajiya Zainab Ibrahim")).toBe("ZAINAB");
    expect(buildReferralSlugFromName("J. K. Okafor")).toBe("OKAFOR");
    expect(buildReferralSlugFromName("Mama Ade")).toBe("MAMAADE");
    expect(buildReferralSlugFromName("Mama A. Adeyemi")).toBe("MAMAADEYEMI");
    expect(buildReferralSlugFromName("Iya Folake")).toBe("IYAFOLAKE");
    expect(buildReferralSlugFromName("Abíọ́dún")).toBe("ABIODUN");
    expect(buildReferralSlugFromName("Jo Ade")).toBe("JOADE");
    expect(buildReferralSlugFromName("Ade")).toBe("ADE");
    expect(buildReferralSlugFromName("A.")).toBe("MEMBER");
    expect(buildReferralSlugFromName("08031234567")).toBe("MEMBER");
    expect(buildReferralSlugFromName("Bartholomewchukwu")).toBe("BARTHOLOMEWC");
  });

  it("sanitizes WhatsApp-punctuated referral codes, pasted URLs, short names, and effective referral tiers", () => {
    expect(sanitizeReferralCode("VICTOR.")).toBe("VICTOR");
    expect(sanitizeReferralCode("(folake-ib),")).toBe("FOLAKE-IB");
    expect(sanitizeReferralCode("\u200Eade!\u200B")).toBe("ADE");
    expect(sanitizeReferralCode("https://community.velocitywork.xyz/?ref=MAMAADE.")).toBe("MAMAADE");
    expect(sanitizeReferralCode("https://community.velocitywork.xyz/join?referral=funke)")).toBe("FUNKE");
    expect(sanitizeReferralCode("...")).toBe("");

    expect(shortName("Victor   ")).toBe("Victor");
    expect(shortName("Chief Mrs. Folake Adeyemi")).toBe("Chief Mrs. Folake A.");
    expect(shortCity("Lagos,")).toBe("Lagos");
    expect(shortCity("Bodija, Ibadan")).toBe("Ibadan");
    expect(normalizeAccountName("  Victor Chiemerie Ogazie ")).toBe("VICTORCHIEMERIEOGAZIE");
    expect(normalizeAccountNameTokens("OKAFOR, BABATUNDE ADEWALE").key).toBe("ADEWALE BABATUNDE OKAFOR");
    // Word-order swap caught for 3-word names
    expect(isLikelySameAccountHolder("BABATUNDE ADEWALE OKAFOR", "OKAFOR, BABATUNDE ADEWALE", false)).toBe(true);
    // Common 2-word Nigerian name without secondary signal is NOT auto-flagged as false positive
    expect(isLikelySameAccountHolder("IBRAHIM MUSA", "MUSA IBRAHIM", false)).toBe(false);
    // Common 2-word Nigerian name WITH secondary signal (same birth year/state) IS caught
    expect(isLikelySameAccountHolder("IBRAHIM MUSA", "MUSA IBRAHIM", true)).toBe(true);

    // Solvency rule: referral tier = min(referrer, referred)
    expect(getEffectiveReferralTier("elder", "starter")).toBe("starter");
    expect(getEffectiveReferralTier("elder", "agent")).toBe("agent");
    expect(getEffectiveReferralTier("elder", "elder")).toBe("elder");
    expect(getEffectiveReferralTier("starter", "elder")).toBe("starter");
    expect(getEffectiveReferralTier("agent", "elder")).toBe("agent");
    expect(getEffectiveReferralTier("agent", "agent")).toBe("agent");

    // Live-config stake flow breakdown respects custom admin percentages
    const liveFlow = getStakeFlowBreakdown("starter", {
      stakeNgn: 20000,
      referralInstantCashNgn: 5000,
      referralActivityCreditsNgn: 2000,
      stakeFlowDrawPct: 40,
      stakeFlowReservePct: 50,
      stakeFlowOpsPct: 10,
    });
    expect(liveFlow.drawShare).toBe(6000);
    expect(liveFlow.refundReserve).toBe(7500);
    expect(liveFlow.operationsAndCards).toBe(1500);
    expect(liveFlow.instantCash + liveFlow.drawShare + liveFlow.refundReserve + liveFlow.operationsAndCards).toBe(20000);
  });

  it("generates honest, non-duplicated WhatsApp scripts & live-config bonus labels", () => {
    const starterInvite = buildInviteMessage({
      fullName: "Grace Bassey",
      tier: "starter",
      referralCode: "GRACE",
      inviteUrl: "https://community.velocitywork.xyz/?ref=GRACE",
    });
    // Must NOT duplicate Starter with "Or join my Starter level"
    expect(starterInvite).not.toContain("Or join my Starter");
    expect(starterInvite).toContain("₦6,000 direct cash");
    expect(starterInvite).not.toMatch(/draw|bonus credit|week-1|day-7/i);
    expect(starterInvite).toContain("https://community.velocitywork.xyz/?ref=GRACE");

    const poster = buildPosterMessage({
      fullName: "Elder Baba",
      referralCode: "BABA",
      inviteUrl: "https://community.velocitywork.xyz/?ref=BABA",
    });
    // Elder line includes team bonus and combined direct cash
    expect(poster).toContain("₦6,000 direct cash");
    expect(poster).toContain("₦12,000 direct cash");
    expect(poster).toContain("₦18,000 direct cash");
    expect(poster).toMatch(/Elder:.*team bonus/);
    expect(poster).not.toMatch(/draw|bonus credit|week-1|day-7/i);

    // 0-referral proof script never fabricates earnings
    const zeroProof = buildProofScript({
      tier: "starter",
      referralCode: "NEW1",
      inviteUrl: "https://community.velocitywork.xyz/?ref=NEW1",
      verifiedCount: 0,
      totalInstantCashEarnedNgn: 0,
    });
    expect(zeroProof).not.toContain("I brought two");
    expect(zeroProof).toContain("I just joined");

    // Real-earnings proof script uses actual earned numbers
    const realProof = buildProofScript({
      tier: "agent",
      referralCode: "MUSA",
      inviteUrl: "https://community.velocitywork.xyz/?ref=MUSA",
      verifiedCount: 3,
      totalInstantCashEarnedNgn: 36000,
    });
    expect(realProof).toContain("3 verified friends");
    expect(realProof).toContain("₦36,000 direct cash");
    expect(realProof).not.toMatch(/draw|credits growing/i);

    // Status & reminder labels reflect direct cash payouts without draws or Day-7 credits
    expect(getBonusStatusLabel("released").label).toBe("Paid Directly in Cash");
    expect(getBonusStatusLabel("expired").label).toBe("Not Eligible");
    const reminder = buildDownlineReminderMessage({
      friendName: "Grace",
      doneCount: 2,
      origin: "https://community.velocitywork.xyz",
    });
    expect(reminder).toContain("daily credits");
    expect(reminder).not.toMatch(/weekly draw|day-7|day-10/i);

    // Intro script & live-config override support
    const intro = buildIntroScript({ tier: "agent", referralCode: "MUSA" });
    expect(intro).toContain("MUSA");
    expect(intro).toContain("Agent");
    expect(intro).toContain("₦45,000");
    expect(intro).toContain("₦6,000 direct cash");
    expect(intro).not.toMatch(/draw|bonus credit|week-1|day-7/i);

    // Ensure WhatsApp scripts never mention removed 90-day capital refund wording
    const allScripts = [starterInvite, poster, zeroProof, realProof, intro].join(" ").toLowerCase();
    for (const removed of ["90 day", "90-day", "refundable", "capital refund", "exit fee", "exit door"]) {
      expect(allScripts).not.toContain(removed);
    }
  });

  it("blocks raw TLS, OS, fetch, and database errors from leaking to users", () => {
    const fallback = "Please try again in a moment.";
    const technicalErrors = [
      "Network connection failed: TLS handshake failed: An existing connection was forcibly closed by the remote host. (os error 10054)",
      "TypeError: Failed to fetch",
      "Load failed",
      "D1_ERROR: SQLITE_BUSY: database is locked",
      "AbortError: The signal has been aborted",
      "KORAPAY_SECRET_KEY is not configured",
      "Request failed (HTTP 502)",
      "Too big: expected number to be <=1952",
      "Too small: expected string to have >=3 characters",
      "Invalid input: expected string, received undefined",
      'Invalid option: expected one of "female"|"male"',
      "Unrecognized key: \"foo\"",
    ];
    for (const raw of technicalErrors) {
      expect(isTechnicalErrorMessage(raw)).toBe(true);
      expect(sanitizeUserErrorMessage(raw, fallback)).toBe(fallback);
      expect(formatValidationError([{ message: raw }], fallback)).toBe(fallback);
    }

    const friendly = "We couldn't find this bank account. Please check the bank and 10-digit account number.";
    expect(isTechnicalErrorMessage(friendly)).toBe(false);
    expect(sanitizeUserErrorMessage(friendly, fallback)).toBe(friendly);
    expect(formatValidationError([{ message: friendly }], fallback)).toBe(friendly);

    expect(NIGERIAN_BANKS_FALLBACK.length).toBeGreaterThanOrEqual(35);
    expect(NIGERIAN_BANKS_FALLBACK.some((b) => b.code === "044")).toBe(true);
    expect(NIGERIAN_BANKS_FALLBACK.some((b) => b.code === "058")).toBe(true);
    expect(NIGERIAN_BANKS_FALLBACK.some((b) => b.code === "305")).toBe(true);
  });

  it("never calls new Date() or Date.now() at module scope in src/worker or src/shared (prevents workerd epoch-1970 bug)", () => {
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          out.push(...walk(full));
        } else if (full.endsWith(".ts")) {
          out.push(full);
        }
      }
      return out;
    };

    const files = [...walk(resolve("src/worker")), ...walk(resolve("src/shared"))];
    const offending: string[] = [];
    const topLevelClockRe = /^(?:export\s+)?(?:const|let|var)\s+.*?(?:new\s+Date\(|Date\.now\()/;

    for (const file of files) {
      const lines = readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (topLevelClockRe.test(line)) {
          offending.push(`${file}:${idx + 1} -> ${line.trim()}`);
        }
      });
    }

    expect(offending).toEqual([]);
  });

  it("sorts Nigerian banks in true case-insensitive natural alphabetical order and cleans HTML entities", () => {
    const unsorted = [
      { code: "1", name: "78 Finance Company Ltd", slug: "78" },
      { code: "2", name: "ACCESS MOBILE", slug: "access-mobile" },
      { code: "3", name: "Abbey Mortgage Bank", slug: "abbey" },
      { code: "4", name: "9 Payment Service Bank", slug: "9psb" },
      { code: "5", name: "Access Bank Nigeria", slug: "access" },
      { code: "6", name: "AG Mortgage Bank", slug: "ag" },
      { code: "7", name: "ABU Microfinance Bank", slug: "abu" },
      { code: "8", name: "AB Microfinance Bank", slug: "ab" },
      { code: "9", name: "9japay Microfinance Bank", slug: "9japay" },
      { code: "10", name: "Access Yello &amp; Beta", slug: "yello" },
      { code: "11", name: "Accion Microfinance Bank", slug: "accion" },
    ];
    const sorted = sortNigerianBanks(unsorted);
    expect(sorted.map((b) => b.name)).toEqual([
      "9 Payment Service Bank",
      "9japay Microfinance Bank",
      "78 Finance Company Ltd",
      "AB Microfinance Bank",
      "Abbey Mortgage Bank",
      "ABU Microfinance Bank",
      "Access Bank Nigeria",
      "ACCESS MOBILE",
      "Access Yello & Beta",
      "Accion Microfinance Bank",
      "AG Mortgage Bank",
    ]);
    expect(cleanBankName("  Access Yello &amp; Beta  ")).toBe("Access Yello & Beta");
  });

  it("keeps public Meta-crawled pages free of MLM, income/payout, currency, and age-callout triggers", () => {
    const publicFiles = [
      "index.html",
      "src/client/pages/HomePage.tsx",
      "src/client/pages/TransparencyPage.tsx",
      "src/client/pages/PrivacyPage.tsx",
      "src/client/pages/TermsPage.tsx",
      "src/client/components/Layout.tsx",
      "src/client/lib/androidBreakout.ts",
    ];
    const forbidden = [
      "₦",
      "wednesday",
      "payday",
      "payout",
      "capital stake",
      "direct cash",
      "same-day cash",
      "growth lock",
      "korapay",
      "aged 51",
      "51 and above",
      "your age is respected",
      "people our age",
      "yours never leaves empty",
      "10 friends",
      "anchoredtierselector",
      "guaranteed",
      "passive income",
      "risk-free",
      "double your money",
      "90 days",
      "refundable",
    ];
    const violations: string[] = [];
    for (const relPath of publicFiles) {
      const content = readFileSync(resolve(relPath), "utf8").toLowerCase();
      for (const phrase of forbidden) {
        if (content.includes(phrase)) {
          violations.push(`${relPath} contains "${phrase}"`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
