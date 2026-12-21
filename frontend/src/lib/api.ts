import type * as A from "@/types/api";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
let client: SupabaseClient | undefined;
const base = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export function auth() {
  if (
    !url?.startsWith("https://") ||
    !key ||
    !base ||
    !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(base)
  )
    throw new Failure("configuration");
  client ??= createClient(url, key, { auth: { detectSessionInUrl: false } });
  return client.auth;
}
export const endpoints = {
  me: ["GET", "/me"],
  profile: ["PATCH", "/me/profile"],
  taste: ["PUT", "/me/taste-profile"],
  erase: ["DELETE", "/me/data"],
  upload: ["POST", "/menus/upload"],
  draft: ["GET", "/menus/:id"],
  confirm: ["POST", "/menus/:id/confirm"],
  manual: ["POST", "/menus/manual"],
  feed: ["GET", "/discovery/recommendations"],
  dineout: ["GET", "/discovery/dineout"],
  order: ["POST", "/orders/checkout"],
  plans: ["GET", "/subscriptions/plans"],
  savings: ["POST", "/subscriptions/calculate-savings"],
  checkout: ["POST", "/subscriptions/checkout"],
  active: ["GET", "/subscriptions/active"],
  pause: ["POST", "/subscriptions/:id/pause"],
  cancel: ["POST", "/subscriptions/:id/cancel"],
  pass: ["POST", "/subscriptions/:id/qr-token"],
  kitchen: ["GET", "/partner/kitchen-summary"],
  redeem: ["POST", "/partner/redeem-qr"],
  hub: ["GET", "/games/hub"],
  start: ["POST", "/games/start"],
  submit: ["POST", "/games/submit"],
  spin: ["POST", "/games/spin"],
  suggest: ["POST", "/games/taste-suggestion/confirm"],
  wallet: ["GET", "/coins/wallet"],
  preview: ["POST", "/coins/redeem-preview"],
  tickets: ["GET", "/support/tickets"],
  ticket: ["POST", "/support/tickets"],
  message: ["POST", "/support/tickets/:id/messages"],
  evidence: ["POST", "/support/tickets/:id/evidence"],
  goodwill: ["POST", "/support/orders/:id/late-goodwill"],
  config: ["GET", "/ops/config"],
  update: ["PATCH", "/ops/config"],
  logs: ["GET", "/ops/audit-logs"],
} as const;
export interface Contract {
  me: [undefined, A.GetMeResponse];
  profile: [A.PatchProfileRequest, A.PatchProfileResponse];
  taste: [A.PutTasteProfileRequest, A.PutTasteProfileResponse];
  erase: [A.DeleteMyDataRequest, A.DeleteMyDataResponse];
  upload: [FormData, A.MenuUploadResponse];
  draft: [undefined, A.GetMenuUploadResponse];
  confirm: [A.ConfirmMenuRequest, A.ConfirmMenuResponse];
  manual: [A.ManualMenuRequest, A.ManualMenuResponse];
  feed: [undefined, A.DiscoveryRecommendationsResponse];
  dineout: [undefined, A.DiscoveryDineoutResponse];
  order: [A.OrderCheckoutRequest, A.OrderCheckoutResponse];
  plans: [undefined, A.SubscriptionPlansResponse];
  savings: [A.CalculateSavingsRequest, A.CalculateSavingsResponse];
  checkout: [A.SubscriptionCheckoutRequest, A.SubscriptionCheckoutResponse];
  active: [undefined, A.ActiveSubscriptionResponse];
  pause: [A.PauseSubscriptionRequest, A.PauseSubscriptionResponse];
  cancel: [A.CancelSubscriptionRequest, A.CancelSubscriptionResponse];
  pass: [A.GenerateQrTokenRequest, A.GenerateQrTokenResponse];
  kitchen: [undefined, A.PartnerKitchenSummaryResponse];
  redeem: [A.RedeemQrRequest, A.RedeemQrResponse];
  hub: [undefined, A.GamesHubResponse];
  start: [A.StartGameRequest, A.StartGameResponse];
  submit: [A.SubmitGameRequest, A.SubmitGameResponse];
  spin: [undefined, A.SpinThaliResponse];
  suggest: [A.ConfirmTasteSuggestionRequest, A.ConfirmTasteSuggestionResponse];
  wallet: [undefined, A.CoinsWalletResponse];
  preview: [A.RedeemPreviewRequest, A.RedeemPreviewResponse];
  tickets: [undefined, A.GetSupportTicketsResponse];
  ticket: [A.CreateSupportTicketRequest, A.CreateSupportTicketResponse];
  message: [A.PostSupportMessageRequest, A.PostSupportMessageResponse];
  evidence: [FormData, A.UploadEvidenceResponse];
  goodwill: [undefined, A.LateGoodwillResponse];
  config: [undefined, A.GetOpsConfigResponse];
  update: [A.PatchOpsConfigRequest, A.PatchOpsConfigResponse];
  logs: [undefined, A.GetOpsAuditLogsResponse];
}
export type Op = keyof Contract;
export type Output<K extends Op> = Contract[K][1];
export class Failure extends Error {
  constructor(
    public code: string,
    public id = "",
    public fields: string[] = [],
    public retryAt = 0,
  ) {
    super(code);
  }
}
const inflight = new Set<AbortController>();
const inflightGets = new Map<string, Promise<unknown>>();
const plansCache = new Map<string, { value: unknown; expiresAt: number }>();
let generation = 0;
const limits = new Map<Op, number>();
const knownErrors = new Set<string>([
  "ERR_UNAUTHORIZED",
  "ERR_FORBIDDEN",
  "ERR_VALIDATION",
  "ERR_RATE_LIMITED",
  "ERR_NOT_FOUND",
  "ERR_KILL_SWITCH_ACTIVE",
  "ERR_UNDERAGE_RESTRICTED",
  "ERR_ALLERGEN_UNVERIFIED",
  "ERR_MCP_TIMEOUT_FALLBACK",
  "ERR_CUTOFF_PASSED",
  "ERR_PAUSE_LIMIT_REACHED",
  "ERR_QR_EXPIRED",
  "ERR_QR_ALREADY_USED",
  "ERR_DAILY_COIN_CAP",
  "ERR_PRACTICE_ONLY",
  "ERR_INSUFFICIENT_COINS",
  "ERR_REDEMPTION_LIMIT_REACHED",
  "ERR_IDEMPOTENCY_CONFLICT",
  "ERR_EVIDENCE_LIMIT",
  "ERR_FILE_TOO_LARGE",
  "ERR_AI_UNAVAILABLE_FALLBACK",
]);
const statusCodes: Record<number, string> = {
  400: "ERR_VALIDATION",
  401: "ERR_UNAUTHORIZED",
  403: "ERR_FORBIDDEN",
  404: "ERR_NOT_FOUND",
  409: "conflict",
  413: "ERR_FILE_TOO_LARGE",
  422: "ERR_VALIDATION",
  429: "ERR_RATE_LIMITED",
};
export function resetSession() {
  inflight.forEach((c) => c.abort());
  inflight.clear();
  inflightGets.clear();
  plansCache.clear();
  generation++;
  limits.clear();
  sessionStorage.removeItem("mess.setup");
  sessionStorage.removeItem("mess.published");
  sessionStorage.removeItem("mess.discovery");
  sessionStorage.removeItem("mess.nudged");
}
export async function api<K extends Op>(
  op: K,
  body: Contract[K][0],
  options: { id?: string; query?: string; signal?: AbortSignal } = {},
): Promise<Output<K>> {
  const version = generation;
  const [method, path] = endpoints[op];
  if (
    path.includes(":id") &&
    (!options.id || !/^[-a-z0-9_]+$/i.test(options.id))
  )
    throw new Failure("ERR_VALIDATION");

  if (method === "GET") {
    const cacheKey = `${version}:${op}:${options.id ?? ""}:${options.query ?? ""}`;
    if (op === "plans") {
      const hit = plansCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) return hit.value as Output<K>;
    }
    let work = inflightGets.get(cacheKey) as Promise<Output<K>> | undefined;
    if (!work) {
      work = executeApi(
        op,
        body,
        { id: options.id, query: options.query },
        version,
        method,
        path,
      )
        .then((val) => {
          if (op === "plans" && version === generation) {
            plansCache.set(cacheKey, {
              value: val,
              expiresAt: Date.now() + 60_000,
            });
          }
          return val;
        })
        .finally(() => {
          inflightGets.delete(cacheKey);
        });
      inflightGets.set(cacheKey, work);
    }
    if (!options.signal) return work;
    if (options.signal.aborted) throw new Failure("timeout");
    return new Promise<Output<K>>((resolve, reject) => {
      const onAbort = () => reject(new Failure("timeout"));
      options.signal!.addEventListener("abort", onAbort, { once: true });
      work!.then(
        (val) => {
          options.signal?.removeEventListener("abort", onAbort);
          resolve(val);
        },
        (err) => {
          options.signal?.removeEventListener("abort", onAbort);
          reject(err);
        },
      );
    });
  }

  if (op === "checkout" || op === "cancel" || op === "pause") {
    plansCache.clear();
  }
  return executeApi(op, body, options, version, method, path);
}

async function executeApi<K extends Op>(
  op: K,
  body: Contract[K][0],
  options: { id?: string; query?: string; signal?: AbortSignal },
  version: number,
  method: string,
  path: string,
): Promise<Output<K>> {
  const {
    data: { session },
  } = await auth().getSession();
  if (version !== generation || options.signal?.aborted)
    throw new Failure("timeout");
  if (!session) {
    window.dispatchEvent(new Event("expired"));
    throw new Failure("ERR_UNAUTHORIZED");
  }
  let blockedUntil = limits.get(op) ?? 0;
  if (blockedUntil > Date.now())
    throw new Failure("ERR_RATE_LIMITED", "", [], blockedUntil);
  const controller = new AbortController();
  inflight.add(controller);
  const stop = () => controller.abort();
  if (options.signal?.aborted) stop();
  options.signal?.addEventListener("abort", stop);
  const timer = setTimeout(stop, 45000);
  try {
    const headers: Record<string, string> = {
      Authorization: "Bearer " + session.access_token,
    };
    const data = body instanceof FormData ? body : JSON.stringify(body);
    if (body && !(body instanceof FormData))
      headers["Content-Type"] = "application/json";
    const response = await fetch(
      base +
        path.replace(":id", encodeURIComponent(options.id ?? "")) +
        (options.query ? "?" + options.query : ""),
      {
        method,
        headers,
        body: data,
        signal: controller.signal,
        cache: "no-store",
        redirect: "error",
      },
    );
    if (controller.signal.aborted) throw new Failure("timeout");
    if (response.status === 429) {
      const header = response.headers.get("Retry-After") ?? "";
      blockedUntil = /^\d+$/.test(header)
        ? Date.now() + 1000 * Number(header)
        : Date.parse(header);
      if (!Number.isFinite(blockedUntil) || blockedUntil <= Date.now())
        blockedUntil = Date.now() + 60000;
      limits.set(op, blockedUntil);
    }
    const fallback =
      response.status >= 500
        ? "server"
        : (statusCodes[response.status] ?? "invalid");
    const result: A.ApiResponse<Output<K>> = await response
      .json()
      .catch(() => null);
    if (controller.signal.aborted || version !== generation)
      throw new Failure("timeout");
    if (response.status === 401) {
      const deleted =
        typeof result?.error?.message === "string" &&
        result.error.message.toLowerCase().includes("deleted");
      window.dispatchEvent(
        deleted
          ? new CustomEvent("expired", { detail: { deleted: true } })
          : new Event("expired"),
      );
    }
    if (
      typeof result?.meta?.request_id !== "string" ||
      typeof result.ok !== "boolean"
    )
      throw new Failure(fallback, "", [], blockedUntil);
    const { meta, error } = result;
    const requestId = /^[\w-]{1,100}$/.test(meta.request_id)
      ? meta.request_id
      : "";
    if (
      (op === "upload" || op === "message") &&
      (meta.fallback_used || error?.code === "ERR_AI_UNAVAILABLE_FALLBACK")
    )
      throw new Failure("ERR_AI_UNAVAILABLE_FALLBACK", requestId);
    if (
      !response.ok ||
      !result.ok ||
      error ||
      !result.data ||
      typeof result.data !== "object" ||
      Array.isArray(result.data)
    ) {
      const details = error?.details as
        { fieldErrors?: Record<string, unknown> } | undefined;
      if (error?.code === "ERR_IDEMPOTENCY_CONFLICT")
        window.dispatchEvent(new Event("reconcile"));
      throw new Failure(
        response.status < 500 && error && knownErrors.has(error.code)
          ? error.code
          : fallback,
        requestId,
        Object.keys(details?.fieldErrors ?? {}).filter((k) =>
          /^(full_name|date_of_birth|diet_pattern|budget_per_meal_inr|menu_date|meal_slot_id|amount|message|reason|quantity)$/.test(
            k,
          ),
        ),
        blockedUntil,
      );
    }
    return result.data;
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure(
      !navigator.onLine
        ? "offline"
        : controller.signal.aborted
          ? "timeout"
          : "network",
    );
  } finally {
    inflight.delete(controller);
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", stop);
  }
}
