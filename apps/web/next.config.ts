import path from "node:path";

import type { NextConfig } from "next";

import {
  platformApiBaseUrl,
  platformRealtimeUrl,
  storageOrigin,
} from "./src/lib/platform/config";

const isDevelopment = process.env.NODE_ENV === "development";

/** GA4 (contract 422412-B, part 7): Google's hosts join the policy only when an id is built in. */
const analytics = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
  ? {
      script: " https://www.googletagmanager.com",
      connect:
        " https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://www.google.com",
      img: " https://*.google-analytics.com https://www.googletagmanager.com https://www.google.com",
    }
  : { script: "", connect: "", img: "" };

/**
 * The previous policy set only base-uri, frame-ancestors and object-src. With no
 * default-src to fall back on, scripts, forms and external loads were unrestricted,
 * so it mitigated nothing beyond clickjacking.
 *
 * `script-src` still allows 'unsafe-inline'. Next's own bootstrap and flight-data
 * scripts are inline, and the alternative -- a per-request nonce from the proxy --
 * requires dynamic rendering on every page (see
 * node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md). This app
 * prerenders 85 static pages, and a nonce in a response header cannot match a nonce
 * baked into prerendered HTML. So this is defence in depth, not XSS immunity: it
 * closes form hijacking, external script and style origins, framing, base-tag
 * rewriting and plugin embedding, and leaves inline script execution open.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""}${analytics.script}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${storageOrigin ? ` ${storageOrigin}` : ""}${analytics.img}`,
  "font-src 'self'",
  // ADR-016 §4: the API is same-origin at /api, so nothing else needs reaching.
  `connect-src 'self'${analytics.connect}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDevelopment ? [] : ["upgrade-insecure-requests"]),
].join("; ");

/** ADR-090: the game's multiplayer socket, to the Supabase project's Realtime. */
const gameRealtimeOrigin = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return "";
  try {
    const u = new URL(url);
    return ` ${u.protocol === "http:" ? "ws" : "wss"}://${u.host}`;
  } catch {
    return "";
  }
})();

/**
 * ADR-089: the game's Earth globe draws NASA GIBS imagery and Mapzen Terrarium heights
 * through <img>, its models' textures are read from blob: URLs, and its models are unpacked by
 * three's meshopt decoder, which is WebAssembly. So its page alone may load pictures from those
 * two hosts, fetch blob: URLs and compile WebAssembly ('wasm-unsafe-eval' allows no JS eval).
 * ADR-090: it may also open its multiplayer socket.
 */
const explorerGamePolicy = contentSecurityPolicy
  .replace(
    "script-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  )
  .replace(
    "img-src 'self' data: blob:",
    "img-src 'self' data: blob: https://gibs.earthdata.nasa.gov https://s3.amazonaws.com",
  )
  .replace("connect-src 'self'", `connect-src 'self' blob:${gameRealtimeOrigin}`);

/** ADR-115: on Jupiter the second edition plays a video in YouTube's own player, so its page alone may frame it. */
const explorerPlayPolicy = `${explorerGamePolicy}; frame-src https://www.youtube-nocookie.com`;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The dev badge sits in the bottom-left corner, over the live room's phone dock.
  devIndicators: false,
  reactStrictMode: true,
  // Serves app/global-not-found.tsx for the proxy's 404s; without it they get Next's bare page.
  // inlineCss (ADR-107): a page's styles arrive in its HTML, so the first paint waits on no
  // stylesheet request. They are about 30 KB compressed; client navigation does not refetch them.
  experimental: { globalNotFound: true, inlineCss: true },
  // ADR-104: pictures through next/image come as AVIF where the browser takes it, else WebP.
  images: { formats: ["image/avif", "image/webp"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            // The Night Sky asks this origin for a position ("Use my location") and the back camera
            // (its live view); no frame may.
            value: "camera=(), microphone=(), geolocation=(self)",
          },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
        ],
      },
      {
        // Listed after the site-wide entry, so this policy replaces it on the game's page.
        source: "/:locale(en|ka)/explorer/classic",
        headers: [{ key: "Content-Security-Policy", value: explorerGamePolicy }],
      },
      {
        source: "/:locale(en|ka)/explorer/play",
        headers: [{ key: "Content-Security-Policy", value: explorerPlayPolicy }],
      },
      {
        // The game's planets, models and Tbilisi terrain change only with a new release.
        source: "/:game(voyage|odyssey)/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        // The Night Sky's data and pictures change only with a rebuilt file, which takes a
        // new name when its layout changes: a day fresh, then a week served while checked.
        source: "/sky/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
  // Design slice B4: /network was one site drawn as a network. Its content is a
  // section of /observatory now, and the old address keeps working (308).
  async redirects() {
    return [
      {
        source: "/:locale(en|ka)/network",
        destination: "/:locale/observatory#network",
        permanent: true,
      },
    ];
  },
  // ADR-016 §4: the API is served on this host at /api. In production the reverse
  // proxy routes /api before a request reaches this app; in development this
  // rewrite stands in for it, so the API sees this origin and its cookies land here.
  // The realtime service's two paths (ADR-011) are the same arrangement: the mission
  // channel's WebSocket upgrade and the MJPEG stream, both on this origin.
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${platformApiBaseUrl}/:path*` },
      { source: "/ws/mission/:id", destination: `${platformRealtimeUrl}/ws/mission/:id` },
      {
        source: "/stream/mission/:id",
        destination: `${platformRealtimeUrl}/stream/mission/:id`,
      },
      // ADR-066: the spectator view, under the same path, so the demo's front needs nothing.
      {
        source: "/stream/mission/:id/spectate",
        destination: `${platformRealtimeUrl}/stream/mission/:id/spectate`,
      },
    ];
  },
  turbopack: {
    root: path.join(import.meta.dirname, "../.."),
  },
};

export default nextConfig;
