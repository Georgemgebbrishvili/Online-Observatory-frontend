import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { PrintButton } from "@/components/gift/print-button";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { PaymentNotice } from "@/components/payment/payment-notice";
import { TrackPayment } from "@/components/payment/track-payment";
import { StarCertificate } from "@/components/stars/star-certificate";
import { Container } from "@/components/ui/container";
import { StatePanel } from "@/components/ui/state-panel";
import { readMyStars } from "@/features/stars/read";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { starsCopy } from "@/i18n/resources/stars";
import "@/styles/pages.css";
import "@/styles/stars.css";

type StarDetailProps = {
  params: Promise<{ locale: string; starNameId: string }>;
  searchParams: Promise<{ payment?: string | string[]; code?: string | string[] }>;
};

export async function generateMetadata({ params }: StarDetailProps): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return { title: starsCopy[locale].certificate.metadataTitle, robots: { index: false } };
}

/** ADR-114: one named star -- the certificate once registered, else what became of it. */
export default async function StarDetailPage({ params, searchParams }: StarDetailProps) {
  const { locale, starNameId } = await params;
  if (!isLocale(locale)) notFound();

  const copy = starsCopy[locale];
  const [dictionary, stars] = await Promise.all([getDictionary(locale), readMyStars()]);
  if (stars.kind === "signed-out") redirect(`/${locale}/sign-in`);

  const star =
    stars.kind === "ok" ? stars.items.find((item) => item.id === starNameId) : null;
  const back = (
    <Link className="page-link" href={`/${locale}/stars`}>
      {copy.certificate.back}
    </Link>
  );

  let body;
  if (stars.kind === "unreachable") {
    body = (
      <StatePanel
        variant="error"
        headingLevel={2}
        title={copy.title}
        description={copy.unreachable}
        action={back}
      />
    );
  } else if (!star) {
    body = (
      <StatePanel
        variant="empty"
        headingLevel={2}
        title={copy.title}
        description={copy.certificate.notFound}
        action={back}
      />
    );
  } else if (star.status === "REGISTERED") {
    body = (
      <div className="stars-detail" data-star={star.status}>
        <StarCertificate locale={locale} star={star} />
        <div className="stars-detail-actions">
          <PrintButton label={copy.certificate.print} />
          {back}
        </div>
      </div>
    );
  } else {
    const said =
      star.status === "CANCELLED"
        ? copy.certificate.cancelled
        : star.status === "NEEDS_ATTENTION"
          ? copy.certificate.attention
          : copy.certificate.pending;
    body = (
      <div data-star={star.status}>
        <StatePanel
          variant="empty"
          headingLevel={2}
          title={copy.status[star.status]}
          description={said}
          action={back}
        />
      </div>
    );
  }

  const query = await searchParams;
  return (
    <div className="site-frame">
      <SiteHeader locale={locale} navigation={dictionary.navigation} />
      <main className="public-page stars-page" id="main-content">
        <Container>
          <h1 className="visually-hidden">{copy.certificate.metadataTitle}</h1>
          <PaymentNotice locale={locale} query={query} retryHref={`/${locale}/stars`} />
          {star ? (
            <TrackPayment
              category="star"
              id={star.id}
              paid={star.status === "REGISTERED" || star.status === "NEEDS_ATTENTION"}
              priceMinor={star.priceMinor}
              createdAt={star.createdAt}
              payment={typeof query.payment === "string" ? query.payment : undefined}
              code={typeof query.code === "string" ? query.code : undefined}
            />
          ) : null}
          {body}
        </Container>
      </main>
      <SiteFooter
        footer={dictionary.footer}
        locale={locale}
        path={`stars/${starNameId}`}
      />
    </div>
  );
}
