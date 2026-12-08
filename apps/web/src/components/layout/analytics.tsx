"use client";

import { useEffect } from "react";

import { measurementId } from "@/lib/analytics/track";

/**
 * GA4, only when a measurement id was built in. gtag arrives once the page is idle, after its
 * first paint and its own scripts, as the error monitor does (ADR-104). Page views come from
 * GA4's enhanced measurement, which follows the app's history changes itself.
 */
export function Analytics() {
  useEffect(() => {
    if (!measurementId) return;
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
    w.dataLayer = w.dataLayer ?? [];
    w.gtag = function gtag() {
      // gtag reads the arguments object itself, not an array.
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer.push(arguments);
    };
    w.gtag("js", new Date());
    w.gtag("config", measurementId, { allow_google_signals: false, allow_ad_personalization_signals: false });
    const load = () => {
      const script = document.createElement("script");
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
      document.head.append(script);
    };
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(load, { timeout: 4000 });
    } else {
      setTimeout(load, 2000);
    }
  }, []);
  return null;
}
