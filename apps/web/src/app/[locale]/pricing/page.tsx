import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { PricingPage } from "@/components/pricing/pricing-page";
import { JsonLd } from "@/components/seo/json-ld";
import { readPricing } from "@/features/pricing/read";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { pricingPageCopy } from "@/i18n/resources/pricing";
import { localizedMetadata, priceNumber, siteUrl } from "@/lib/seo";
import "@/styles/pages.css";
import "@/styles/pricing.css";

type PricingRouteProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: PricingRouteProps): Promise<Metadata> {
  const { locale } = await params;

  if (!isLocale(locale)) {
    return {};
  }

  const copy = pricingPageCopy[locale];
  return localizedMetadata({
    locale,
    path: "pricing",
    title: copy.metadataTitle,
    description: copy.metadataDescription,
  });
}

export default async function PricingRoute({ params }: PricingRouteProps) {
  const { locale } = await params;

  if (!isLocale(locale)) {
    notFound();
  }

  const [dictionary, facts] = await Promise.all([getDictionary(locale), readPricing(locale)]);

  const copy = pricingPageCopy[locale];
  const price = facts.slot ? priceNumber(facts.slot.price) : null;
  const offer =
    facts.slot && price !== null
      ? {
          "@context": "https://schema.org",
          "@type": "Service",
          name: locale === "ka" ? "ტელესკოპთან სესია" : "Live telescope session",
          description: copy.metadataDescription,
          provider: { "@id": `${siteUrl.origin}/#organization` },
          areaServed: "Worldwide",
          offers: {
            "@type": "Offer",
            price: price.toFixed(2),
            priceCurrency: "GEL",
            url: new URL(`/${locale}/pricing`, siteUrl).toString(),
            availability: "https://schema.org/InStock",
          },
        }
      : null;
  return (
    <div className="site-frame">
      {offer ? <JsonLd data={offer} /> : null}
      <SiteHeader locale={locale} navigation={dictionary.navigation} />
      <PricingPage facts={facts} locale={locale} />
      <SiteFooter footer={dictionary.footer} locale={locale} path="pricing" />
    </div>
  );
}
