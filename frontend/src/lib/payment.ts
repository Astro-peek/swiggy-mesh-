import type { SubscriptionCheckoutResponse } from "@/types/api";
import { Failure } from "./api";
type Widget = {
  open: () => void;
  close: () => void;
  on: (event: string, fn: () => void) => void;
};
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => Widget;
  }
}
let script: Promise<void> | undefined;
export async function pay(
  order: SubscriptionCheckoutResponse,
  signal: AbortSignal,
  beforeOpen: () => void,
) {
  if (
    !/^rzp_test_[a-z0-9]+$/i.test(order.razorpay_key_id) ||
    !/^order_[a-z0-9]+$/i.test(order.razorpay_order_id) ||
    !order.subscription_id ||
    !Number.isSafeInteger(order.amount_paise) ||
    order.amount_paise <= 0 ||
    order.razorpay_order_id.startsWith("order_sbx_")
  )
    throw new Failure("sandbox");
  if (!window.Razorpay) {
    script ??= new Promise<void>((resolve, reject) => {
      const el = document.createElement("script");
      const fail = () => {
        script = undefined;
        el.remove();
        reject(new Failure("paymentScript"));
      };
      const timer = setTimeout(fail, 15000);
      el.onload = () => {
        clearTimeout(timer);
        if (window.Razorpay) resolve();
        else fail();
      };
      el.onerror = () => {
        clearTimeout(timer);
        fail();
      };
      el.src = "https://checkout.razorpay.com/v1/checkout.js";
      document.head.append(el);
    });
    await script;
    script = undefined;
  }
  if (!window.Razorpay || signal.aborted) throw new Failure("paymentScript");
  const Checkout = window.Razorpay;
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    function finish(code?: string) {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", abort);
      if (code) reject(new Failure(code));
      else resolve();
    }
    function abort() {
      finish("checkLater");
      widget.close();
    }
    const widget = new Checkout({
      key: order.razorpay_key_id,
      order_id: order.razorpay_order_id,
      amount: order.amount_paise,
      currency: "INR",
      name: "Swiggy Mess+ · Sandbox",
      handler: () => finish(),
      modal: { ondismiss: () => finish("cancelledPayment") },
    });
    signal.addEventListener("abort", abort, { once: true });
    widget.on("payment.failed", () => {
      finish("paymentFailed");
      widget.close();
    });
    try {
      beforeOpen();
      widget.open();
    } catch {
      finish("paymentScript");
    }
  });
}
