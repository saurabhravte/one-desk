/**
 * Razorpay Checkout in the browser (T7.5b). The script is loaded only when someone
 * presses Upgrade. Checkout collects the payment itself; OneDesk never sees card details.
 */
export const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export type CheckoutResponse = {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
};

export type CheckoutOptions = {
  key: string;
  subscription_id: string;
  name: string;
  description: string;
  prefill: { email: string; name: string };
  theme?: { color: string };
  handler: (response: CheckoutResponse) => void;
  modal?: { ondismiss?: () => void };
};

type CheckoutInstance = { open: () => void };
type CheckoutConstructor = new (options: CheckoutOptions) => CheckoutInstance;

declare global {
  interface Window {
    Razorpay?: CheckoutConstructor;
  }
}

let loading: Promise<CheckoutConstructor> | null = null;

export function loadCheckout(): Promise<CheckoutConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () =>
      window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Checkout missing"));
    script.onerror = () => {
      loading = null;
      reject(new Error("Checkout didn't load"));
    };
    document.head.appendChild(script);
  });
  return loading;
}
