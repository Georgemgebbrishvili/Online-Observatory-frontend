# ADR-113: GA4 analytics, and structured data and share cards on every page

- **Status:** Accepted
- **Date:** 2026-12-08
- **Decided by:** the maintainer: contract 422412-B part 7 (production hardening), items 3
  (SEO), 4 (performance) and 5 (analytics); "build it, ID later" for the GA4 property.

## Decision

**GA4, off until an id is built in.** `NEXT_PUBLIC_GA_MEASUREMENT_ID` switches it on:
`components/layout/analytics.tsx` loads gtag once the page is idle (as the error monitor
does, ADR-104), and Google's hosts join `script-src`, `connect-src` and `img-src` only in
that build. Google signals and ad personalisation are off. Page views come from GA4's
enhanced measurement (history changes). Custom events, from `lib/analytics/track.ts`:

| Event | Sent when |
| --- | --- |
| `booking_reserved` | `createBooking` answered (value, GEL, minutes) |
| `purchase` | a paid booking, gift or star page opens within six hours of the order, once per browser |
| `payment_failed` | the bank's return says `declined` (with its code) or `expired` |
| `capture` | the mission channel's `MISSION_CAPTURE_READY` |
| `session_end` | `MISSION_SESSION_ENDED` (state, captures kept) |

The privacy page says so in a decided section, "Visit statistics".

**Share cards everywhere.** A page's own `openGraph` replaced the layout's and dropped the
locale's share card, so only the homepage had an `og:image`. `localizedMetadata` now names
`/{locale}/opengraph-image` on every page, for Open Graph and X.

**Structured data.** The footer carries the Organization (with `@id`) on every public
page; the homepage's WebSite points at it as publisher; pricing adds a Service with the
next slot's price as an Offer. The sitemap adds status and the three legal pages.

**Performance.** Measured on the production build with a Pixel 7 profile and 4x CPU:
LCP under 2.5 s and CLS under 0.05 on home, pricing, observatory, tonight, gift and sky.
Heavy code is already split (three.js, gsap, Lenis, Sentry load on demand; ADR-104/107);
no change was needed beyond the above.
