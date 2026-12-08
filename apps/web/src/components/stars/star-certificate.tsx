import type { StarName } from "@darkview/contracts";

import { brand } from "@/brand";
import { longDate } from "@/features/cards/dates";
import { constellationEn } from "@/features/stars/constellations";
import type { Locale } from "@/i18n/config";
import { constellationKa } from "@/i18n/resources/night-sky";
import { starsCopy } from "@/i18n/resources/stars";

/** ADR-114: the certificate, on the cream stock the gift ticket uses. Prints on its own. */
export function StarCertificate({ locale, star }: { locale: Locale; star: StarName }) {
  const copy = starsCopy[locale];
  const constellation =
    locale === "ka"
      ? (constellationKa[star.constellation] ?? star.constellation)
      : (constellationEn[star.constellation] ?? star.constellation);
  const named = star.registeredAt ?? star.createdAt;
  return (
    <article className="stars-certificate" aria-label={copy.certificate.kicker}>
      <p className="stars-certificate-kicker">{copy.certificate.kicker}</p>
      <h2 className="stars-certificate-name" lang={locale}>
        {star.starName}
      </h2>
      {star.dedicatedTo && (
        <p className="stars-certificate-for">
          {copy.certificate.dedicated(star.dedicatedTo)}
        </p>
      )}
      {star.message && <p className="stars-certificate-message">{star.message}</p>}
      <dl className="stars-certificate-facts">
        <div>
          <dt>{copy.star.code}</dt>
          <dd className="data">{star.starCode}</dd>
        </div>
        <div>
          <dt>{copy.star.constellation}</dt>
          <dd>{constellation}</dd>
        </div>
        <div>
          <dt>{copy.star.coords}</dt>
          <dd className="data">{star.coords}</dd>
        </div>
        <div>
          <dt>{copy.star.magnitude}</dt>
          <dd>{copy.star.magnitudeValue(star.mag)}</dd>
        </div>
      </dl>
      <p className="stars-certificate-date">
        {copy.certificate.namedOn(longDate(new Date(named), locale, "Asia/Tbilisi"))}
        {star.occasionDate
          ? ` · ${longDate(new Date(`${star.occasionDate}T12:00:00Z`), locale)}`
          : ""}
      </p>
      <footer className="stars-certificate-foot">
        <p className="stars-certificate-brand">
          {locale === "ka" ? brand.ka.nominative : brand.en.siteName}
        </p>
        <p>{copy.certificate.iau}</p>
      </footer>
    </article>
  );
}
