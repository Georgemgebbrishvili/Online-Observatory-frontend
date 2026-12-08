import { expect, test, type Page } from "@playwright/test";

import {
  appRoutes,
  locales,
  operatorRoutes,
  parameterisedRoutes,
  publicRoutes,
  signedOutRoutes,
} from "./routes";

/**
 * The visual gate. Every public and every /app route, both languages, phone and
 * desktop, compared against baselines generated only inside the Playwright container
 * (`npm run visual:update`). Fonts rasterise differently on macOS, so a baseline
 * from anywhere else would fail CI for reasons that are not changes to the product.
 */
test.skip(
  process.platform !== "linux",
  "Visual baselines exist only for the Playwright container: run `npm run visual`.",
);

// A fixed instant for everything the browser computes. What the server renders from
// its own clock is masked instead.
const fixedTime = new Date("2026-09-25T20:00:00+04:00");

const widths = [
  { name: "390", viewport: { width: 390, height: 844 } },
  { name: "1440", viewport: { width: 1440, height: 900 } },
] as const;

function masks(page: Page) {
  return [
    page.locator("time"),
    // /pricing: the next open night by the server's clock; the whole line, so the
    // mask's box keeps its width when the day's name is longer.
    page.locator(".pricing-tonight header p"),
    page.locator(".live-time"),
    // /status: the fake platform's hours and ages are relative to the server's clock.
    page.locator(".status-page tbody th"),
    page.locator("[data-field]").filter({ hasText: /\d{1,2}:\d{2}|ago|წინ/ }),
    page.locator(".status-observatory .data"),
    page.locator(".status-source"),
    // The room's forecast hour is the one the server read it in.
    page.locator(".room-reading-live"),
    // The live stream: a frame has arrived or not yet, and it is not waited on (below).
    page.locator(".live-feed [data-live-stream]"),
    // The operator overview's ages are the server's clock against the fake's readings.
    page.locator(".operator-freshness"),
    page.locator("[data-age]"),
    // A hash of the server's error, whose length changes with the code that threw it:
    // the whole line, so the mask's box does not.
    page.locator(".route-error-digest"),
    // The legal contents: Georgian rows of fractional height, whose text lands a pixel
    // apart from one run to the next.
    page.locator(".legal-toc ol"),
    // The observatory console's clocks and the stations' local times run on the browser's
    // clock, which is held, and on the server's first render, which is not.
    page.locator(".oh-clock"),
    // The Night Sky's clock and date are the moment it was opened.
    page.locator(".sky-clock"),
    page.locator(".sky-dock-time"),
    page.locator(".sky-dock-date"),
    page.locator(".sky-computed-time"),
    page.locator(".oh-tncard"),
    page.locator(".oh-tgcard .oh-best"),
    page.locator(".oh-row__meta"),
    page.locator(".oh-apcard .oh-kv"),
    // The picked target's altitude, RA and Dec, worked out for the moment it is drawn.
    page.locator(".oh-kvline"),
    // The booking board's nights are the server's next seven days; the session's rows
    // and the phone's bar carry the chosen one.
    page.locator(".board-nights"),
    page.locator(".board-rows"),
    page.locator(".board-bar"),
    // ADR-074's board: the strip's seven nights, the chosen night's name and the
    // session card's date line (visual.css keeps the name to one line).
    page.locator(".night-strip"),
    page.locator(".board-step:has(.board-aside) h2"),
    page.locator(".board-sum-meta"),
    // ADR-110: the night band is the server's tonight; the next night and the figures
    // are picked by the clock.
    page.locator(".night-band"),
    page.locator(".nights-next"),
    page.locator(".nights-figures dd"),
    // How many slots are open this week, on /pricing.
    page.locator(".pricing-tonight footer small"),
    // The board's night bar: sunset, twilight and the Moon for the server's tonight.
    page.locator(".night"),
    // The calendar's month, its night note and the month's special nights follow the
    // server's today: which row is shown, the Moon's line, how many nights are left.
    page.locator(".cal-month"),
    page.locator(".cal-note"),
    page.locator(".cal-list"),
    // ADR-087: the homepage's story reads the server's tonight: which planet the hero
    // names, which showpieces are up, the night's clock and card, the ticket's night and
    // target. Its drawn skies are hidden in visual.css, so the words over them still count.
    page.locator(".hs-ln:nth-child(3) p"),
    page.locator(".hs-track"),
    page.locator(".hs-ncard"),
    // The whole list: a night's name is as long as its weekday, and the mask's box with it.
    page.locator(".hs-ticket dl"),
  ];
}

async function capture(
  page: Page,
  route: string,
  locale: string,
  width: string,
  label = route,
) {
  await page.clock.setFixedTime(fixedTime);
  // ADR-087: the homepage is a pinned scroll story; it is captured still, as reduced
  // motion shows it.
  if (!route) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${locale}${route ? `/${route}` : ""}`);
  await expect(page.locator("h1").first()).toBeAttached();
  // Every image decoded. Not "networkidle": the dev server holds connections open,
  // and on some routes it never settles.
  // The live room settles first: a feed still starting or connecting is a moment, not a
  // state. Its MJPEG stream never "completes" -- it replaces itself -- so it is not waited on.
  await page.waitForFunction(() => !document.querySelector(".room [data-live-busy]"));
  // The operator's lists and console are fetched by the browser: loaded, not mid-way.
  await page.waitForFunction(
    () =>
      !document.querySelector(':is(.operator-list, .operator-manual)[aria-busy="true"]'),
  );
  // A full-page capture shows what is below the fold, which a lazy image never loads
  // unless scrolled to: the completed room's capture tiles sit there at 390.
  await page.evaluate(() => {
    for (const image of document.querySelectorAll<HTMLImageElement>(
      'img[loading="lazy"]',
    )) {
      image.loading = "eager";
    }
  });
  await page.waitForFunction(() =>
    [...document.images].every(
      (image) => image.complete || "liveStream" in image.dataset,
    ),
  );

  // The body face for the locale (ADR-039): Geist for English, FiraGO for Georgian.
  const bodyFace = locale === "ka" ? "firago" : "geist";
  const bodyLoaded = await page.evaluate(async (face) => {
    await document.fonts.ready;
    return [...document.fonts].some((loaded) => {
      const family = loaded.family.toLowerCase();
      // next/font also declares a "<face> Fallback" from a system font: not the face.
      return (
        family.includes(face) &&
        !family.includes("fallback") &&
        loaded.status === "loaded"
      );
    });
  }, bodyFace);
  expect(bodyLoaded, `${bodyFace} must be loaded before capture`).toBe(true);

  // No page is wider than the screen: nothing scrolls sideways on a phone.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `/${locale}/${route} at ${width} scrolls sideways`).toBe(0);

  // A query string is part of some routes; a file name keeps letters, digits and dashes.
  const name = `${locale}-${(label || "home").replace(/[^a-z0-9-]+/gi, "-")}-${width}.png`;
  await expect(page).toHaveScreenshot(name, {
    fullPage: true,
    mask: masks(page),
    stylePath: "e2e/visual.css",
    // The design system is over 34,000 px tall: in Georgian, one capture can take longer
    // than the default 15 s.
    timeout: 45_000,
  });
}

for (const { name: width, viewport } of widths) {
  test.describe(`public at ${width}`, () => {
    test.use({ viewport, storageState: { cookies: [], origins: [] } });

    for (const locale of locales) {
      // verify-email: where registering lands. not-found: any address that matches no
      // route. reset-password: its "sent" answer, and a reset link (ADR-040).
      for (const route of [
        ...publicRoutes,
        ...signedOutRoutes,
        "verify-email",
        "reset-password?sent=1",
        "reset-password/a-reset-link-token-for-the-visual-gate",
        "not-found",
      ]) {
        test(`${locale} /${route}`, async ({ page }) => {
          await capture(page, route, locale, width);
        });
      }
    }
  });

  test.describe(`app at ${width}`, () => {
    test.use({ viewport, storageState: "e2e/.auth/observer.json" });

    for (const locale of locales) {
      for (const route of [...appRoutes, ...parameterisedRoutes]) {
        test(`${locale} /${route}`, async ({ page }) => {
          await capture(page, route, locale, width);
        });
      }
    }
  });

  test.describe(`operator at ${width}`, () => {
    test.use({ viewport, storageState: "e2e/.auth/operator.json" });

    for (const locale of locales) {
      for (const route of operatorRoutes) {
        test(`${locale} /${route}`, async ({ page }) => {
          await capture(page, route, locale, width);
        });
      }
    }
  });

  // The route error screen. The fake platform fails every catalogue read for this one
  // operator, and the targets page does not catch it.
  test.describe(`error at ${width}`, () => {
    test.use({ viewport, storageState: { cookies: [], origins: [] } });

    for (const locale of locales) {
      test(`${locale} route error`, async ({ page }) => {
        await page.goto(`/${locale}/sign-in`);
        await page.locator('input[type="email"]').fill("failing@darkview.test");
        await page.locator('input[type="password"]').fill("correct horse battery");
        await page.locator('button[type="submit"]').click();
        await expect(page).toHaveURL(new RegExp(`/${locale}/app$`));
        await capture(page, "admin/targets", locale, width, "error");
      });
    }
  });
}
