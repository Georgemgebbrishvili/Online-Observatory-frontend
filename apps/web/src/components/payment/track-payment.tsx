"use client";

import { useEffect } from "react";

import { track, trackOnce } from "@/lib/analytics/track";

type TrackPaymentProps = {
  category: "booking" | "gift" | "star";
  id: string;
  /** Paid, as the platform reads it now. */
  paid: boolean;
  priceMinor: number;
  createdAt: string;
  /** The bank's return query: `declined` or `expired` when the payment did not go through. */
  payment?: string;
  code?: string;
};

/** Older purchases opened again in a new browser are not counted as new sales. */
const FRESH_MS = 6 * 60 * 60 * 1000;

/** GA4: a purchase once it is paid, or the reason the bank gave when it was not. */
export function TrackPayment({
  category,
  code,
  createdAt,
  id,
  paid,
  payment,
  priceMinor,
}: TrackPaymentProps) {
  useEffect(() => {
    if (payment === "declined" || payment === "expired") {
      track({
        name: "payment_failed",
        params: { reason: payment === "expired" ? "expired" : code || "declined", item_category: category },
      });
      return;
    }
    if (!paid || priceMinor <= 0 || Date.now() - Date.parse(createdAt) > FRESH_MS) return;
    trackOnce(`purchase:${category}:${id}`, {
      name: "purchase",
      params: { transaction_id: id, value: priceMinor / 100, currency: "GEL", item_category: category },
    });
  }, [category, code, createdAt, id, paid, payment, priceMinor]);
  return null;
}
