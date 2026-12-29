export interface NigerianBank {
  name: string;
  code: string;
  slug: string;
}

const bankNameCollator = new Intl.Collator("en", {
  sensitivity: "base",
  numeric: true,
});

/** Decode common HTML entities Korapay occasionally returns (e.g. "Access Yello &amp; Beta") and trim whitespace */
export function cleanBankName(raw: string): string {
  return String(raw || "")
    .replace(/&amp;/gi, "&")
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** Case-insensitive natural alphabetical sort (e.g. 9 before 78, Access Bank before ACCESS MOBILE) */
export function sortNigerianBanks(banks: readonly NigerianBank[]): NigerianBank[] {
  return banks
    .map((b) => ({
      code: String(b.code || "").trim(),
      name: cleanBankName(b.name),
      slug: String(b.slug || b.code || "").trim(),
    }))
    .sort((a, b) => {
      const cmp = bankNameCollator.compare(a.name, b.name);
      if (cmp !== 0) return cmp;
      return a.code.localeCompare(b.code);
    });
}

/**
 * Verified Nigerian bank directory matching live Korapay bank codes.
 * Used as an automatic resilient fallback if the live /misc/banks upstream
 * experiences a transient TLS/network hiccup, so bank selection never breaks.
 */
export const NIGERIAN_BANKS_FALLBACK: NigerianBank[] = sortNigerianBanks([
  { name: "Access Bank Nigeria", code: "044", slug: "access" },
  { name: "Access Bank Plc (Diamond)", code: "063", slug: "diamond" },
  { name: "Carbon (One Finance)", code: "940", slug: "carbon" },
  { name: "Ecobank", code: "050", slug: "eco" },
  { name: "Ecobank Express Account", code: "922", slug: "ecobank-express-account" },
  { name: "Ecobank Mobile", code: "307", slug: "ecobank-mobile" },
  { name: "FairMoney MFB", code: "090551", slug: "fair-money-mfb" },
  { name: "FCMB Easy Account", code: "100031", slug: "fcmb-easy-account" },
  { name: "FCMB Plc", code: "214", slug: "fcmb" },
  { name: "Fidelity Bank", code: "070", slug: "fidelity" },
  { name: "Fidelity Mobile", code: "933", slug: "Fidelity-mobile" },
  { name: "First Bank of Nigeria", code: "011", slug: "firstbank" },
  { name: "Globus Bank", code: "103", slug: "globus-bank" },
  { name: "GTBank Mobile Money", code: "315", slug: "gtb-mobile" },
  { name: "GTBank Plc", code: "058", slug: "gtb" },
  { name: "JAIZ Bank", code: "301", slug: "jaiz" },
  { name: "Keystone Bank", code: "082", slug: "keystone" },
  { name: "Kuda Micro-finance Bank", code: "50211", slug: "kuda-mfb" },
  { name: "Lotus Bank", code: "303", slug: "lotus-ng" },
  { name: "Moniepoint Microfinance Bank", code: "090405", slug: "moniepoint-mfb" },
  { name: "Opay", code: "305", slug: "opay" },
  { name: "PALMPAY", code: "100033", slug: "palmpay" },
  { name: "PARALLEX BANK", code: "526", slug: "parallex" },
  { name: "Polaris Bank", code: "076", slug: "polaris" },
  { name: "Providus Bank", code: "101", slug: "providus" },
  { name: "Rubies Micro-finance Bank", code: "125", slug: "rubies-mfb" },
  { name: "Sparkle", code: "090325", slug: "sparkle" },
  { name: "Stanbic IBTC @ease Wallet", code: "921", slug: "stanbic-ibtc-ease-wallet" },
  { name: "Stanbic IBTC Bank", code: "221", slug: "stanbic" },
  { name: "Stanbic Mobile", code: "304", slug: "stanbic-mobile" },
  { name: "Sterling Bank", code: "232", slug: "sterling" },
  { name: "Sterling Mobile", code: "936", slug: "sterling-mobile" },
  { name: "Suntrust Bank Nigeria Limited", code: "100", slug: "suntrust" },
  { name: "Taj Bank", code: "302", slug: "taj" },
  { name: "Titan Trust Bank", code: "102", slug: "titan" },
  { name: "Union Bank", code: "032", slug: "unionbank" },
  { name: "United Bank for Africa", code: "033", slug: "uba" },
  { name: "Unity Bank", code: "215", slug: "unity" },
  { name: "VFD Micro-finance Bank", code: "566", slug: "vfd-mfb" },
  { name: "Wema Bank", code: "035", slug: "wema" },
  { name: "Zenith Bank Plc", code: "057", slug: "zenith" },
  { name: "ZENITH Mobile", code: "322", slug: "zenith-mobile" },
]);
