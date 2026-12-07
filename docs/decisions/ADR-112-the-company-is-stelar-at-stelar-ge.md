# ADR-112: The company is Stelar, at stelar.ge

- **Status:** Accepted
- **Date:** 2026-12-07
- **Decided by:** the maintainer, in session: "we change the company name to Stelar and
  change everything where we have stellar. georgian is the same. change the website top
  banner name also" and "migrate it to a new domain".
- **Amends:** ADR-025 (the name), ADR-052 §3 (the lockup's word)

## Decision

**The name is Stelar.** Every English and Latin-script spelling of Stellar a customer
can read becomes Stelar: `brand.ts`, the lockup, the Explorer game's places (Stelar
Base, Stelar Station, Stelar Academy), the mobile app's copy, the Play feature graphic,
emails and Bank of Georgia order descriptions (platform #223), and the live observatory,
telescope and camera names. The Georgian name სტელარი and its declensions are
unchanged.

**The lockup reads STELAR.** The wordmark keeps Archivo Expanded Black outlines: the
second L is dropped and A and R move left by its advance (786 units), so the box is
`43 -700 5234 712`.

**The site lives at stelar.ge.** The Fly front serves stelar.ge; pages on
stellar.astroman.ge and www.stelar.ge redirect there permanently, while `/api`, `/ws`,
`/stream` and `/healthz` still answer on the old host for the mobile app already
installed, open payments and the observatory agent. `APP_URL` is `https://stelar.ge` on
the website, the API and realtime.

**Identifiers stay.** Storage keys, cookies, `@darkview/*`, environment variable names,
the app's package id `ge.astroman.stellar`, repository and hosting project names are
not the name and are unchanged (as ADR-025 kept `darkview`).
