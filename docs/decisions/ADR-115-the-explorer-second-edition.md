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

## Amendment, 2026-12-29: Jupiter's keys and its video

The maintainer asked for the flying keys of the "Mateo O Algo" video on Jupiter, with that video's
own sound. The keys are drawn and voiced by the game. The video's sound is someone else's work, so
it is not copied into the repository: it plays in YouTube's own player (`youtube-nocookie.com`), in
sight, on Jupiter only, following the game's sound and pause, and it can be closed. This narrows
decision 3: `/explorer/play` alone may frame that one host; the first edition and every other page
may not. Nothing is requested from YouTube until the player has landed on Jupiter.

## Amendment, 2026-12-29: the game's own music, and no video

The maintainer did not want the video shown on Jupiter. YouTube's player may not be hidden, so it is
gone, and the page's permission to frame YouTube with it. The game now has music of its own, written
and synthesised for it (`scripts/make-score.py` in the game's repository; nothing sampled, nothing to
license): a piece each for the flight, the airless worlds, Mars and Venus, the giants and Earth, and a
short theme that plays once on arrival at Jupiter. It follows the game's one sound setting.

## Amendment, 2026-12-31: distant music, and flight with weight

The maintainer wants no YouTube player on the page, so the game keeps its own music, now heard from
far off: quieter, its highs lost, with an echo. Jupiter's keys keep the game's own sounds. The ship
flies with momentum, and its engines burn short and pale with a low rumble.

## Amendment, 2026-12-31 (later): new music, a chase, and the keys' kisses

The maintainer asked for new songs. Every piece is replaced by a new original one, and Jupiter has two:
a storm, and a chase that plays while the keys attack. The nearest key kisses at the crew, faster and
louder the closer it is. All of it is synthesised by `scripts/make-score.py` in the game's repository;
no recording is used.

## Amendment, 2027-01-02: the keys chant

The kisses are gone. While the keys chase, a recording of "keys, keys, keys" supplied by the maintainer, who confirmed
the right to use it, repeats louder and quicker as the nearest one closes in. A hit is only the thud of the shove.
