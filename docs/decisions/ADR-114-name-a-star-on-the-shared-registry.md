# ADR-114: Name a star, on the registry astroman.ge shares

- **Status:** Accepted
- **Date:** 2026-12-08
- **Decided by:** the maintainer: "transfer and copy the Star naming feature to stelar from
  astroman", and, asked how, "Full port, shared registry".

## Decision

**One registry.** astroman.ge's Star Registry (about 36,000 Hipparcos stars, codes
`AST-<CON>-<NNNN>`) stays the only record of who named which star. Stelar's platform
reserves, confirms and releases stars through the registry's key-gated partner endpoint
(platform ADR, `REGISTRY_URL` + `REGISTRY_PARTNER_KEY`), so a star named on either site is
taken on both and is never sold twice. Stelar's reservations carry `owner_name = __stelar`.

**What Stelar sells.** The name and a certificate, no print: 49 GEL, 59 GEL for a star
brighter than magnitude 6.5, as astroman.ge prices its name-only product. The platform
prices the order; the page shows the same figure first. Paid at Bank of Georgia like a
gift (`purchaseStarName`), returning to `/{locale}/stars/{id}`.

**The pages.**

- `/{locale}/stars` (public): one constellation as seen from the ground, east to the
  left, its registry stars by brightness and colour on a canvas, named ones ringed in gold
  (`listTakenStars`); drag, zoom and tap. The same stars as a list, a "random free star"
  button and a search by code serve keyboards and screen readers. A chosen star shows its
  code, constellation, brightness, J2000 position and price, then the naming form (signed
  in) or a sign-in link. `?star=` or `#AST-…` opens a star; the last one is remembered for
  the tab. The buyer's stars are listed under it.
- `/{locale}/stars/{id}` (the buyer's, not indexed): the certificate on cream stock with
  Print, or what became of an unpaid, declined or `NEEDS_ATTENTION` order, under the
  bank's PaymentNotice.
- The pool is `public/sky/data/star-pool.json`, the registry's own columnar file
  (`tools/make-pool-min.py` on astroman.ge), so codes match by construction. Fetched only
  by this page.

**What it does not claim.** The page and the certificate say the IAU does not recognise
names sold by anyone, as astroman.ge's certificate does.

GA4 counts a paid star as `purchase` with `item_category: star` (ADR-113).
