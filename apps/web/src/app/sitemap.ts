import type { MetadataRoute } from "next";

import { locales } from "@/i18n/config";
import { siteUrl } from "@/lib/seo";

const publicRoutes = [
  { path: "", changeFrequency: "weekly", priority: 1 },
  { path: "/observatory", changeFrequency: "monthly", priority: 0.8 },
  { path: "/vote", changeFrequency: "weekly", priority: 0.7 },
  { path: "/pricing", changeFrequency: "monthly", priority: 0.7 },
  { path: "/book", changeFrequency: "daily", priority: 0.7 },
  { path: "/explorer", changeFrequency: "monthly", priority: 0.6 },
  { path: "/tonight", changeFrequency: "daily", priority: 0.6 },
  { path: "/sky", changeFrequency: "daily", priority: 0.6 },
  { path: "/gift", changeFrequency: "monthly", priority: 0.5 },
  { path: "/stars", changeFrequency: "weekly", priority: 0.6 },
  { path: "/status", changeFrequency: "daily", priority: 0.4 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.2 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.2 },
  { path: "/refunds", changeFrequency: "yearly", priority: 0.2 },
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  return publicRoutes.flatMap((route) =>
    locales.map((locale) => ({
      url: new URL(`/${locale}${route.path}`, siteUrl).toString(),
      changeFrequency: route.changeFrequency,
      priority: route.priority,
      alternates: {
        languages: Object.fromEntries(
          locales.map((alternateLocale) => [
            alternateLocale,
            new URL(`/${alternateLocale}${route.path}`, siteUrl).toString(),
          ]),
        ),
      },
    })),
  );
}
