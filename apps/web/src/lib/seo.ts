import type { Metadata } from "next";

import type { Locale } from "@/i18n/config";
import { brand } from "@/brand";

export const siteUrl = new URL(process.env.APP_URL ?? "http://localhost:3000");

export function localizedMetadata({
  description,
  locale,
  path = "",
  title,
}: {
  description: string;
  locale: Locale;
  path?: string;
  title: string;
}): Metadata {
  const localizedPath = path ? `/${path}` : "";
  const canonical = `/${locale}${localizedPath}`;
  // A page's own openGraph replaces the layout's, and with it the locale's share card
  // (app/[locale]/opengraph-image.tsx), so every page names that card again.
  const image = { url: `/${locale}/opengraph-image`, width: 1200, height: 630, alt: title };

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        en: `/en${localizedPath}`,
        ka: `/ka${localizedPath}`,
        "x-default": `/en${localizedPath}`,
      },
    },
    openGraph: {
      type: "website",
      url: canonical,
      title,
      description,
      siteName: brand.en.siteName,
      locale: locale === "ka" ? "ka_GE" : "en_US",
      alternateLocale: locale === "ka" ? ["en_US"] : ["ka_GE"],
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}

export const privatePageMetadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

/** Contract 422412-B part 7: who runs the site, on every public page (schema.org). */
export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${siteUrl.origin}/#organization`,
    name: brand.en.siteName,
    alternateName: brand.ka.nominative,
    url: siteUrl.origin,
    logo: new URL("/icon.svg", siteUrl).toString(),
    address: {
      "@type": "PostalAddress",
      addressLocality: "Tbilisi",
      addressCountry: "GE",
    },
    parentOrganization: { "@type": "Organization", name: "Astroman", url: "https://astroman.ge" },
  };
}

/** A price as the site prints it ("40.50 ₾", "40,50 ₾") as a number, or null. */
export function priceNumber(price: string): number | null {
  const value = Number.parseFloat(price.replace(/[^\d.,]/g, "").replace(",", "."));
  return Number.isFinite(value) ? value : null;
}
