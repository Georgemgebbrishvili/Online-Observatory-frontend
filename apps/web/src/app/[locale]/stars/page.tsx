import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { StarPicker } from "@/components/stars/star-picker";
import { Container } from "@/components/ui/container";
import { formatPrice } from "@/components/booking/booking-night";
import { longDate } from "@/features/cards/dates";
import { readMyStars } from "@/features/stars/read";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { starsCopy } from "@/i18n/resources/stars";
import { getCurrentUser } from "@/lib/platform/session";
import { localizedMetadata } from "@/lib/seo";
import "@/styles/pages.css";
import "@/styles/stars.css";

// The buyer's stars are read when the page is opened.
export const dynamic = "force-dynamic";

type StarsPageProps = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: StarsPageProps): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const copy = starsCopy[locale];
  return localizedMetadata({
    locale,
    path: "stars",
    title: copy.metadataTitle,
    description: copy.metadataDescription,
  });
}

/** ADR-114: name a star, on the registry astroman.ge shares. */
export default async function StarsPage({ params }: StarsPageProps) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  const copy = starsCopy[locale];
  const [dictionary, user] = await Promise.all([getDictionary(locale), getCurrentUser()]);
  const mine = user ? await readMyStars() : null;

  return (
    <div className="site-frame">
      <SiteHeader locale={locale} navigation={dictionary.navigation} />
      <main className="public-page stars-page" id="main-content">
        <Container>
          {/* No title block (ADR-056): the heading is for the outline and assistive tech. */}
          <h1 className="visually-hidden">{copy.title}</h1>
          <section className="stars-intro" aria-labelledby="stars-intro-title">
            <h2 id="stars-intro-title" className="kicker">
              {copy.title}
            </h2>
            <p className="stars-lede">{copy.lede}</p>
            <ul className="stars-list-facts">
              <li>{copy.facts.price(formatPrice(4900, "GEL", locale))}</li>
              <li>{copy.facts.bright}</li>
              <li>{copy.facts.shared}</li>
            </ul>
          </section>
          <StarPicker locale={locale} signedIn={Boolean(user)} />
          <p className="stars-iau">{copy.facts.iau}</p>
          {mine && (
            <section className="stars-mine plate" aria-labelledby="stars-mine-title">
              <h2 id="stars-mine-title" className="plate-title">
                {copy.mine}
              </h2>
              {mine.kind !== "ok" ? (
                <p className="stars-note">{copy.unreachable}</p>
              ) : mine.items.length === 0 ? (
                <p className="stars-note">{copy.none}</p>
              ) : (
                <ul className="stars-rows">
                  {mine.items.map((star) => (
                    <li key={star.id} data-star-row={star.status}>
                      <span>{star.starName}</span>
                      <span className="data">{star.starCode}</span>
                      <span className="stars-status">{copy.status[star.status]}</span>
                      <span className="data">
                        {longDate(new Date(star.createdAt), locale, "Asia/Tbilisi")}
                      </span>
                      <Link className="page-link" href={`/${locale}/stars/${star.id}`}>
                        {copy.open}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </Container>
      </main>
      <SiteFooter footer={dictionary.footer} locale={locale} path="stars" />
    </div>
  );
}
