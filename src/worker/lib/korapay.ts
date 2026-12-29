import type { NigerianBank } from "../../shared/banks";
import { sanitizeUserErrorMessage } from "../../shared/errors";
import { logError } from "./env";

export interface KorapayInitializeChargeInput {
  amountNgn: number;
  reference: string;
  narration: string;
  redirectUrl: string;
  notificationUrl?: string;
  customer: {
    name: string;
    email: string;
  };
  metadata?: Record<string, string | number | boolean>;
}

export interface KorapayInitializeChargeResult {
  reference: string;
  checkoutUrl: string;
  raw: Record<string, unknown>;
}

export interface KorapayVerifyChargeResult {
  status: "success" | "failed" | "pending" | "processing" | "expired" | string;
  reference: string;
  amount: number;
  amountPaid?: number;
  currency: string;
  raw: Record<string, unknown>;
}

export interface KorapayDisburseInput {
  reference: string;
  amountNgn: number;
  narration: string;
  bankCode: string;
  accountNumber: string;
  customerName: string;
  customerEmail: string;
}

export interface KorapayDisburseResult {
  reference: string;
  status: string;
  raw: Record<string, unknown>;
}

export class KorapayError extends Error {
  readonly status: number;
  readonly invalidAccount: boolean;
  readonly transient: boolean;
  readonly code?: string;
  constructor(
    message: string,
    status = 400,
    opts: { invalidAccount?: boolean; transient?: boolean; code?: string } = {},
  ) {
    super(message);
    this.status = status;
    this.invalidAccount = Boolean(opts.invalidAccount);
    this.transient = Boolean(opts.transient);
    this.code = opts.code;
  }
}

export interface KorapayGatewayHealth {
  ok: boolean;
  httpStatus: number;
  message: string;
  publicKeyOk: boolean;
  publicKeyMessage: string;
  secretKeyOk: boolean;
  ngnAvailable?: number;
  ngnPending?: number;
}

const KORAPAY_TIMEOUT_MS = 10000;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class KorapayClient {
  private readonly baseUrl: string;
  private readonly publicKey: string;
  private readonly secretKey: string;

  constructor(env: Env) {
    this.baseUrl = (env.KORAPAY_BASE_URL || "https://api.korapay.com/merchant/api/v1").replace(/\/$/, "");
    this.publicKey = env.KORAPAY_PUBLIC_KEY || "";
    this.secretKey = env.KORAPAY_SECRET_KEY || "";
  }

  private get headers(): HeadersInit {
    return {
      Authorization: `Bearer ${this.secretKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
  }

  private get publicHeaders(): HeadersInit {
    return {
      Authorization: `Bearer ${this.publicKey || this.secretKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    };
  }

  hasPublicKey(): boolean {
    return this.publicKey.length > 0;
  }

  getPublicKey(): string {
    return this.publicKey;
  }

  hasSecretKey(): boolean {
    return this.secretKey.length > 0;
  }

  /**
   * Resilient upstream fetch with bounded retries for transient TLS resets, timeouts,
   * and 5xx hiccups. Never leaks raw OS/socket/TLS errors up to callers.
   */
  private async fetchUpstream(
    url: string,
    init: RequestInit,
    opts: { retries?: number; timeoutMs?: number; operation: string; friendlyFallback: string },
  ): Promise<Response> {
    const maxRetries = opts.retries ?? 0;
    const timeoutMs = opts.timeoutMs ?? KORAPAY_TIMEOUT_MS;
    let lastErr: unknown = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch(url, {
          ...init,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (RETRYABLE_STATUSES.has(res.status) && attempt < maxRetries) {
          await sleep(250 * (attempt + 1) + Math.floor(Math.random() * 120));
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (attempt < maxRetries) {
          await sleep(250 * (attempt + 1) + Math.floor(Math.random() * 120));
          continue;
        }
      }
    }

    logError("korapay_upstream_network_error", lastErr, {
      operation: opts.operation,
      attempts: maxRetries + 1,
    });
    throw new KorapayError(opts.friendlyFallback, 503, { transient: true });
  }

  async initializeCharge(input: KorapayInitializeChargeInput): Promise<KorapayInitializeChargeResult> {
    if (!this.hasSecretKey()) {
      throw new KorapayError("Payment checkout is temporarily unavailable. Please try again shortly.", 503);
    }

    const body: Record<string, unknown> = {
      amount: input.amountNgn,
      currency: "NGN",
      reference: input.reference,
      narration: input.narration,
      redirect_url: input.redirectUrl,
      channels: ["bank_transfer", "card", "pay_with_bank"],
      default_channel: "bank_transfer",
      customer: input.customer,
      merchant_bears_cost: false,
    };

    if (input.notificationUrl) {
      body.notification_url = input.notificationUrl;
    }
    if (input.metadata) {
      body.metadata = input.metadata;
    }

    const res = await this.fetchUpstream(
      `${this.baseUrl}/charges/initialize`,
      {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify(body),
      },
      {
        retries: 1,
        operation: "charges_initialize",
        friendlyFallback: "Our payment partner is taking a moment to respond. Please try again.",
      },
    );

    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: { reference?: string; checkout_url?: string };
    };

    if (!res.ok || !json.status || !json.data?.checkout_url) {
      throw new KorapayError(
        sanitizeUserErrorMessage(
          json.message,
          "Could not start checkout right now. Please try again in a moment.",
        ),
        res.ok ? 502 : res.status,
      );
    }

    return {
      reference: json.data.reference || input.reference,
      checkoutUrl: json.data.checkout_url,
      raw: json as unknown as Record<string, unknown>,
    };
  }

  async verifyCharge(reference: string): Promise<KorapayVerifyChargeResult> {
    if (!this.hasSecretKey()) {
      throw new KorapayError("Payment confirmation is temporarily unavailable. Please check again shortly.", 503);
    }

    const res = await this.fetchUpstream(
      `${this.baseUrl}/charges/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: this.headers,
      },
      {
        retries: 2,
        operation: "charges_verify",
        friendlyFallback: "Still checking with our payment partner. Please try again in a few moments.",
      },
    );

    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: {
        status?: string;
        reference?: string;
        amount?: number;
        amount_paid?: number;
        currency?: string;
      };
    };

    if (!res.ok || !json.status || !json.data) {
      throw new KorapayError(
        sanitizeUserErrorMessage(json.message, "Payment is still confirming. Please wait a few moments."),
        res.status,
      );
    }

    const rawPaid = json.data.amount_paid;
    const hasAmountPaid = rawPaid !== undefined && rawPaid !== null && String(rawPaid).trim() !== "";
    return {
      status: String(json.data.status || "pending").toLowerCase(),
      reference: json.data.reference || reference,
      amount: Number(json.data.amount ?? 0),
      amountPaid: hasAmountPaid ? Number(rawPaid) : undefined,
      currency: String(json.data.currency ?? "").trim().toUpperCase(),
      raw: json as unknown as Record<string, unknown>,
    };
  }

  /** Fetch fresh Nigerian bank list directly from Korapay (used by DB sync) */
  async fetchLiveNigerianBanks(): Promise<NigerianBank[]> {
    if (!this.hasPublicKey() && !this.hasSecretKey()) {
      return [];
    }
    const res = await this.fetchUpstream(
      `${this.baseUrl}/misc/banks?countryCode=NG`,
      {
        method: "GET",
        headers: this.publicHeaders,
      },
      {
        retries: 2,
        operation: "misc_banks_list",
        friendlyFallback: "Could not refresh the full bank list right now.",
      },
    );

    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: Array<{ name?: string; code?: string; slug?: string }>;
    };

    if (!res.ok || !json.status || !Array.isArray(json.data) || json.data.length === 0) {
      logError("korapay_banks_list_degraded", new Error(json.message || `HTTP ${res.status}`), {
        httpStatus: res.status,
      });
      return [];
    }

    return json.data
      .filter((b): b is { name: string; code: string; slug?: string } => Boolean(b.name && b.code))
      .map((b) => ({
        name: b.name,
        code: b.code,
        slug: b.slug || b.code,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async resolveBankAccount(
    bankCode: string,
    accountNumber: string,
  ): Promise<{ accountName: string; accountNumber: string; bankCode: string; source: "korapay" }> {
    const res = await this.fetchUpstream(
      `${this.baseUrl}/misc/banks/resolve`,
      {
        method: "POST",
        headers: this.publicHeaders,
        body: JSON.stringify({
          bank: bankCode,
          account: accountNumber,
          currency: "NGN",
        }),
      },
      {
        retries: 1,
        timeoutMs: 5500,
        operation: "misc_banks_resolve",
        friendlyFallback:
          "Our banking network had a brief connection hiccup. Please wait a second and tap Verify again.",
      },
    );

    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: { account_name?: string; account_number?: string; bank_code?: string; code?: string };
    };

    if (res.ok && json.status && json.data?.account_name) {
      return {
        accountName: json.data.account_name,
        accountNumber: json.data.account_number || accountNumber,
        bankCode: json.data.bank_code || bankCode,
        source: "korapay",
      };
    }

    if (res.status === 400 || res.status === 422) {
      throw new KorapayError(
        sanitizeUserErrorMessage(
          json.message,
          "We couldn't find this bank account. Please check the bank and 10-digit account number.",
        ),
        res.status,
        { invalidAccount: true, code: json.data?.code },
      );
    }

    throw new KorapayError(
      sanitizeUserErrorMessage(
        json.message,
        "We could not verify this bank account right now. Please try again in a moment.",
      ),
      res.status || 502,
      { invalidAccount: false, transient: res.status >= 500 },
    );
  }

  async getBalances(): Promise<{ ngnAvailable: number; ngnPending: number; raw: Record<string, unknown> }> {
    if (!this.hasSecretKey()) {
      throw new KorapayError("KORAPAY_SECRET_KEY is not configured", 500);
    }
    const res = await this.fetchUpstream(
      `${this.baseUrl}/balances`,
      {
        method: "GET",
        headers: this.headers,
      },
      {
        retries: 2,
        operation: "balances",
        friendlyFallback: "Could not reach Korapay balances endpoint right now.",
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: {
        NGN?: { available_balance?: number; pending_balance?: number };
      };
    };
    if (!res.ok || !json.status || !json.data) {
      throw new KorapayError(json.message || `Korapay balances check failed (HTTP ${res.status})`, res.status);
    }
    return {
      ngnAvailable: Number(json.data.NGN?.available_balance ?? 0),
      ngnPending: Number(json.data.NGN?.pending_balance ?? 0),
      raw: json as unknown as Record<string, unknown>,
    };
  }

  async verifyTransfer(reference: string): Promise<KorapayVerifyChargeResult> {
    if (!this.hasSecretKey()) {
      throw new KorapayError("KORAPAY_SECRET_KEY is not configured", 500);
    }
    const res = await this.fetchUpstream(
      `${this.baseUrl}/transactions/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: this.headers,
      },
      {
        retries: 2,
        operation: "transactions_verify",
        friendlyFallback: "Could not check transfer status right now.",
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: { status?: string; reference?: string; amount?: number; currency?: string };
    };
    if (!res.ok || !json.status || !json.data) {
      throw new KorapayError(json.message || `Korapay transfer verification failed (HTTP ${res.status})`, res.status);
    }
    return {
      status: String(json.data.status || "pending").toLowerCase(),
      reference: json.data.reference || reference,
      amount: Number(json.data.amount || 0),
      currency: String(json.data.currency || "NGN"),
      raw: json as unknown as Record<string, unknown>,
    };
  }

  async checkGatewayHealth(): Promise<KorapayGatewayHealth> {
    let publicKeyOk = false;
    let publicKeyMessage = "KORAPAY_PUBLIC_KEY is not configured.";

    if (this.hasPublicKey()) {
      try {
        const res = await this.fetchUpstream(
          `${this.baseUrl}/misc/banks?countryCode=NG`,
          {
            method: "GET",
            headers: this.publicHeaders,
          },
          {
            retries: 1,
            operation: "health_public_key",
            friendlyFallback: "Could not reach Korapay with public key right now.",
          },
        );
        const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: unknown[] };
        if (res.ok && json.status && Array.isArray(json.data)) {
          publicKeyOk = true;
          publicKeyMessage = `Ready — Inline Checkout active (${json.data.length} live Nigerian banks loaded).`;
        } else {
          publicKeyMessage = sanitizeUserErrorMessage(
            json.message,
            `Public key check returned HTTP ${res.status}.`,
          );
        }
      } catch (err) {
        publicKeyMessage = sanitizeUserErrorMessage(err, "Could not reach Korapay with public key right now.");
      }
    }

    if (!this.hasSecretKey()) {
      return {
        ok: false,
        httpStatus: 500,
        message: "KORAPAY_SECRET_KEY is not configured.",
        publicKeyOk,
        publicKeyMessage,
        secretKeyOk: false,
      };
    }

    try {
      const bal = await this.getBalances();
      return {
        ok: true,
        httpStatus: 200,
        message: "Live Korapay secret-key API connected (balances, verification, and payouts ready).",
        publicKeyOk,
        publicKeyMessage,
        secretKeyOk: true,
        ngnAvailable: bal.ngnAvailable,
        ngnPending: bal.ngnPending,
      };
    } catch (err) {
      const status = err instanceof KorapayError ? err.status : 502;
      const rawMsg = sanitizeUserErrorMessage(err, "Could not reach Korapay right now.");
      const hint =
        status === 401
          ? `${rawMsg} Secret-key APIs (balances, verify, auto-payouts) are blocked by Kora's mandatory IP Whitelisting. Member payments still work via Inline Checkout + signed webhooks.`
          : rawMsg;
      return {
        ok: false,
        httpStatus: status,
        message: hint,
        publicKeyOk,
        publicKeyMessage,
        secretKeyOk: false,
      };
    }
  }

  async disburseToBank(input: KorapayDisburseInput): Promise<KorapayDisburseResult> {
    if (!this.hasSecretKey()) {
      throw new KorapayError("Live payout gateway is not configured.", 503);
    }

    const body = {
      reference: input.reference,
      destination: {
        type: "bank_account",
        amount: input.amountNgn,
        currency: "NGN",
        narration: input.narration,
        bank_account: {
          bank: input.bankCode,
          account: input.accountNumber,
        },
        customer: {
          name: input.customerName,
          email: input.customerEmail,
        },
      },
    };

    // Zero automatic retries on payout disbursement to prevent any risk of double payout
    const res = await this.fetchUpstream(
      `${this.baseUrl}/transactions/disburse`,
      {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify(body),
      },
      {
        retries: 0,
        operation: "transactions_disburse",
        friendlyFallback:
          "Could not confirm transfer with Korapay right now. Payout stays marked processing for safe reconciliation.",
      },
    );

    const json = (await res.json().catch(() => ({}))) as {
      status?: boolean;
      message?: string;
      data?: { reference?: string; status?: string };
    };

    if (!res.ok || !json.status) {
      throw new KorapayError(
        sanitizeUserErrorMessage(
          json.message,
          "Korapay transfer could not be confirmed right now. Please reconcile before retrying.",
        ),
        res.ok ? 502 : res.status,
      );
    }

    return {
      reference: json.data?.reference || input.reference,
      status: String(json.data?.status || "processing").toLowerCase(),
      raw: json as unknown as Record<string, unknown>,
    };
  }
}
