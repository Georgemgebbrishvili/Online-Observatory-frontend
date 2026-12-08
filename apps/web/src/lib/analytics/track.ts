/**
 * GA4 (contract 422412-B, part 7). Off unless NEXT_PUBLIC_GA_MEASUREMENT_ID was built in:
 * then the loader in components/layout/analytics.tsx fetches gtag once the page is idle, and
 * every call here queues onto its dataLayer. Without an id every call is a no-op.
 */
export const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID ?? "";

export type AnalyticsEvent =
  | { name: "booking_reserved"; params: { value: number; currency: "GEL"; minutes: number } }
  | {
      name: "purchase";
      params: {
        transaction_id: string;
        value: number;
        currency: "GEL";
        item_category: "booking" | "gift" | "star";
      };
    }
  | { name: "payment_failed"; params: { reason: string; item_category: "booking" | "gift" | "star" } }
  | { name: "capture"; params: { mission_id: string } }
  | { name: "session_end"; params: { mission_id: string; state: string; captures: number } };

type Gtag = (...args: unknown[]) => void;

export function track(event: AnalyticsEvent) {
  if (!measurementId || typeof window === "undefined") return;
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  gtag?.("event", event.name, event.params);
}

/** A purchase is counted once per browser, though its page is opened again. */
export function trackOnce(key: string, event: AnalyticsEvent) {
  if (!measurementId || typeof window === "undefined") return;
  const storageKey = `ga:${key}`;
  try {
    if (window.localStorage.getItem(storageKey)) return;
    window.localStorage.setItem(storageKey, "1");
  } catch {
    // Private mode without storage: counting twice beats not counting.
  }
  track(event);
}
