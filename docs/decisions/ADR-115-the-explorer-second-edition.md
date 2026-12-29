# ADR-115 — Stelar Explorer, second edition: stations on every planet and the ISS inside

- **Date:** 2026-12-29
- **Status:** APPROVED (2026-12-29)
- **Decided by:** project maintainer (Nika), in session: "add this game to stelar.ge and make
  buildable stations on every planet", with the ISS dockable and weightless inside.
- **Builds on:** `ADR-089` (the game plays on this site) and `ADR-090` (guests and rooms).

## Decision

1. **`/[locale]/explorer/play` is the second edition.** Its engine is `apps/web/src/odyssey/`
   and its assets `apps/web/public/odyssey/`, copied from the club game's `stations` branch
   under the rules of ADR-089: own no-account host, own import and asset paths, Stelar's names,
   English only, skipped by the linters and the brand test.
2. **The first edition stays, at `/[locale]/explorer/classic`.** It has what the second does
   not: driving in Tbilisi, the Mars colony's people, the secret bases, Stelar Station. The
   Explorer page links to it in one line.
3. **Nothing new is reached.** The forecast fetch and the offline worker are removed; the shared
   colony is off, because the host has no accounts, so a base is kept in the browser. Both
   editions use the policy ADR-089 gives the game's page.
4. **Rooms do not mix.** The second edition meets in channels of its own (`odyssey-*`).

## Consequences

- The repository grows by about 65 MB of game assets.
- A refresh is the same copy and rewrite again, into `src/odyssey/`.
- If the first edition's extras are carried over, it can be removed with its 27 MB.
