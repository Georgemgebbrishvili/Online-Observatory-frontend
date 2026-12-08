import type {
  LoyaltyAccount,
  LoyaltyScheme,
  ObservatoryHorizon,
  ObservatoryUptime,
  StarName,
  TonightSession,
} from "@darkview/contracts";
import type { Metadata } from "next";
import "@/styles/booking.css";
import "@/styles/booking-board.css";
import "@/styles/target-art.css";
import "@/styles/room.css";
import "@/styles/room-console.css";
import "@/styles/collection.css";
import "@/styles/design-system.css";
import "@/styles/pages.css";
import "@/styles/homepage.css";
import "@/styles/profile.css";
import "@/styles/observatory-console.css";
import "@/styles/observatory-hub.css";
import "@/styles/skychaser-card.css";
import "@/styles/cards.css";
import "@/styles/status.css";
import "@/styles/tonight.css";
import "@/styles/gift.css";
import "@/styles/stars.css";
import "@/styles/loyalty.css";
import { notFound } from "next/navigation";

import { CalendarSpecimens } from "./calendar-specimens";
import { CardSpecimens } from "./card-specimens";
import { ConsoleSpecimens } from "./console-specimens";
import { CardOdds, PrizeList } from "@/components/cards/prize-list";

import { TargetAvailability } from "@/components/astronomy/target-availability";
import { BookingActionsView } from "@/components/booking/booking-actions";
import { BookingRow } from "@/components/booking/booking-list";
import { ReserveFormView } from "@/components/booking/reserve-form";
import { formatPrice, SlotRow } from "@/components/booking/booking-night";
import { formatSlot } from "@/features/booking/present";
import { bookingActionsCopy, bookingsCopy } from "@/i18n/resources/bookings";
import { rescheduleCopy } from "@/i18n/resources/reschedule";
import { reserveCopy } from "@/i18n/resources/reserve";
import { LiveFeed } from "@/components/room/live-feed";
import { MissionSteps } from "@/components/room/mission-steps";
import { PanelHead } from "@/components/room/panel-head";
import { PointingDial } from "@/components/room/pointing-dial";
import { SkyChart } from "@/components/room/sky-chart";
import { RoomPointing } from "@/components/room/room-pointing";
import { RoomHealth } from "@/components/room/room-health";
import { RoomTargetsView } from "@/components/room/room-targets";
import {
  RoomCaptureAction,
  RoomControlsView,
  RoomSessionView,
} from "@/components/room/room-controls";
import { RoomSharingView } from "@/components/room/room-sharing";
import { RoomTonightView } from "@/components/room/room-tonight";
import { TonightBannerView } from "@/components/tonight/tonight-banner";
import { TonightLive } from "@/components/tonight/tonight-live";
import { GiftCard } from "@/components/gift/gift-card";
import { MemberCard, TierLadder } from "@/components/loyalty/club-page";
import { TargetGuide } from "@/components/room/target-guide";
import { GiftFormView } from "@/components/gift/gift-form";
import { GiftTicket } from "@/components/gift/gift-ticket";
import { StarCertificate } from "@/components/stars/star-certificate";
import { tonightCopy } from "@/i18n/resources/tonight";
import { WatchView, type WatchPhase } from "@/components/room/mission-watch";
import { roomSharingCopy } from "@/i18n/resources/room-sharing";
import { roomControlsCopy } from "@/i18n/resources/room-controls";
import { roomSessionCopy } from "@/i18n/resources/room-session";
import { TargetPreview } from "@/components/room/target-preview";
import { PageGuide } from "@/components/guide/page-guide";
import { brand } from "@/brand";
import { TelescopeReel, StoryEyepiece, StoryFeedSpecimen, StoryStep, StoryTicket } from "@/components/home/home-story";
import { TonightList } from "@/components/home/tonight-list";
import type { LiveStatus } from "@/features/missions/live";
import { missionProgress, plateFor, type FeedPlates } from "@/features/missions/room";
import { fill } from "@/features/operator/format";
import { CaptureCard } from "@/components/collection/capture-card";
import { CaptureDownloads } from "@/components/collection/capture-downloads";
import { MissionStatus, missionStatuses } from "@/components/missions/mission-status";
import { LiveIndicator } from "@/components/observatory/live-indicator";
import { ModeNotice } from "@/components/observatory/mode-notice";
import {
  ObservatoryStatus,
  observatoryStatuses,
} from "@/components/observatory/observatory-status";
import { GoogleSignInButton } from "@/components/auth/google-sign-in";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, SurfacePanel } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Modal, Sheet } from "@/components/ui/dialog";
import { Dropdown } from "@/components/ui/dropdown";
import { Checkbox, Field, TextArea, TextInput } from "@/components/ui/form";
import { IconButton } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatePanel } from "@/components/ui/state-panel";
import { StatusIndicator } from "@/components/ui/status-indicator";
import { UptimeHistory } from "@/components/status/uptime-history";
import { Tabs } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { Container } from "@/components/ui/container";
import { formatCapturedAt } from "@/features/collection/present";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/get-dictionary";
import { captureDetailCopy, collectionGalleryCopy } from "@/i18n/resources/collection";
import { profileCopy } from "@/i18n/resources/profile";
import { roomCopy } from "@/i18n/resources/room";
import { statusCopy } from "@/i18n/resources/status";
import { targetCopy } from "@/i18n/resources/targets";
import { watchCopy } from "@/i18n/resources/watch";
import { palette } from "@/styles/tokens";

import {
  captureSpecimens,
  oddsSpecimen,
  prizeSpecimens,
  designSystemCopy,
  dialSpecimens,
  slotSpecimens,
  stepSpecimenHistory,
  targetSpecimens,
} from "./copy";

type DesignSystemPageProps = {
  params: Promise<{ locale: string }>;
};

// ADR-052 roles. The value column is the palette entry, or the cream or rule share.
const swatches = [
  ["night", palette.canvas],
  ["surface-base", palette.deep],
  ["surface-raised", "cream 6%"],
  ["surface-hover", "cream 11%"],
  ["border-subtle", "rule 12%"],
  ["border-strong", "rule 22%"],
  ["text-primary", palette.ink],
  ["text-secondary", palette.ink2],
  ["text-tertiary", palette.ink3],
  ["text-disabled", palette.ink4],
  ["accent", palette.red],
  ["action", palette.redFill],
  ["accent-ink", palette.redInk],
  ["live", palette.green],
  ["simulated", palette.gold],
  ["success", palette.green],
  ["warning", palette.gold],
  ["error", palette.error],
] as const;

const typeScale = [
  "display",
  "hero",
  "h1",
  "h2",
  "h3",
  "stat",
  "kicker",
  "body-lg",
  "body",
  "label",
  "caption",
  "mono",
] as const;

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

function LocateIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}

function SectionHeader({
  id,
  section,
}: {
  id: string;
  section: readonly [string, string, string, string];
}) {
  return (
    <header className="ds-section-header">
      <span>{section[0]}</span>
      <div>
        <h2 id={id}>{section[1]}</h2>
        <p>{section[2]}</p>
        <p className="ds-brand-ref">Brand Identity System v2.0 · {section[3]}</p>
      </div>
    </header>
  );
}

// ADR-084: the club's specimens, in the live seed's shape.
const schemeSpecimen: LoyaltyScheme = {
  pointsPerGel: 5,
  pointsPerGelRedeemed: 100,
  welcomeBonusPoints: 100,
  referralBonusPoints: 200,
  minimumPayableMinor: 100,
  progressMarkers: [5000],
  tiers: [
    { code: "MEMBER", nameEn: "Member", nameKa: "წევრი", thresholdPoints: 0, discountPercent: 10 },
    { code: "VIP", nameEn: "VIP", nameKa: "VIP", thresholdPoints: 20000, discountPercent: 20 },
  ],
};
const clubSpecimen: LoyaltyAccount = {
  userId: "00000000-0000-4000-8000-000000000001",
  balance: 4200,
  tierPoints: 6900,
  tier: schemeSpecimen.tiers[0],
  nextTier: schemeSpecimen.tiers[1],
  referralCode: "STAR7Q2K",
  recentEntries: [],
};

export async function generateMetadata({
  params,
}: DesignSystemPageProps): Promise<Metadata> {
  const { locale } = await params;

  if (!isLocale(locale)) return {};

  const copy = designSystemCopy[locale];
  return {
    title: copy.metadataTitle,
    description: copy.metadataDescription,
    robots: { index: false, follow: false },
  };
}

/** ADR-067: a paid gift, as its buyer reads it. The code is a specimen, not a real one. */
const starSpecimen = {
  id: "71000000-0000-4000-8000-000000000001",
  status: "REGISTERED",
  starCode: "AST-LYR-0007",
  hip: 91262,
  constellation: "Lyr",
  ra: 279.2347,
  dec: 38.7837,
  mag: 6.9,
  coords: "18h 36m 56.3s / +38° 47.0'",
  starName: "Nino's Star",
  dedicatedTo: "Nino",
  message: "For the clearest night of the year.",
  occasionDate: "2026-09-21",
  priceMinor: 4900,
  currency: "GEL",
  registeredAt: "2026-09-21T20:00:00.000Z",
  createdAt: "2026-09-21T19:58:00.000Z",
} as const satisfies StarName;

const giftSpecimen = {
  id: "70000000-0000-4000-8000-000000000001",
  status: "ACTIVE" as const,
  durationMinutes: 30,
  priceMinor: 4500,
  currency: "GEL" as const,
  code: "STLR-GIFT-7K2Q",
  codeLast4: "7K2Q",
  recipientEmail: null,
  recipientName: "Nino",
  message: "For the clearest night of the year.",
  expiresAt: "2027-09-21T20:00:00.000Z",
  redeemedBookingId: null,
  createdAt: "2026-09-21T20:00:00.000Z",
};

/**
 * The Tonight specimens' session. The frame is empty: nothing here stands for telescope
 * output.
 */
const tonightSpecimen: TonightSession = {
  missionId: "20000000-0000-4000-8000-000000000001",
  observatoryId: "10000000-0000-4000-8000-000000000001",
  target: { slug: "saturn", nameEn: "Saturn", nameKa: "სატურნი", type: "PLANET" },
  state: "OBSERVING",
  mode: "SIMULATED",
  endsAt: "2026-10-23T18:30:00.000Z",
  spectatorCapacity: 20,
  streamPath: `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="${palette.black}"/></svg>`,
  )}`,
};

/** A horizon for the SkyChart specimens: higher to the east, where the hills are. */
const skyHorizonSpecimen: ObservatoryHorizon = {
  observatoryId: "10000000-0000-4000-8000-000000000001",
  latitudeDegrees: 41.7,
  longitudeDegrees: 44.8,
  minAltitudeDegrees: 20,
  mask: [
    { azimuthDegrees: 0, minAltitudeDegrees: 22 },
    { azimuthDegrees: 60, minAltitudeDegrees: 30 },
    { azimuthDegrees: 120, minAltitudeDegrees: 26 },
    { azimuthDegrees: 240, minAltitudeDegrees: 20 },
  ],
};

/** Thirty fixed days for the UptimeHistory specimen: three unmeasured, one interrupted. */
const uptimeSpecimen: ObservatoryUptime = {
  observatoryId: "10000000-0000-4000-8000-000000000001",
  timezone: "Asia/Tbilisi",
  from: "2026-08-24T20:00:00.000Z",
  to: "2026-09-23T19:00:00.000Z",
  uptimePercent: 98.6,
  days: Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 7, 25 + index)).toISOString().slice(0, 10);
    const uptimePercent =
      index < 3 ? null : index === 20 ? 99.17 : index === 24 ? 71.4 : 100;
    return {
      date,
      measuredSeconds: uptimePercent === null ? 0 : 86_400,
      onlineSeconds:
        uptimePercent === null ? 0 : Math.round(86_400 * (uptimePercent / 100)),
      uptimePercent,
    };
  }),
  incidents: [
    { lostAt: "2026-09-18T14:10:00.000Z", restoredAt: "2026-09-18T21:00:00.000Z" },
    { lostAt: "2026-09-14T18:40:00.000Z", restoredAt: "2026-09-14T18:52:00.000Z" },
  ],
};

const bookingStatusSpecimens = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
] as const;

/** A fixed instant for the countdown specimens, so the page renders the same every time. */
const specimenNow = Date.parse("2030-01-15T18:20:00.000Z");
const specimenAt = (seconds: number) =>
  new Date(specimenNow + seconds * 1000).toISOString();
const specimenTargets = [
  { id: "30000000-0000-4000-8000-000000000006", name: "Saturn", current: true },
  { id: "30000000-0000-4000-8000-000000000021", name: "Albireo", current: false },
] as const;

const liveSpecimens: readonly LiveStatus[] = [
  "not-started",
  "starting",
  "connecting",
  "live",
  "reconnecting",
  "offline",
  "hold",
  "expired",
  "ended",
  "finishing",
  "parking",
  "parked",
  "stopped",
  "refused",
  "error",
];

export default async function DesignSystemPage({ params }: DesignSystemPageProps) {
  const { locale } = await params;

  if (!isLocale(locale)) notFound();

  const copy = designSystemCopy[locale];
  const room = roomCopy[locale];
  // The feed's plates as the first-party observatory fills them, for Saturn.
  const specimenPlates: FeedPlates = {
    instrument: [
      locale === "ka" ? `${brand.ka.genitive} ობსერვატორია` : `${brand.en.name} Observatory`,
      `${room.feed.camera} · ${room.feed.optics.F10_NATIVE}`,
    ],
    subject: { name: locale === "ka" ? "სატურნი" : "Saturn", coordinates: null },
  };
  const dictionary = await getDictionary(locale);

  return (
    <main id="main-content" className="design-system-page">
      <Container>
        <header className="ds-hero">
          <div>
            <p className="eyebrow">
              <span aria-hidden="true" />
              {copy.eyebrow}
            </p>
            <h1>{copy.title}</h1>
            <p>{copy.introduction}</p>
            <span className="ds-internal-label">{copy.internal}</span>
          </div>
        </header>

        <section className="ds-section" aria-labelledby="foundations-title">
          <SectionHeader id="foundations-title" section={copy.sections.foundations} />
          <div className="ds-foundations">
            <SurfacePanel>
              <h3>{copy.palette}</h3>
              <div className="ds-palette">
                {swatches.map(([token, value], index) => (
                  <div key={token} className="ds-swatch-row">
                    <span
                      className="ds-swatch"
                      style={{ background: `var(--color-${token})` }}
                      aria-hidden="true"
                    />
                    <span>{copy.paletteNames[index]}</span>
                    <code>--color-{token}</code>
                    <code>{value}</code>
                  </div>
                ))}
              </div>
            </SurfacePanel>
            <SurfacePanel>
              <h3>{copy.typography}</h3>
              <div className="ds-type-specimens">
                <div>
                  <span>{copy.fonts.headline}</span>
                  <p className="headline">{copy.displaySample}</p>
                  <p className="headline" lang="ka">
                    {copy.georgianSample}
                  </p>
                </div>
                <div>
                  <span>{copy.fonts.title}</span>
                  <p>
                    <span className="title-sunset">{copy.titleSample}</span>
                  </p>
                </div>
                <div>
                  <span>{copy.fonts.label}</span>
                  <p className="label ds-label-type">{copy.labelSample}</p>
                  <p className="label ds-label-type" lang="ka">
                    {copy.georgianLabelSample}
                  </p>
                </div>
                <div>
                  <span>{copy.fonts.body}</span>
                  <p>{copy.bodySample}</p>
                  <p lang="ka">{copy.georgianBodySample}</p>
                </div>
                <div>
                  <span>{copy.fonts.data}</span>
                  <p className="data ds-data-type">{copy.typeScale.mono}</p>
                </div>
                <div className="ds-token-row">
                  <code>04</code>
                  <code>08</code>
                  <code>12</code>
                  <code>16</code>
                  <code>24</code>
                  <code>32</code>
                </div>
              </div>
            </SurfacePanel>
          </div>
        </section>

        <section className="ds-section" aria-labelledby="type-scale-title">
          <SectionHeader id="type-scale-title" section={copy.sections.typeScale} />
          <SurfacePanel>
            <dl className="ds-type-scale">
              {typeScale.map((step) => (
                <div key={step}>
                  <dt>
                    <code>--font-size-{step}</code>
                  </dt>
                  <dd className={`ds-type-${step}`}>{copy.typeScale[step]}</dd>
                </div>
              ))}
            </dl>
          </SurfacePanel>
        </section>

        <section className="ds-section" aria-labelledby="poster-title">
          <SectionHeader id="poster-title" section={copy.sections.poster} />
          <div className="ds-kicker-sample">
            <p className="kicker">{copy.poster.kicker}</p>
            <p className="display">{copy.poster.headline}</p>
            <div className="stats-row">
              {copy.poster.stats.map(([value, label]) => (
                <div key={label}>
                  <p className="stat-value">{value}</p>
                  <p className="stat-label">{label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="ds-section" aria-labelledby="actions-title">
          <SectionHeader id="actions-title" section={copy.sections.actions} />
          <SurfacePanel>
            <div className="ds-component-row">
              <Button>{copy.buttons.primary}</Button>
              <Button variant="secondary">{copy.buttons.secondary}</Button>
              <Button variant="ghost">{copy.buttons.ghost}</Button>
              <Button variant="danger">{copy.buttons.danger}</Button>
              <Button loading>{copy.buttons.loading}</Button>
              <Button disabled>{copy.buttons.disabled}</Button>
            </div>
            {/* ADR-104: the filled button lit as on hover, and as keyboard focus rings it. */}
            <div className="ds-component-row">
              <Button className="ds-hover">{copy.buttons.primary}</Button>
              <Button className="ds-focus">{copy.buttons.primary}</Button>
              <Button variant="secondary" className="ds-hover">
                {copy.buttons.secondary}
              </Button>
              <Button variant="secondary" className="ds-focus">
                {copy.buttons.secondary}
              </Button>
            </div>
            <div className="ds-component-row">
              <Button size="small">{copy.buttons.small}</Button>
              <Button size="medium">{copy.buttons.medium}</Button>
              <Button size="large">{copy.buttons.large}</Button>
              <Button variant="secondary" disabled>
                {copy.buttons.disabled}
              </Button>
              <Button variant="secondary" loading>
                {copy.buttons.loading}
              </Button>
              <GoogleSignInButton href="#google" label={copy.buttons.google} />
            </div>
            <div className="ds-component-row">
              <IconButton label={copy.buttons.search}>
                <SearchIcon />
              </IconButton>
              <IconButton label={copy.buttons.locate} variant="active">
                <LocateIcon />
              </IconButton>
              <Chip>{copy.chips[0]}</Chip>
              <Chip>{copy.chips[1]}</Chip>
              <Chip selected>{copy.chips[2]}</Chip>
              <span className="capture-simulated">{copy.simulatedBadge}</span>
            </div>
          </SurfacePanel>
        </section>

        <section className="ds-section" aria-labelledby="statuses-title">
          <SectionHeader id="statuses-title" section={copy.sections.statuses} />
          <div className="ds-status-grid">
            <SurfacePanel>
              <h3>{copy.statusGroups.observatory}</h3>
              <div className="ds-status-list">
                {observatoryStatuses.map((status) => (
                  <ObservatoryStatus
                    key={status}
                    status={status}
                    label={copy.observatoryStatuses[status]}
                  />
                ))}
              </div>
            </SurfacePanel>
            <SurfacePanel>
              <h3>{copy.statusGroups.live}</h3>
              <div className="ds-status-list">
                <LiveIndicator active label={copy.liveLabel} />
                <LiveIndicator active={false} label={copy.idle} />
              </div>
              <h3 className="ds-subheading">{copy.statusGroups.availability}</h3>
              <div className="ds-status-list">
                <TargetAvailability observable label={targetCopy[locale].observable} />
                {Object.values(targetCopy[locale].reasons).map((reason) => (
                  <TargetAvailability key={reason} observable={false} label={reason} />
                ))}
              </div>
            </SurfacePanel>
            <SurfacePanel className="ds-status-panel-wide">
              <h3>{copy.statusGroups.mode}</h3>
              <div className="ds-status-list">
                {(["SIMULATED", "REAL"] as const).map((mode) => (
                  <ModeNotice
                    key={mode}
                    mode={mode}
                    label={statusCopy[locale].mode[mode].banner}
                    detail={statusCopy[locale].mode[mode].detail}
                  />
                ))}
              </div>
            </SurfacePanel>
            <SurfacePanel className="ds-status-panel-wide">
              <h3>{copy.statusGroups.mission}</h3>
              <div className="ds-status-list">
                {missionStatuses.map((status) => (
                  <MissionStatus
                    key={status}
                    status={status}
                    label={roomCopy[locale].states[status].title.replace(
                      "{target}",
                      "M42",
                    )}
                  />
                ))}
              </div>
            </SurfacePanel>
            <SurfacePanel className="ds-status-panel-wide">
              <h3>{copy.statusGroups.uptime}</h3>
              <UptimeHistory
                copy={statusCopy[locale].uptime}
                locale={locale}
                timezone="Asia/Tbilisi"
                uptime={uptimeSpecimen}
              />
              <UptimeHistory
                copy={statusCopy[locale].uptime}
                locale={locale}
                timezone="Asia/Tbilisi"
                uptime={{
                  ...uptimeSpecimen,
                  uptimePercent: null,
                  days: uptimeSpecimen.days.map((day) => ({
                    ...day,
                    measuredSeconds: 0,
                    onlineSeconds: 0,
                    uptimePercent: null,
                  })),
                  incidents: [],
                }}
              />
              <UptimeHistory
                copy={statusCopy[locale].uptime}
                locale={locale}
                timezone="Asia/Tbilisi"
                uptime={null}
              />
            </SurfacePanel>
          </div>
        </section>

        <section className="ds-section" aria-labelledby="surfaces-title">
          <SectionHeader id="surfaces-title" section={copy.sections.surfaces} />
          <div className="ds-card-grid">
            <Card
              eyebrow={copy.cards.eyebrow}
              title={copy.cards.title}
              footer={
                <div className="ds-card-footer">
                  <span className="ds-card-meta">{copy.cards.footer}</span>
                  <Button size="small" variant="ghost">
                    {copy.buttons.secondary}
                  </Button>
                </div>
              }
              interactive
            >
              <p>{copy.cards.description}</p>
            </Card>
            <SurfacePanel>
              <h3>{copy.cards.panelTitle}</h3>
              <p>{copy.cards.panelDescription}</p>
            </SurfacePanel>
            <SurfacePanel elevated>
              <h3>{copy.cards.elevatedTitle}</h3>
              <p>{copy.cards.elevatedDescription}</p>
            </SurfacePanel>
          </div>
          <h3 className="ds-subheading">{copy.cards.captureCard}</h3>
          <div className="capture-grid">
            {captureSpecimens.map((specimen) => (
              <CaptureCard
                key={specimen.captureId}
                captureId={specimen.captureId}
                href={`/${locale}/design-system#surfaces-title`}
                title={specimen.title[locale]}
                reference="M13 · 60000000"
                capturedAt={formatCapturedAt(specimen.capturedAt, "Asia/Tbilisi", locale)}
                thumbnail={specimen.thumbnail}
                simulated={specimen.simulated}
                visibility={specimen.visibility}
                copy={collectionGalleryCopy[locale]}
              />
            ))}
            <SurfacePanel>
              <CaptureDownloads
                captureId="specimen"
                fitsAvailable={false}
                signInPath={`/${locale}/sign-in`}
                copy={{
                  download: captureDetailCopy[locale].download,
                  downloadFits: captureDetailCopy[locale].downloadFits,
                  noFits: captureDetailCopy[locale].noFits,
                  downloadFailed: captureDetailCopy[locale].downloadFailed,
                  downloadNote: captureDetailCopy[locale].downloadNote,
                }}
              />
              <p className="capture-action-feedback" role="note">
                {captureDetailCopy[locale].downloadFailed}
              </p>
            </SurfacePanel>
          </div>
          <h3 className="ds-subheading">{copy.cards.slotRow}</h3>
          <ol className="slot-list">
            {slotSpecimens.map((slot) => (
              <SlotRow
                key={slot.startAt}
                {...slot}
                href="#"
                timezone="Asia/Tbilisi"
                locale={locale}
              />
            ))}
            {/* Replacing a lost slot: the same row, free. */}
            <SlotRow
              {...slotSpecimens[0]}
              href="#"
              priceLabel={rescheduleCopy[locale].free}
              timezone="Asia/Tbilisi"
              locale={locale}
            />
          </ol>
          <h3 className="ds-subheading">{copy.cards.skyCalendar}</h3>
          <CalendarSpecimens locale={locale} />
          <h3 className="ds-subheading">{copy.cards.bookingRow}</h3>
          <ol className="booking-list">
            {bookingStatusSpecimens.map((status, index) => (
              <BookingRow
                key={status}
                href="#"
                title={["Saturn", "Albireo", "M13", "Venus", "Moon"][index]}
                slot={formatSlot(
                  `2026-10-0${index + 1}T14:00:00Z`,
                  30,
                  "Asia/Tbilisi",
                  locale,
                )}
                price={formatPrice(4500, "GEL", locale)}
                status={status}
                statusLabel={bookingsCopy[locale].status[status]}
              />
            ))}
          </ol>
          <h3 className="ds-subheading">{copy.cards.bookingActions}</h3>
          <div className="ds-room-specimens">
            {(
              [
                [true, false, false, null, null],
                [true, false, true, null, null],
                [true, false, true, "cancel", null],
                [false, true, false, null, null],
                [false, true, false, "refund", null],
                [false, true, false, null, bookingActionsCopy(locale).refundUnavailable],
              ] as const
            ).map(([cancellable, refundable, confirming, pending, feedback], index) => (
              <SurfacePanel key={index}>
                <BookingActionsView
                  cancellable={cancellable}
                  refundable={refundable}
                  confirming={confirming}
                  pending={pending}
                  feedback={feedback}
                  copy={bookingActionsCopy(locale)}
                />
              </SurfacePanel>
            ))}
          </div>
          <h3 className="ds-subheading">{copy.cards.reserveForm}</h3>
          <div className="ds-room-specimens">
            {(
              [
                [null, "idle", null],
                ["saturn", "idle", null],
                ["saturn", "reserving", null],
                ["saturn", "redirecting", null],
                ["saturn", "idle", reserveCopy[locale].form.taken],
              ] as const
            ).map(([targetId, phase, feedback], index) => (
              <SurfacePanel key={index}>
                <ReserveFormView
                  choices={[
                    { id: "albireo", name: "Albireo", detail: "β Cyg" },
                    { id: "saturn", name: "Saturn", detail: "" },
                  ]}
                  copy={reserveCopy[locale].form}
                  targetId={targetId}
                  phase={phase}
                  feedback={feedback}
                />
              </SurfacePanel>
            ))}
          </div>
          <h3 className="ds-subheading">{copy.cards.console}</h3>
          <div className="room-console ds-console-specimens">
            {(
              [
                ["ONLINE", "success", "CLEAR", "12%"],
                ["DEGRADED", "warning", "CLOUDY", "64%"],
                ["OFFLINE", "danger", null, null],
              ] as const
            ).map(([link, tone, weather, cloud]) => (
              <section
                key={link}
                className="room-panel room-observatory"
                aria-labelledby={`ds-console-readings-${link}`}
              >
                <PanelHead
                  id={`ds-console-readings-${link}`}
                  icon="observatory"
                  level={3}
                  title={`${room.readings.title} — ${statusCopy[locale].link[link]}`}
                  meta={specimenPlates.instrument?.[0]}
                />
                <dl className="room-readings">
                  <div>
                    <dt>{statusCopy[locale].now.link}</dt>
                    <dd>
                      <StatusIndicator
                        label={statusCopy[locale].link[link]}
                        tone={tone}
                      />
                    </dd>
                  </div>
                  <div>
                    <dt>{statusCopy[locale].now.weather}</dt>
                    <dd>
                      {weather
                        ? statusCopy[locale].weather[weather]
                        : statusCopy[locale].now.unknown}
                    </dd>
                  </div>
                  <div>
                    <dt>{room.readings.cloud}</dt>
                    <dd className="data room-reading-live">
                      {cloud ?? room.readings.cloudUnknown}
                    </dd>
                  </div>
                </dl>
              </section>
            ))}
            <RoomPointing
              locale={locale}
              targetName={specimenPlates.subject?.name ?? "Saturn"}
              timezone="Asia/Tbilisi"
              visibility={{
                observable: true,
                evaluatedAt: "2026-10-01T18:00:00.000Z",
                horizontal: { altitudeDegrees: 42.7, azimuthDegrees: 168.3 },
                sunAltitudeDegrees: -24,
                moonSeparationDegrees: 61,
                risesAt: "2026-10-01T13:12:00.000Z",
                setsAt: "2026-10-01T23:48:00.000Z",
                blockReasons: [],
              }}
              telescope={undefined}
            />
            <div className="ds-console-buttons">
              <Button>{copy.buttons.primary}</Button>
              <Button size="large">{copy.buttons.large}</Button>
              <Button loading>{copy.buttons.loading}</Button>
              <Button disabled>{copy.buttons.disabled}</Button>
              <Button variant="danger">{copy.buttons.danger}</Button>
            </div>
          </div>
          <h3 className="ds-subheading">{copy.cards.roomSharing}</h3>
          <div className="room-console ds-room-specimens">
            {(
              [
                [false, 0, false, false, null],
                [false, 0, true, false, null],
                [true, 2, false, false, null],
                [true, 2, false, true, null],
                [true, 2, false, false, "copied"],
                [true, 2, false, false, "ended"],
              ] as const
            ).map(([observable, count, saving, confirming, notice], index) => (
              <RoomSharingView
                key={index}
                observable={observable}
                count={count}
                capacity={5}
                saving={saving}
                confirming={confirming}
                notice={notice}
                copy={roomSharingCopy[locale]}
                label={`${roomSharingCopy[locale].title} ${index + 1}`}
              />
            ))}
          </div>
          <h3 className="ds-subheading">{copy.cards.watch}</h3>
          <div className="ds-room-specimens">
            {(
              [
                ["sale", null, false, null],
                ["sale", "buy", false, null],
                ["loading", null, false, null],
                ["error", null, false, null],
                ["sale", null, true, null],
                ["full", null, true, null],
                ["paying", "join", true, null],
                ["watching", null, true, null],
                ["left", null, true, null],
                ["closed", null, false, null],
                ["closed", null, false, "refunded"],
                ["over", null, false, "owed"],
                ["over", null, false, null],
                ["owner", null, false, null],
                ["not-open", null, false, null],
              ] as const satisfies readonly (readonly [
                WatchPhase,
                "buy" | "join" | null,
                boolean,
                "refunded" | "owed" | null,
              ])[]
            ).map(([phase, pending, , refund], index) => {
              const watch = watchCopy[locale];
              const seen =
                phase !== "loading" && phase !== "error" && phase !== "not-open";
              return (
                <WatchView
                  key={index}
                  phase={phase}
                  copy={watch}
                  headingLevel={2}
                  label={`WatchView ${index + 1}`}
                  target={seen ? "Saturn" : null}
                  observatory={seen ? specimenPlates.instrument?.[0] : null}
                  headline={fill(watch.headline, { owner: "Nino", target: "Saturn" })}
                  seats={fill(watch.seats, {
                    count: phase === "full" ? "5" : "2",
                    capacity: "5",
                  })}
                  pending={pending}
                  refund={
                    refund
                      ? fill(refund === "refunded" ? watch.refunded : watch.refundOwed, {
                          amount: formatPrice(750, "GEL", locale),
                        })
                      : null
                  }
                  roomPath={`/${locale}/design-system`}
                  feed={
                    <LiveFeed
                      status="live"
                      stream={{
                        // An empty frame: nothing here stands for telescope output.
                        url: `data:image/svg+xml,${encodeURIComponent(
                          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="${palette.black}"/></svg>`,
                        )}`,
                        simulated: true,
                        alt: fill(room.live.streamAltSimulated, { target: "Saturn" }),
                      }}
                      preview={null}
                      title={room.live.status.live.title}
                      description={room.live.status.live.description}
                      labels={{
                        simulated: room.live.simulated,
                        live: room.live.live,
                        timeLeft: room.live.timeLeft,
                      }}
                      timeLeft={null}
                      plates={specimenPlates}
                      steps={
                        <MissionSteps
                          id={`ds-watch-steps-${index}`}
                          title={room.steps.title}
                          names={room.steps.names}
                          statuses={missionProgress("OBSERVING", null)}
                          position={fill(room.steps.stepOf, { step: "4" })}
                          now={room.steps.now}
                          stopped={room.steps.stopped}
                        />
                      }
                    />
                  }
                />
              );
            })}
          </div>
          <h3 className="ds-subheading">{copy.cards.targetGuide}</h3>
          <div className="room-console ds-room-specimens">
            <TargetGuide
              name={locale === "ka" ? "სატურნი" : "Saturn"}
              type="PLANET"
              description={
                locale === "ka"
                  ? "მზის სისტემის რგოლებიანი გიგანტი."
                  : "The ringed giant of the solar system."
              }
              locale={locale}
            />
            <TargetGuide
              name={locale === "ka" ? "რგოლისებრი ნისლეული" : "Ring Nebula"}
              type="PLANETARY_NEBULA"
              description={null}
              locale={locale}
            />
          </div>
          <h3 className="ds-subheading">{copy.cards.gift}</h3>
          <div className="ds-gift-specimens">
            {(
              [
                ["idle", null],
                ["buying", null],
                ["idle", "notConfigured"],
                ["idle", "invalid"],
                ["idle", "failed"],
              ] as const
            ).map(([phase, refusal], index) => (
              <GiftFormView key={index} locale={locale} phase={phase} refusal={refusal} />
            ))}
            <GiftCard gift={giftSpecimen} label="GiftCard 1" locale={locale} />
            <GiftCard
              gift={{ ...giftSpecimen, recipientName: null, message: null }}
              label="GiftCard 2"
              locale={locale}
            />
            {/* ADR-102: the gift page's ticket, with a price and without one. */}
            <div className="gift-showcase">
              <GiftTicket durationMinutes={30} locale={locale} price="GEL 45.00" />
            </div>
            <div className="gift-showcase">
              <GiftTicket locale={locale} />
            </div>
            {/* ADR-114: a named star's certificate, with a dedication and without. */}
            <StarCertificate locale={locale} star={starSpecimen} />
            <StarCertificate
              locale={locale}
              star={{ ...starSpecimen, dedicatedTo: null, message: null, occasionDate: null }}
            />
          </div>
          <h3 className="ds-subheading">{copy.cards.tonight}</h3>
          <div className="ds-tonight-specimens">
            {(["SIMULATED", "REAL"] as const).map((mode, index) => (
              <TonightBannerView
                key={mode}
                label={`${tonightCopy[locale].title} ${index + 1}`}
                locale={locale}
                live={{ ...tonightSpecimen, mode }}
              />
            ))}
            {(
              [
                ["SIMULATED", false],
                ["REAL", false],
                ["SIMULATED", true],
              ] as const
            ).map(([mode, failed], index) => (
              <TonightLive
                key={index}
                locale={locale}
                initiallyFailed={failed}
                label={`TonightLive ${index + 1}`}
                session={{ ...tonightSpecimen, mode }}
              />
            ))}
            <div className="room-console ds-room-specimens">
              {(
                [
                  [false, false, false],
                  [false, true, false],
                  [true, false, false],
                  [true, false, true],
                ] as const
              ).map(([open, saving, failed], index) => (
                <RoomTonightView
                  key={index}
                  copy={tonightCopy[locale].room}
                  open={open}
                  saving={saving}
                  failed={failed}
                  label={`${tonightCopy[locale].room.title} ${index + 1}`}
                />
              ))}
            </div>
          </div>
          <h3 className="ds-subheading">{copy.cards.roomControls}</h3>
          <div className="room-console ds-room-specimens">
            {(
              [
                [
                  { move: true, capture: true, stop: true, waiting: null },
                  null,
                  null,
                  false,
                ],
                [
                  { move: true, capture: true, stop: true, waiting: null },
                  { control: "up", relayed: true },
                  null,
                  false,
                ],
                [
                  { move: true, capture: true, stop: true, waiting: null },
                  null,
                  { control: "capture", outcome: { kind: "done" } },
                  false,
                ],
                [
                  { move: true, capture: true, stop: true, waiting: null },
                  null,
                  {
                    control: "right",
                    outcome: { kind: "refused", reason: "SAFETY_NUDGE_LIMIT_EXCEEDED" },
                  },
                  false,
                ],
                [
                  { move: true, capture: true, stop: true, waiting: null },
                  null,
                  { control: "recenter", outcome: { kind: "no-answer" } },
                  false,
                ],
                [
                  { move: true, capture: true, stop: true, waiting: null },
                  null,
                  null,
                  true,
                ],
                [
                  { move: false, capture: false, stop: true, waiting: "centring" },
                  null,
                  null,
                  false,
                ],
                [
                  { move: false, capture: false, stop: true, waiting: "capturing" },
                  null,
                  null,
                  false,
                ],
                [
                  { move: true, capture: false, stop: true, waiting: null },
                  null,
                  null,
                  false,
                ],
              ] as const
            ).map(([offered, pending, outcome, confirmingStop], index) => (
              <RoomControlsView
                key={index}
                offered={offered}
                pending={pending}
                outcome={outcome}
                confirmingStop={confirmingStop}
                copy={roomControlsCopy[locale]}
                label={`${roomControlsCopy[locale].title} ${index + 1}`}
              />
            ))}
          </div>
          <div className="room-console ds-room-specimens ds-session-specimens">
            <div className="ds-capture-specimens">
              <RoomCaptureAction
                offered={{ move: true, capture: true, stop: true, waiting: null }}
                pending={null}
                copy={roomControlsCopy[locale]}
              />
              <RoomCaptureAction
                offered={{ move: true, capture: true, stop: true, waiting: null }}
                pending={{ control: "capture", relayed: false }}
                copy={roomControlsCopy[locale]}
              />
              {/* ADR-079 §3: waiting out the 30-second cooldown. */}
              <RoomCaptureAction
                offered={{ move: true, capture: true, stop: true, waiting: null }}
                pending={null}
                copy={roomControlsCopy[locale]}
                allowedAt={specimenAt(24)}
                now={specimenNow}
              />
            </div>
            {(
              [
                [false, null],
                [true, null],
                [true, { control: "stop", relayed: true }],
              ] as const
            ).map(([confirmingStop, pending], index) => (
              <RoomSessionView
                key={index}
                offered={{ move: true, capture: true, stop: true, waiting: null }}
                pending={pending}
                outcome={null}
                confirmingStop={confirmingStop}
                copy={roomControlsCopy[locale]}
                label={`${roomControlsCopy[locale].sessionTitle} ${index + 1}`}
              />
            ))}
          </div>
          {/* ADR-079 §4: the objects up now; ADR-080: the picture's health. */}
          <div className="room-console ds-room-specimens">
            {(
              [
                [specimenTargets, null, true, false, null],
                [specimenTargets, specimenAt(462), true, false, null],
                [
                  specimenTargets,
                  specimenAt(462),
                  true,
                  false,
                  roomControlsCopy[locale].reasons.DWELL_LOCKED,
                ],
                [specimenTargets, null, false, false, null],
                [specimenTargets, null, true, true, null],
                ["loading", null, true, false, null],
                ["unreadable", null, true, false, null],
              ] as const
            ).map(([options, lockedUntil, observing, busy, message], index) => (
              <RoomTargetsView
                key={index}
                copy={roomSessionCopy[locale].targets}
                options={typeof options === "string" ? options : [...options]}
                lockedUntil={lockedUntil}
                now={specimenNow}
                observing={observing}
                pendingId={busy ? specimenTargets[1].id : null}
                busy={busy}
                message={message}
                label={`${roomSessionCopy[locale].targets.title} ${index + 1}`}
              />
            ))}
          </div>
          <div className="room-console ds-room-specimens">
            {(
              [
                { status: "RECOVERING", reason: "BLANK_FRAME", step: "RE_EXPOSE" },
                { status: "RECOVERING", reason: "OFF_CENTRE", step: "RE_CENTRE" },
                { status: "WAITING", reason: "CLOUDS", step: "WAIT_FOR_SKY" },
                { status: "UNRECOVERED", reason: "NO_STARS", step: null },
              ] as const
            ).map((health) => (
              <div key={`${health.status}-${health.step}`} className="live-feed-flow">
                <RoomHealth
                  copy={roomSessionCopy[locale].health}
                  now={specimenNow}
                  health={{
                    ...health,
                    attempt: 1,
                    since: specimenAt(-20),
                    nextRetryAt: health.status === "RECOVERING" ? null : specimenAt(95),
                  }}
                />
              </div>
            ))}
          </div>
          <h3 className="ds-subheading">{copy.cards.missionSteps}</h3>
          <div className="room-console ds-room-specimens">
            {(
              [
                ["VERIFYING", null],
                ["COMPLETE", null],
                ["HARDWARE_ERROR", stepSpecimenHistory],
              ] as const
            ).map(([state, events]) => {
              const statuses = missionProgress(state, events);
              const at = statuses.findIndex((step) => step !== "done");
              return (
                <MissionSteps
                  key={state}
                  id={`ds-mission-steps-${state}`}
                  // Three on one page: each landmark needs its own name.
                  title={`${room.steps.title} — ${room.states[state].title}`}
                  names={room.steps.names}
                  statuses={statuses}
                  position={fill(room.steps.stepOf, {
                    step: String(at === -1 ? 5 : at + 1),
                  })}
                  now={room.steps.now}
                  stopped={room.steps.stopped}
                />
              );
            })}
          </div>
          <h3 className="ds-subheading">{copy.cards.pointingDial}</h3>
          <div className="room-console ds-dial-specimens">
            {dialSpecimens.map((position) => (
              <PointingDial
                key={position.azimuthDegrees}
                position={position}
                label={room.pointing.dial}
                cardinals={room.pointing.cardinals}
              />
            ))}
            <PointingDial
              position={dialSpecimens[0]}
              telescope={{ altitudeDegrees: 30, azimuthDegrees: 120 }}
              label={room.pointing.dial}
              cardinals={room.pointing.cardinals}
            />
            <PointingDial
              position={dialSpecimens[0]}
              telescope={null}
              label={room.pointing.dial}
              cardinals={room.pointing.cardinals}
            />
          </div>
          <h3 className="ds-subheading">{copy.cards.skyChart}</h3>
          <div className="room-console ds-room-specimens ds-sky-specimens">
            {/* A fixed instant, so the stars stand still for the visual gate. */}
            <SkyChart
              at={Date.parse("2026-10-23T18:00:00.000Z")}
              horizon={skyHorizonSpecimen}
              target={dialSpecimens[0]}
              label={fill(room.pointing.sky, { target: "Saturn" })}
              caption={room.feed.illustration}
              cardinals={room.pointing.cardinals}
            />
            <SkyChart
              at={Date.parse("2026-10-23T18:00:00.000Z")}
              horizon={skyHorizonSpecimen}
              target={dialSpecimens[0]}
              telescope={{ altitudeDegrees: 30, azimuthDegrees: 120 }}
              label={fill(room.pointing.sky, { target: "Saturn" })}
              caption={room.feed.illustration}
              cardinals={room.pointing.cardinals}
            />
            <SkyChart
              at={Date.parse("2026-10-23T18:00:00.000Z")}
              horizon={{ ...skyHorizonSpecimen, minAltitudeDegrees: null, mask: [] }}
              target={null}
              telescope={null}
              label={fill(room.pointing.sky, { target: "Saturn" })}
              caption={room.feed.illustration}
              cardinals={room.pointing.cardinals}
            />
          </div>
          <h3 className="ds-subheading">{copy.cards.targetPreview}</h3>
          <div className="room-console ds-room-specimens ds-preview-specimens">
            <TargetPreview
              plate={plateFor("saturn")}
              name="Saturn"
              caption={room.feed.illustration}
              note={fill(room.feed.before, { target: "Saturn" })}
            />
            <TargetPreview
              plate={plateFor("m13-hercules-cluster")}
              name="M13"
              caption={room.feed.illustration}
              note={fill(room.feed.before, { target: "M13" })}
            />
          </div>
          <h3 className="ds-subheading">{copy.cards.liveFeed}</h3>
          <div className="room-console ds-room-specimens ds-preview-specimens">
            {liveSpecimens.map((status) => {
              const text =
                status === "not-started"
                  ? {
                      title: room.live.notStarted.title,
                      description: fill(room.live.notStarted.before, {
                        time: formatCapturedAt(
                          "2030-01-15T18:00:00.000Z",
                          "Asia/Tbilisi",
                          locale,
                        ),
                      }),
                    }
                  : status === "refused"
                    ? {
                        title: room.live.refused.title,
                        description: room.live.refused.reasons.SAFETY_REFUSED ?? "",
                      }
                    : {
                        title: room.live.status[status].title,
                        description: fill(room.live.status[status].description, {
                          target: "Saturn",
                        }),
                      };
              return (
                <LiveFeed
                  key={status}
                  status={status}
                  stream={
                    status === "live"
                      ? {
                          // An empty frame: nothing here stands for telescope output.
                          url: `data:image/svg+xml,${encodeURIComponent(
                            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="${palette.black}"/></svg>`,
                          )}`,
                          simulated: true,
                          alt: fill(room.live.streamAltSimulated, { target: "Saturn" }),
                        }
                      : null
                  }
                  preview={
                    <TargetPreview
                      plate={plateFor("saturn")}
                      name="Saturn"
                      caption={room.feed.illustration}
                    />
                  }
                  title={text.title}
                  description={text.description}
                  labels={{
                    simulated: room.live.simulated,
                    live: room.live.live,
                    timeLeft: room.live.timeLeft,
                  }}
                  plates={specimenPlates}
                  timeLeft={
                    ["connecting", "live", "reconnecting"].includes(status)
                      ? { text: "24:00", iso: "PT1440S" }
                      : null
                  }
                  action={
                    status === "refused" || status === "error" ? (
                      <Button variant="secondary">{room.live.actions.retry}</Button>
                    ) : status === "stopped" ? (
                      <>
                        <ButtonLink variant="secondary" href={`/${locale}/app/bookings`}>
                          {room.live.actions.booking}
                        </ButtonLink>
                        <ButtonLink href={`/${locale}/app/book`}>
                          {room.live.actions.book}
                        </ButtonLink>
                      </>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        </section>

        <section className="ds-section" aria-labelledby="overlays-title">
          <SectionHeader id="overlays-title" section={copy.sections.overlays} />
          <SurfacePanel>
            <div className="ds-overlay-grid">
              <Modal
                triggerLabel={copy.overlay.openModal}
                title={copy.overlay.modalTitle}
                description={copy.overlay.modalDescription}
                closeLabel={copy.overlay.close}
              >
                <p>{copy.overlay.modalBody}</p>
              </Modal>
              <Sheet
                triggerLabel={copy.overlay.openSheet}
                title={copy.overlay.sheetTitle}
                description={copy.overlay.sheetDescription}
                closeLabel={copy.overlay.close}
              >
                <p>{copy.overlay.sheetBody}</p>
              </Sheet>
              <Dropdown
                label={copy.overlay.dropdown}
                options={copy.overlay.options.map((label, index) => ({
                  label,
                  value: String(index),
                }))}
              />
              <Tooltip content={copy.overlay.tooltip}>
                <span className="ds-coordinate" aria-label={copy.overlay.tooltipLabel}>
                  J2000
                </span>
              </Tooltip>
            </div>
          </SurfacePanel>
        </section>

        <section className="ds-section" aria-labelledby="tabs-title">
          <SectionHeader id="tabs-title" section={copy.sections.navigation} />
          <Tabs
            ariaLabel={copy.tabs.label}
            items={[
              {
                id: "overview",
                label: copy.tabs.overview,
                content: copy.tabs.overviewBody,
              },
              {
                id: "visibility",
                label: copy.tabs.visibility,
                content: copy.tabs.visibilityBody,
              },
              {
                id: "equipment",
                label: copy.tabs.equipment,
                content: copy.tabs.equipmentBody,
              },
            ]}
          />
        </section>

        <section className="ds-section" aria-labelledby="feedback-title">
          <SectionHeader id="feedback-title" section={copy.sections.feedback} />
          <div className="ds-feedback-grid">
            <SurfacePanel role="status" aria-label={copy.feedback.loading}>
              <div className="ds-skeleton-preview">
                <Skeleton width="3rem" height="3rem" rounded />
                <div>
                  <Skeleton width="48%" />
                  <Skeleton width="82%" />
                  <Skeleton width="65%" />
                </div>
              </div>
            </SurfacePanel>
            <StatePanel
              title={copy.feedback.emptyTitle}
              description={copy.feedback.emptyDescription}
              action={<Button variant="secondary">{copy.feedback.emptyAction}</Button>}
            />
            <StatePanel
              variant="error"
              title={copy.feedback.errorTitle}
              description={copy.feedback.errorDescription}
              action={<Button variant="secondary">{copy.feedback.retry}</Button>}
            />
          </div>
        </section>

        <section className="ds-section" aria-labelledby="form-title">
          <SectionHeader id="form-title" section={copy.sections.forms} />
          <SurfacePanel className="ds-form-panel">
            <form className="ds-form" noValidate>
              <h3>{copy.form.title}</h3>
              <Field
                label={copy.form.target}
                htmlFor="target-name"
                hint={copy.form.targetHint}
              >
                <TextInput
                  id="target-name"
                  name="target"
                  placeholder={copy.form.targetPlaceholder}
                  aria-describedby="target-name-message"
                />
              </Field>
              <Field label={copy.form.notes} htmlFor="mission-notes">
                <TextArea
                  id="mission-notes"
                  name="notes"
                  placeholder={copy.form.notesPlaceholder}
                />
              </Field>
              <Field
                label={copy.form.email}
                htmlFor="notification-email"
                error={copy.form.emailError}
              >
                <TextInput
                  id="notification-email"
                  name="email"
                  type="email"
                  defaultValue="observer@"
                  aria-invalid="true"
                  aria-describedby="notification-email-message"
                />
              </Field>
              <Checkbox label={copy.form.consent} defaultChecked />
              <Button type="submit">{copy.form.submit}</Button>
            </form>
          </SurfacePanel>
          {/* Account slice 2: a profile form's answer, accepted and refused. */}
          <SurfacePanel className="profile-panel">
            <h3>{profileCopy[locale].password.title}</h3>
            <p className="profile-outcome" role="status">
              {profileCopy[locale].password.changed}
            </p>
            <p className="profile-outcome profile-outcome-error" role="alert">
              {profileCopy[locale].errors.unavailable}
            </p>
            <Button loading>{profileCopy[locale].password.submit}</Button>
          </SurfacePanel>
        </section>

        <section className="ds-section" aria-labelledby="showcase-title">
          <SectionHeader id="showcase-title" section={copy.sections.showcase} />
          <div className="ds-home-specimen ds-story-specimens">
            {/* The story's camera feed (ADR-107): a real 8SE photograph, as a raw sub and as the settled stack. */}
            {[0, 1].map((depth) => (
              <StoryFeedSpecimen
                key={depth}
                depth={depth}
                images={{ raw: "/sky/feed/saturn-raw.webp", settled: "/sky/feed/saturn.webp" }}
                label={fill(dictionary.home.story.photoLabel, { name: dictionary.home.story.showpieces.names.saturn })}
                badge={dictionary.home.story.photo}
              />
            ))}
            <StoryTicket
              brandName={locale === "ka" ? brand.ka.nominative : brand.en.name}
              copy={dictionary.home.story.session.ticket}
              night="28.10.2026"
              target={dictionary.home.story.showpieces.names.saturn}
              length={`30 ${dictionary.home.common.minutes}`}
              price="GEL 45.00"
            />
            {/* ADR-104: a showpiece in its eyepiece (ring drawn as vectors, halo from the
                key light), uncaptioned since ADR-105; the row's arrows at rest, lit as on
                hover, ringed as on keyboard focus, and disabled at the row's end. */}
            <div className="ds-eye-specimen">
              <StoryEyepiece image="/sky/targets/saturn.jpg" name={dictionary.home.story.showpieces.names.saturn} />
            </div>
            {/* ADR-107: real views through 8-inch Celestron telescopes, each author named. */}
            <div className="ds-preview-specimen">
              <TelescopeReel copy={dictionary.home.story.scope.reel} />
            </div>
            <div className="hs-row-nav ds-row-nav">
              <StoryStep label={dictionary.home.story.showpieces.next} />
              <StoryStep label={dictionary.home.story.showpieces.next} className="ds-hover" />
              <StoryStep label={dictionary.home.story.showpieces.next} className="ds-focus" />
              <StoryStep back label={dictionary.home.story.showpieces.previous} disabled />
            </div>
          </div>
        </section>

        <section className="ds-section" aria-labelledby="homepage-title">
          <SectionHeader id="homepage-title" section={copy.sections.homepage} />
          <div className="ds-home-specimen">
            <TonightList
              items={targetSpecimens}
              timezone="Asia/Tbilisi"
              locale={locale}
              common={dictionary.home.common}
            />
          </div>
          <div className="ds-home-specimen">
            <PageGuide id="pricing" locale={locale} />
          </div>
        </section>

        <section className="ds-section" aria-labelledby="console-title">
          <SectionHeader id="console-title" section={copy.sections.console} />
          <ConsoleSpecimens locale={locale} labels={copy.consoleSpecimens} />
        </section>

        <section className="ds-section" aria-labelledby="cards-title">
          <SectionHeader id="cards-title" section={copy.sections.cards} />
          <CardSpecimens locale={locale} labels={copy.cardSpecimens} />
          <div className="cards-columns">
            <PrizeList locale={locale} prizes={prizeSpecimens} />
            <CardOdds locale={locale} odds={oddsSpecimen} />
          </div>
        </section>

        <section className="ds-section" aria-labelledby="club-title">
          <SectionHeader id="club-title" section={copy.sections.club} />
          <div className="club-columns">
            <MemberCard id="ds-club-member" account={clubSpecimen} locale={locale} scheme={schemeSpecimen} />
            <MemberCard
              id="ds-club-top"
              account={{ ...clubSpecimen, tier: schemeSpecimen.tiers[1], nextTier: null, tierPoints: 24000 }}
              locale={locale}
              scheme={schemeSpecimen}
            />
            <TierLadder id="ds-club-ladder" current="MEMBER" locale={locale} scheme={schemeSpecimen} />
          </div>
        </section>
      </Container>
    </main>
  );
}
