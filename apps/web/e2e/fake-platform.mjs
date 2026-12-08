// A stand-in for darkview-platform's API, for end-to-end tests only. It behaves as
// ADR-016 specifies — exact Origin check on every mutation, two cookies, a session
// valid only when both arrive — and every body it sends is parsed by the generated
// contract validators, so it cannot drift into a shape the contract does not have.
import { createHash, randomUUID } from "node:crypto";
import http from "node:http";

import {
  zAdminCancelMissionRequest,
  zAdminListAuditEventsResponse,
  zAdminListMissionsResponse,
  zAdminListObservatoriesResponse,
  zAdminScheduleTestMissionResponse,
  zAdminUpdateTargetRequest,
  zAdminUpdateTargetResponse,
  zApiError,
  zChangeEmailRequest,
  zChangePasswordRequest,
  zDeleteAccountRequest,
  zAdminAdjustLoyaltyPointsBody,
  zAdminAdjustLoyaltyPointsResponse,
  zCreateBookingBody,
  zGetMyLoyaltyResponse,
  zCreateBookingResponse,
  zGetBookingResponse,
  zGetCaptureDownloadResponse,
  zGetCaptureResponse,
  zGetGalleryCaptureResponse,
  zSetCaptureVisibilityRequest,
  zGetMissionResponse,
  zGetMissionWatchViewResponse,
  zGetObservatoryConditionsResponse,
  zGetObservatoryUptimeResponse,
  zGetObservatoryHorizonResponse,
  zGetObservatoryStatusResponse,
  zGetTargetResponse,
  zGetTonightResponse,
  zSetMissionBroadcastBody,
  zSetMissionBroadcastResponse,
  zJoinMissionAsObserverResponse,
  zListBookableObservatoriesResponse,
  zListBookingsResponse,
  zListCapturesResponse,
  zListMissionEventsResponse,
  zListMissionTargetsResponse,
  zListMissionsResponse,
  zListSlotTargetsResponse,
  zListSlotsResponse,
  zListTargetsResponse,
  zListTonightTargetsResponse,
  zCastVoteBody,
  zWeekVote,
  zCardDraw,
  zCardDrawOdds,
  zCardPrizeList,
  zPickCardBody,
  zMissionChannelMessage,
  zMissionClientMessage,
  zMissionCommandAccepted,
  zOperatorObservatoryState,
  zOperatorOverrideRequest,
  zPasswordResetConfirmRequest,
  zPasswordResetRequest,
  zPurchaseObserverPackResponse,
  zPurchaseGiftVoucherBody,
  zPurchaseStarNameBody,
  zPurchaseStarNameResponse,
  zListMyStarNamesResponse,
  zListTakenStarsResponse,
  zJoinWaitlistBody,
  zJoinWaitlistResponse,
  zListMyWaitlistEntriesResponse,
  zPurchaseGiftVoucherResponse,
  zListMyGiftVouchersResponse,
  zRegisterRequest,
  zRescheduleBookingBody,
  zRescheduleBookingResponse,
  zSetMissionObservationBody,
  zSetMissionObservationResponse,
  zScheduleTestMissionRequest,
  zSetObservatoryModeRequest,
  zStartMissionSessionResponse,
  zSubmitMissionCommandBody,
  zSubmitMissionCommandResponse,
  zUpdateProfileRequest,
  zUser,
  zVerifyEmailRequest,
} from "@darkview/contracts/zod";

import {
  fakeBlocked,
  fakeNight,
  fakeNightOf,
  fakeSessionLength,
  fakeStarts,
} from "./fake-night.mjs";

const port = Number(process.env.FAKE_PLATFORM_PORT ?? 4100);
const appOrigin = process.env.FAKE_PLATFORM_APP_URL ?? "http://localhost:3000";
// Against `next start` (E2E_BUILD=1) the web app reads the production cookie names
// (src/lib/platform/config.ts). A browser keeps a __Host- cookie only when it is Secure,
// and Chrome keeps Secure cookies from http://localhost.
const production = process.env.FAKE_PLATFORM_PRODUCTION === "1";
const sessionCookie = production ? "__Host-darkview_session" : "darkview_session";
const csrfCookie = production ? "__Host-darkview_csrf" : "darkview_csrf";
const secure = production ? "; Secure" : "";

// The observer owns the simulated live mission (OBSERVING), which /app/live opens.
const fakeAccounts = {
  "observer@darkview.test": {
    id: "00000000-0000-4000-8000-000000000001",
    role: "USER",
    displayName: "Observer",
  },
  "operator@darkview.test": {
    id: "00000000-0000-4000-8000-000000000002",
    role: "OPERATOR",
    displayName: "Operator",
  },
  // Phase 4 slice 5: Nino owns the sessions open to watchers; the observer and the
  // Georgian-speaking watcher sit in them. Their locale is where the checkout returns.
  "nino@darkview.test": {
    id: "00000000-0000-4000-8000-000000000003",
    role: "USER",
    displayName: "Nino",
  },
  "watcher@darkview.test": {
    id: "00000000-0000-4000-8000-000000000004",
    role: "USER",
    displayName: "Watcher",
    locale: "ka",
  },
  // Design slice B6: an operator whose every read of the catalogue fails, so the visual
  // gate can capture the route error screen. Nothing else differs from the operator.
  "failing@darkview.test": {
    id: "00000000-0000-4000-8000-000000000005",
    role: "OPERATOR",
    displayName: "Failing operator",
  },
  // Account slice 2: edits its profile, address and password in e2e, for the same reason.
  "profiled@darkview.test": {
    id: "00000000-0000-4000-8000-000000000007",
    role: "USER",
    displayName: "Profiled",
  },
  // C4 (ADR-044): deletes itself in e2e. Nothing else signs in as it.
  "leaving@darkview.test": {
    id: "00000000-0000-4000-8000-000000000008",
    role: "USER",
    displayName: "Leaving",
  },
  // ADR-058: turns a weekly card in e2e, so every other account's cards stay face down.
  "player@darkview.test": {
    id: "00000000-0000-4000-8000-000000000009",
    role: "USER",
    displayName: "Player",
  },
  "lucky@darkview.test": {
    id: "00000000-0000-4000-8000-000000000010",
    role: "USER",
    displayName: "Lucky",
  },
  // ADR-065: owns two REAL captures, one shared and one not, so sharing is exercised
  // where the demo cannot (it has only simulated captures) and no other Collection moves.
  "sharer@darkview.test": {
    id: "00000000-0000-4000-8000-000000000011",
    role: "USER",
    displayName: "Sharer",
  },
  // ADR-079: owns the booked sessions the e2e creates through POST /__test/booked, so
  // their captures land in no other Collection.
  "booker@darkview.test": {
    id: "00000000-0000-4000-8000-000000000012",
    role: "USER",
    displayName: "Booker",
  },
  // Account slice 1: resets its password in e2e, so no other test's sign-in depends on it.
  "forgetful@darkview.test": {
    id: "00000000-0000-4000-8000-000000000006",
    role: "USER",
    displayName: "Forgetful",
  },
};
const fakePassword = "correct horse battery";

const users = new Map(
  Object.entries(fakeAccounts).map(([email, account]) => [
    email,
    zUser.parse({
      id: account.id,
      email,
      displayName: account.displayName,
      role: account.role,
      locale: account.locale ?? "en",
      createdAt: "2026-09-01T00:00:00.000Z",
    }),
  ]),
);
const sessions = new Map();
// Accounts registered through POST /auth/register: their own password, and the links
// awaiting verification. The link is printed rather than mailed, as dev/mail-sink.mjs
// prints it on the full stack.
const passwords = new Map();
const pendingVerifications = new Map();
// ADR-040's reset links, token -> email. The token is derived from the address,
// sha256("reset:<email>") in base64url, so a test can open the link it asked for
// without reading this process's output. Used once, it is gone until asked for again.
const pendingResets = new Map();
const resetToken = (email) =>
  createHash("sha256").update(`reset:${email}`).digest("base64url");
// ADR-042's change links, token -> { userId, email }, derived from the new address the
// same way, and consumed by POST /auth/verify-email like a registration link.
const pendingEmailChanges = new Map();
const emailChangeToken = (email) =>
  createHash("sha256").update(`email-change:${email}`).digest("base64url");

// One simulated first-party observatory with one live mission, as the simulator
// agent would report it. PARK takes a moment to land, like a real mount.
const observatoryId = "10000000-0000-4000-8000-000000000001";
const missionId = "20000000-0000-4000-8000-000000000001";
const observatories = zListBookableObservatoriesResponse.parse({
  items: [
    {
      id: observatoryId,
      slug: "stellar",
      kind: "FIRST_PARTY",
      nameEn: "Stelar Observatory",
      nameKa: "სტელარის ობსერვატორია",
      city: "",
      countryCode: "GE",
      timezone: "Asia/Tbilisi",
      telescope: {
        manufacturer: "Stelar",
        model: "Main telescope",
        apertureMm: 203,
        focalLengthMm: 2032,
      },
    },
  ],
});
const targets = zListTargetsResponse.parse({
  items: [
    {
      id: "30000000-0000-4000-8000-000000000013",
      slug: "m13-hercules-cluster",
      type: "GLOBULAR_CLUSTER",
      catalogId: "M13",
      nameEn: "Hercules Cluster",
      nameKa: "ჰერკულესის გროვა",
      positionSource: "FIXED",
      coordinates: { raHours: 16.695, decDegrees: 36.46, epoch: "J2000" },
      solarSystemBody: null,
      angularSizeArcmin: 20,
      magnitude: 5.8,
      opticalConfig: "F6_3_REDUCER",
      imagingProfile: "GLOBULAR_CLUSTER",
      minAltitudeDegrees: 25,
      expectedMissionMinutes: 10,
      enabled: true,
    },
    {
      id: "30000000-0000-4000-8000-000000000006",
      slug: "saturn",
      type: "PLANET",
      catalogId: null,
      nameEn: "Saturn",
      nameKa: "სატურნი",
      descriptionEn:
        "The ringed planet. Its rings and largest moon, Titan, show in a short live stack.",
      descriptionKa:
        "რგოლებიანი პლანეტა. მისი რგოლები და უდიდესი თანამგზავრი, ტიტანი, რეალურ დროში დაჯამებულ მოკლე კადრზე ჩანს.",
      positionSource: "EPHEMERIS",
      coordinates: null,
      solarSystemBody: "SATURN",
      angularSizeArcmin: 0.3,
      magnitude: 0.6,
      opticalConfig: "F20_BARLOW",
      imagingProfile: "PLANETARY",
      minAltitudeDegrees: 20,
      expectedMissionMinutes: 10,
      enabled: true,
    },
    {
      id: "30000000-0000-4000-8000-000000000021",
      slug: "albireo",
      type: "DOUBLE_STAR",
      catalogId: "Beta Cygni",
      nameEn: "Albireo",
      nameKa: "ალბირეო",
      descriptionEn: "A gold and blue pair of stars, split cleanly at this focal length.",
      descriptionKa:
        "ოქროსფერი და ცისფერი ვარსკვლავების წყვილი, რომელიც ამ ფოკუსურ მანძილზე მკაფიოდ იყოფა.",
      positionSource: "FIXED",
      coordinates: { raHours: 19.512, decDegrees: 27.96, epoch: "J2000" },
      solarSystemBody: null,
      angularSizeArcmin: 0.6,
      magnitude: 3.1,
      opticalConfig: "F10_NATIVE",
      imagingProfile: "DOUBLE_STAR",
      minAltitudeDegrees: 25,
      expectedMissionMinutes: 15,
      enabled: true,
    },
    {
      id: "30000000-0000-4000-8000-000000000031",
      slug: "moon-terminator",
      type: "MOON",
      catalogId: null,
      nameEn: "Moon",
      nameKa: "მთვარე",
      positionSource: "EPHEMERIS",
      coordinates: null,
      solarSystemBody: "MOON",
      angularSizeArcmin: 31,
      magnitude: -10,
      opticalConfig: "F10_NATIVE",
      imagingProfile: "LUNAR",
      minAltitudeDegrees: 25,
      expectedMissionMinutes: 15,
      enabled: true,
    },
    {
      id: "30000000-0000-4000-8000-000000000032",
      slug: "venus",
      type: "PLANET",
      catalogId: null,
      nameEn: "Venus",
      nameKa: "ვენერა",
      positionSource: "EPHEMERIS",
      coordinates: null,
      solarSystemBody: "VENUS",
      angularSizeArcmin: 0.4,
      magnitude: -4.1,
      opticalConfig: "F20_BARLOW",
      imagingProfile: "PLANETARY",
      minAltitudeDegrees: 25,
      expectedMissionMinutes: 15,
      enabled: true,
    },
  ],
  page: { hasMore: false, nextCursor: null },
});

// GET /targets/tonight. Fixed readings rather than an ephemeris, so every run and every
// visual baseline sees the same sky: two observable, three blocked for different reasons.
// A target the operator disables reads TARGET_DISABLED, ahead of the sky, as the
// platform orders its checks.
const tonightSky = {
  albireo: {
    altitude: 61,
    azimuth: 250,
    rises: null,
    sets: "2026-09-25T23:50:00Z",
    reasons: [],
  },
  saturn: {
    altitude: 38,
    azimuth: 160,
    rises: "2026-09-25T14:30:00Z",
    sets: "2026-09-26T01:40:00Z",
    reasons: [],
  },
  "moon-terminator": {
    altitude: 44,
    azimuth: 200,
    rises: "2026-09-25T13:10:00Z",
    sets: "2026-09-25T22:20:00Z",
    reasons: ["DOES_NOT_FIT_FIELD"],
  },
  "m13-hercules-cluster": {
    altitude: 18,
    azimuth: 290,
    rises: null,
    sets: "2026-09-25T21:05:00Z",
    reasons: ["BELOW_MIN_ALTITUDE"],
  },
  venus: {
    altitude: -12,
    azimuth: 275,
    rises: "2026-09-26T02:15:00Z",
    sets: null,
    reasons: ["BELOW_HORIZON"],
  },
};
const tonightEvaluatedAt = "2026-09-25T18:00:00Z";

function tonightTargets() {
  return zListTonightTargetsResponse.parse({
    observatoryId,
    evaluatedAt: tonightEvaluatedAt,
    items: targets.items.map((target) => {
      const sky = tonightSky[target.slug];
      const blockReasons = [
        ...(target.enabled ? [] : ["TARGET_DISABLED"]),
        ...sky.reasons,
      ];
      return {
        target,
        visibility: {
          observable: blockReasons.length === 0,
          evaluatedAt: tonightEvaluatedAt,
          horizontal: { altitudeDegrees: sky.altitude, azimuthDegrees: sky.azimuth },
          sunAltitudeDegrees: -24,
          moonSeparationDegrees: 70,
          risesAt: sky.rises,
          setsAt: sky.sets,
          blockReasons,
        },
      };
    }),
  });
}
const observatory = { mode: "SIMULATED", parked: false, activeMissionId: missionId };

// DV-078. Missions and audit events, mutable so cancel and enable/disable are visible.
// Paged two at a time so the cursor is actually exercised rather than assumed.
const PAGE_SIZE = 2;
const userId = fakeAccounts["observer@darkview.test"].id;
const missions = [
  {
    id: missionId,
    userId,
    bookingId: "50000000-0000-4000-8000-000000000001",
    targetId: "30000000-0000-4000-8000-000000000013",
    observatoryId,
    state: "OBSERVING",
    failureReason: null,
    mode: "SIMULATED",
    scheduledStartAt: "2026-09-23T20:00:00.000Z",
    requestedAt: "2026-09-23T19:40:00.000Z",
    startedAt: "2026-09-23T20:00:00.000Z",
    endedAt: null,
    captureIds: [],
    observable: false,
    observerCapacity: 5,
  },
  {
    id: "21000000-0000-4000-8000-000000000002",
    userId,
    bookingId: "51000000-0000-4000-8000-000000000002",
    targetId: "30000000-0000-4000-8000-000000000006",
    observatoryId,
    state: "SCHEDULED",
    failureReason: null,
    mode: "SIMULATED",
    // Upcoming is judged against the server's real clock, which the visual gate cannot
    // fix, so this stays far enough ahead to be upcoming on every run, and fixed so a
    // baseline never drifts.
    scheduledStartAt: "2030-01-15T18:00:00.000Z",
    requestedAt: "2026-09-23T18:00:00.000Z",
    startedAt: null,
    endedAt: null,
    captureIds: [],
    observable: false,
    observerCapacity: 5,
  },
  {
    id: "22000000-0000-4000-8000-000000000003",
    userId,
    bookingId: null,
    targetId: "30000000-0000-4000-8000-000000000013",
    observatoryId,
    state: "COMPLETE",
    failureReason: null,
    mode: "SIMULATED",
    scheduledStartAt: "2026-09-22T20:00:00.000Z",
    requestedAt: "2026-09-22T19:30:00.000Z",
    startedAt: "2026-09-22T20:00:00.000Z",
    endedAt: "2026-09-22T20:12:00.000Z",
    captureIds: [
      "60000000-0000-4000-8000-000000000001",
      "60000000-0000-4000-8000-000000000002",
      "60000000-0000-4000-8000-000000000003",
    ],
    observable: false,
    observerCapacity: 5,
  },
];

// GET /missions/{id}/events: each mission's history, oldest first as the platform
// orders it, one minute apart from the mission's start. Paged by PAGE_SIZE with the
// platform's cursor, the last event's id, so the room reads more than one page.
// Phase 3 slice 3: the observer's bookings, one in every state, as `GET /bookings` answers
// them: latest slot first, keyset on the id. Four to a page, so paging is exercised.
//
// Cancelling and refunding change a booking. The change is kept for the session that
// made it, so a test that cancels or refunds signs in on a session of its own, and every
// other test, and every baseline, sees the bookings as they are here.
const BOOKINGS_PAGE_SIZE = 4;
const booking = (row) => ({
  userId,
  observatoryId,
  durationMinutes: 30,
  priceMinor: 4500,
  currency: "GEL",
  paymentId: null,
  missionId: null,
  tierDiscountMinor: 0,
  loyaltyPointsRedeemed: 0,
  subscriptionMinutesSpent: 0,
  paymentIntent: null,
  entitlement: null,
  ...row,
});
const bookings = [
  // Held, with the intent `createBooking` answered (ADR-043): the page can pay from it.
  booking({
    id: "52000000-0000-4000-8000-000000000003",
    targetId: "30000000-0000-4000-8000-000000000021",
    slotStartAt: "2030-01-16T15:20:00.000Z",
    status: "PENDING_PAYMENT",
    paymentId: "62000000-0000-4000-8000-000000000003",
    paymentIntent: {
      paymentId: "62000000-0000-4000-8000-000000000003",
      provider: "SANDBOX",
      status: "PENDING",
      redirectUrl: `${appOrigin}/api/payments/62000000-0000-4000-8000-000000000003/sandbox-checkout`,
      expiresAt: "2030-01-16T14:35:00.000Z",
    },
    createdAt: "2026-09-29T09:00:00.000Z",
  }),
  booking({
    id: "51000000-0000-4000-8000-000000000002",
    targetId: "30000000-0000-4000-8000-000000000006",
    slotStartAt: "2030-01-15T18:00:00.000Z",
    status: "CONFIRMED",
    paymentId: "61000000-0000-4000-8000-000000000002",
    missionId: "21000000-0000-4000-8000-000000000002",
    tierDiscountMinor: 450,
    createdAt: "2026-09-25T09:00:00.000Z",
  }),
  booking({
    id: "50000000-0000-4000-8000-000000000001",
    targetId: "30000000-0000-4000-8000-000000000013",
    slotStartAt: "2026-09-23T20:00:00.000Z",
    status: "CONFIRMED",
    paymentId: "60000000-0000-4000-8000-000000000001",
    missionId,
    createdAt: "2026-09-21T09:00:00.000Z",
  }),
  booking({
    id: "53000000-0000-4000-8000-000000000004",
    targetId: "30000000-0000-4000-8000-000000000031",
    slotStartAt: "2026-09-20T16:00:00.000Z",
    status: "CONFIRMED",
    paymentId: "63000000-0000-4000-8000-000000000004",
    entitlement: {
      status: "OPEN",
      cause: "WEATHER",
      minutesLost: 18,
      expiresAt: "2030-10-20T16:30:00.000Z",
      rescheduledBookingId: null,
    },
    createdAt: "2026-09-18T09:00:00.000Z",
  }),
  booking({
    id: "54000000-0000-4000-8000-000000000005",
    targetId: "30000000-0000-4000-8000-000000000032",
    slotStartAt: "2026-09-18T15:00:00.000Z",
    status: "EXPIRED",
    paymentId: "64000000-0000-4000-8000-000000000005",
    createdAt: "2026-09-17T09:00:00.000Z",
  }),
  booking({
    id: "55000000-0000-4000-8000-000000000006",
    targetId: "30000000-0000-4000-8000-000000000013",
    slotStartAt: "2026-09-15T17:20:00.000Z",
    status: "REFUNDED",
    paymentId: "65000000-0000-4000-8000-000000000006",
    entitlement: {
      status: "REFUNDED",
      cause: "OBSERVATORY_FAULT",
      minutesLost: 30,
      expiresAt: "2026-10-15T17:50:00.000Z",
      rescheduledBookingId: null,
    },
    createdAt: "2026-09-14T09:00:00.000Z",
  }),
  booking({
    id: "56000000-0000-4000-8000-000000000007",
    targetId: "30000000-0000-4000-8000-000000000006",
    slotStartAt: "2026-09-12T16:40:00.000Z",
    status: "CANCELLED",
    paymentId: "66000000-0000-4000-8000-000000000007",
    createdAt: "2026-09-11T09:00:00.000Z",
  }),
].map((row) => zGetBookingResponse.parse(row));
const bookingChanges = new Map();
// Bookings made through `POST /bookings`, by the session that made them.
const createdBookings = new Map();

/** The caller's bookings, with the changes their session has made. */
function bookingsOf(request, user) {
  const session = cookiesOf(request)[sessionCookie];
  const changes = bookingChanges.get(session) ?? new Map();
  return [...bookings, ...(createdBookings.get(session) ?? [])]
    .filter((row) => row.userId === user.id)
    .map((row) => changes.get(row.id) ?? row);
}

async function changeBooking(request, response, id, action) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const row = bookingsOf(request, user).find((candidate) => candidate.id === id);
  if (!row) return error(response, 404, "NOT_FOUND", "No such booking.");
  // As `cancelMyBooking` and the refund: the same refusals, the same codes.
  if (action === "cancel" && row.status === "CONFIRMED") {
    return error(
      response,
      409,
      "CONFLICT",
      "A paid booking cannot be cancelled until refunds are available.",
    );
  }
  if (action === "cancel" && row.status !== "PENDING_PAYMENT") {
    return error(response, 409, "CONFLICT", `The booking is already ${row.status}.`);
  }
  if (action === "refund" && row.entitlement?.status !== "OPEN") {
    return error(response, 409, "CONFLICT", "No open entitlement.");
  }
  const changed = zGetBookingResponse.parse(
    action === "cancel"
      ? { ...row, status: "CANCELLED", paymentIntent: null }
      : {
          ...row,
          status: "REFUNDED",
          entitlement: { ...row.entitlement, status: "REFUNDED" },
        },
  );
  const key = cookiesOf(request)[sessionCookie];
  if (!bookingChanges.has(key)) bookingChanges.set(key, new Map());
  bookingChanges.get(key).set(id, changed);
  send(response, 200, changed);
}

// Phase 3 slices 2 and 4: reserving a slot and the sandbox checkout, as `POST /bookings`
// and `GET|POST /payments/{id}/sandbox-checkout` answer them. The slots are GET /slots';
// the night's last is refused as taken a moment ago, standing in for the race the exclusion
// constraint settles. A booking made here belongs to the session that made it, like the
// changes above, and is listed with the others.
const idempotentBookings = new Map();
const payments = new Map();

/** Which of GET /slots' slots of `minutes` an instant starts, or null for none. */
function slotAt(startAt, minutes = 30) {
  const at = Date.parse(startAt);
  if (Number.isNaN(at)) return null;
  const date = fakeNightOf(at);
  const { first } = fakeNight(date);
  const index = (at - first) / (15 * 60_000);
  return Number.isInteger(index) && index >= 0 && index < fakeStarts(date, minutes)
    ? index
    : null;
}

/** Whether a slot is refused as booked: the night's held one, or its last "a moment ago". */
function slotTaken(startAt, index, minutes = 30) {
  return (
    fakeBlocked(index, minutes) ||
    index === fakeStarts(fakeNightOf(Date.parse(startAt)), minutes) - 1
  );
}

/** A slot judged as the fake's sky judges tonight: the same targets up, the same reasons. */
function slotTargets(startAt, durationMinutes) {
  return zListSlotTargetsResponse.parse({
    observatoryId,
    startAt,
    durationMinutes,
    items: tonightTargets().items.map(({ target, visibility }) => ({
      target,
      visibility: {
        observable: visibility.observable,
        blockReasons: visibility.blockReasons,
        atStart: visibility,
      },
    })),
  });
}

// ADR-068: places in line, per account.
const waitlist = [];

// ADR-067: gift vouchers. Anyone holding an ACTIVE gift's code may spend it; only its
// buyer reads the code, and only while it can be spent. One gift is seeded for the
// observer, with fixed dates, so its page has a stable baseline.
const gifts = [
  {
    id: "70000000-0000-4000-8000-000000000001",
    buyerUserId: userId,
    status: "ACTIVE",
    durationMinutes: 30,
    priceMinor: 4500,
    currency: "GEL",
    code: "STLR-GIFT-7K2Q",
    recipientEmail: null,
    recipientName: "Nino",
    message: "For the clearest night of the year.",
    expiresAt: "2027-09-21T20:00:00.000Z",
    redeemedBookingId: null,
    createdAt: "2026-09-21T20:00:00.000Z",
  },
];

function giftView(gift) {
  return {
    id: gift.id,
    status: gift.status,
    durationMinutes: gift.durationMinutes,
    priceMinor: gift.priceMinor,
    currency: gift.currency,
    code: gift.status === "ACTIVE" ? gift.code : null,
    codeLast4:
      gift.status === "PENDING_PAYMENT" || gift.status === "CANCELLED"
        ? null
        : gift.code.replace(/-/g, "").slice(-4),
    recipientEmail: gift.recipientEmail,
    recipientName: gift.recipientName,
    message: gift.message,
    expiresAt: gift.expiresAt,
    redeemedBookingId: gift.redeemedBookingId,
    createdAt: gift.createdAt,
  };
}

async function purchaseGift(request, response) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  if (cookiesOf(request).fake_gift === "unconfigured")
    return error(
      response,
      503,
      "INTERNAL",
      "Gift vouchers are not available on this deployment.",
    );
  const body = zPurchaseGiftVoucherBody.safeParse(await json(request));
  if (!body.success) return error(response, 422, "VALIDATION_FAILED", "Malformed gift.");
  if (body.data.durationMinutes !== 30)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "Vouchers are sold for 30-minute observations.",
    );
  const paymentId = randomUUID();
  const gift = {
    id: randomUUID(),
    buyerUserId: user.id,
    status: "PENDING_PAYMENT",
    durationMinutes: 30,
    priceMinor: 4500,
    currency: "GEL",
    code: `STLR-${randomUUID().slice(0, 4).toUpperCase()}-${randomUUID().slice(0, 4).toUpperCase()}`,
    recipientEmail: body.data.recipientEmail ?? null,
    recipientName: body.data.recipientName ?? null,
    message: body.data.message ?? null,
    expiresAt: null,
    redeemedBookingId: null,
    createdAt: new Date().toISOString(),
  };
  gifts.push(gift);
  payments.set(paymentId, {
    session: cookiesOf(request)[sessionCookie],
    giftId: gift.id,
    locale: user.locale ?? "en",
  });
  send(
    response,
    201,
    zPurchaseGiftVoucherResponse.parse({
      voucher: giftView(gift),
      paymentIntent: {
        paymentId,
        provider: "SANDBOX",
        status: "PENDING",
        redirectUrl: `${appOrigin}/api/payments/${paymentId}/sandbox-checkout`,
        expiresAt: null,
      },
    }),
  );
}

// ADR-114: named stars on the shared registry. Two are taken (one the observer's, with
// fixed dates for a stable certificate); AST-ORI-0003 is always refused as just taken,
// and the cookie fake_stars=unconfigured makes the registry unreachable.
const stars = [
  {
    id: "71000000-0000-4000-8000-000000000001",
    buyerUserId: userId,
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
  },
];
const takenElsewhere = [{ starCode: "AST-ORI-0002", starName: "Tamari", registeredAt: "2026-11-18T10:00:00.000Z" }];

function starView(star) {
  const view = { ...star };
  delete view.buyerUserId;
  return view;
}

async function purchaseStar(request, response) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  if (cookiesOf(request).fake_stars === "unconfigured")
    return error(response, 503, "STAR_REGISTRY_UNAVAILABLE", "The star registry cannot be reached.");
  const body = zPurchaseStarNameBody.safeParse(await json(request));
  if (!body.success) return error(response, 422, "VALIDATION_FAILED", "Malformed star name.");
  const code = body.data.starCode;
  if (
    code === "AST-ORI-0003" ||
    takenElsewhere.some((row) => row.starCode === code) ||
    stars.some((row) => row.starCode === code && row.status !== "CANCELLED")
  )
    return error(response, 409, "STAR_TAKEN", "That star is taken.");
  const paymentId = randomUUID();
  const star = {
    id: randomUUID(),
    buyerUserId: user.id,
    status: "PENDING_PAYMENT",
    starCode: code,
    hip: 1,
    constellation: code.slice(4, 7).charAt(0) + code.slice(5, 7).toLowerCase(),
    ra: 83.8221,
    dec: -5.3911,
    mag: 7.2,
    coords: "05h 35m 17.3s / -05° 23.5'",
    starName: body.data.starName,
    dedicatedTo: body.data.dedicatedTo ?? null,
    message: body.data.message ?? null,
    occasionDate: body.data.occasionDate ?? null,
    priceMinor: 4900,
    currency: "GEL",
    registeredAt: null,
    createdAt: new Date().toISOString(),
  };
  stars.push(star);
  payments.set(paymentId, {
    session: cookiesOf(request)[sessionCookie],
    starId: star.id,
    locale: body.data.locale,
  });
  send(
    response,
    201,
    zPurchaseStarNameResponse.parse({
      starName: starView(star),
      paymentIntent: {
        paymentId,
        provider: "SANDBOX",
        status: "PENDING",
        redirectUrl: `${appOrigin}/api/payments/${paymentId}/sandbox-checkout`,
        expiresAt: null,
      },
    }),
  );
}

// ADR-084: the Loyalty Club, as the platform keeps it (DV-090..096). One account per
// user, made on first read with the welcome bonus; the observer's is seeded so the club
// page has a tier, progress and history to show.
const loyaltyScheme = {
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
const loyaltyAccounts = new Map();
const loyaltyAdjustments = new Map();
// Referred user id -> referrer user id; paid once, on the referred user's first payment.
const referrals = new Map();

function referralCodeFor(userId) {
  return createHash("sha256").update(`ref:${userId}`).digest("hex").slice(0, 8).toUpperCase();
}

function loyaltyEntry(account, kind, points, extra = {}) {
  account.balance += points;
  account.tierPoints += extra.tierPoints ?? 0;
  account.entries.unshift({
    id: randomUUID(),
    kind,
    points,
    tierPoints: extra.tierPoints ?? 0,
    bookingId: extra.bookingId ?? null,
    reason: extra.reason ?? null,
    createdAt: new Date().toISOString(),
  });
}

function loyaltyAccountOf(userId) {
  let account = loyaltyAccounts.get(userId);
  if (account) return account;
  account = { userId, balance: 0, tierPoints: 0, entries: [] };
  loyaltyAccounts.set(userId, account);
  if (userId === fakeAccounts["observer@darkview.test"].id) {
    account.entries.push(
      {
        id: "7a000000-0000-4000-8000-000000000003",
        kind: "PURCHASE_EARNED",
        points: 6900,
        tierPoints: 6900,
        bookingId: "51000000-0000-4000-8000-000000000002",
        reason: null,
        createdAt: "2026-09-21T09:01:00.000Z",
      },
      {
        id: "7a000000-0000-4000-8000-000000000002",
        kind: "ADMIN_ADJUSTMENT",
        points: -2800,
        tierPoints: 0,
        bookingId: null,
        reason: "Duplicate welcome bonus removed",
        createdAt: "2026-09-10T12:00:00.000Z",
      },
      {
        id: "7a000000-0000-4000-8000-000000000001",
        kind: "WELCOME_BONUS",
        points: 100,
        tierPoints: 0,
        bookingId: null,
        reason: null,
        createdAt: "2026-09-01T00:00:00.000Z",
      },
    );
    account.balance = 4200;
    account.tierPoints = 6900;
    return account;
  }
  loyaltyEntry(account, "WELCOME_BONUS", loyaltyScheme.welcomeBonusPoints);
  return account;
}

function loyaltyTierOf(account) {
  const tiers = [...loyaltyScheme.tiers].sort((a, b) => a.thresholdPoints - b.thresholdPoints);
  const tier = tiers.filter((row) => row.thresholdPoints <= account.tierPoints).at(-1) ?? tiers[0];
  const nextTier = tiers.find((row) => row.thresholdPoints > account.tierPoints) ?? null;
  return { tier, nextTier };
}

function loyaltyView(userId) {
  const account = loyaltyAccountOf(userId);
  return zGetMyLoyaltyResponse.parse({
    userId,
    balance: account.balance,
    tierPoints: account.tierPoints,
    ...loyaltyTierOf(account),
    referralCode: referralCodeFor(userId),
    recentEntries: account.entries.slice(0, 50),
  });
}

/** As the platform on a settled booking payment: points earned, then any referral paid. */
function settleLoyalty(userId, booking) {
  const account = loyaltyAccountOf(userId);
  const earned = Math.floor(booking.priceMinor / 100) * loyaltyScheme.pointsPerGel;
  if (earned > 0)
    loyaltyEntry(account, "PURCHASE_EARNED", earned, { tierPoints: earned, bookingId: booking.id });
  const referrer = referrals.get(userId);
  if (referrer) {
    referrals.delete(userId);
    loyaltyEntry(account, "REFERRAL_BONUS", loyaltyScheme.referralBonusPoints);
    loyaltyEntry(loyaltyAccountOf(referrer), "REFERRAL_BONUS", loyaltyScheme.referralBonusPoints);
  }
}

function userById(userId) {
  return [...users.values()].find((row) => row.id === userId) ?? null;
}

async function createBooking(request, response) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const session = cookiesOf(request)[sessionCookie];
  const key = request.headers["idempotency-key"];
  const replay = key && idempotentBookings.get(`${session}:${key}`);
  if (replay) return send(response, 201, replay);

  const body = zCreateBookingBody.safeParse(await json(request));
  if (!body.success)
    return error(response, 422, "VALIDATION_FAILED", "Malformed booking.");
  const {
    observatoryId: requested,
    targetId,
    slotStartAt,
    durationMinutes,
    locale,
    voucherCode,
    loyaltyPoints,
  } = body.data;
  // One price reduction per booking (DV-095).
  if (voucherCode && loyaltyPoints !== undefined)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "A booking uses one of a voucher, loyalty points or subscription minutes.",
    );
  if (requested !== observatoryId)
    return error(response, 404, "NOT_FOUND", "No such observatory.");
  // ADR-067: a gift, spendable by whoever holds its code.
  const gift = voucherCode
    ? gifts.find(
        (row) =>
          row.status === "ACTIVE" &&
          row.code.replace(/-/g, "") === voucherCode.replace(/[-\s]/g, "").toUpperCase(),
      )
    : null;
  // ADR-060: a card prize, spendable only by its winner; anything else is unusable.
  const prize =
    voucherCode && !gift
      ? (cardPrizes.get(user.id) ?? []).find(
          (row) => row.status === "ACTIVE" && row.voucherCode === voucherCode,
        )
      : null;
  if (voucherCode && !gift && (!prize || prize.kind === "OBSERVER_SEAT"))
    return error(response, 422, "VALIDATION_FAILED", "That voucher code cannot be used.");
  if (prize?.kind === "FREE_SLOT" && prize.durationMinutes !== durationMinutes)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "This voucher is for another length.",
    );
  const index = fakeSessionLength(durationMinutes)
    ? slotAt(slotStartAt, durationMinutes)
    : null;
  if (index === null)
    return error(response, 422, "VALIDATION_FAILED", "That is not an offered slot.");
  if (slotTaken(slotStartAt, index, durationMinutes))
    return error(response, 409, "SLOT_UNAVAILABLE", "That slot has just been booked.");
  const judgedAll = slotTargets(slotStartAt, durationMinutes).items;
  // As the platform: without a target, the observable one highest up, ties to the earlier slug.
  const judged = targetId
    ? judgedAll.find((item) => item.target.id === targetId)
    : judgedAll
        .filter((item) => item.visibility.observable)
        .sort(
          (a, b) =>
            b.visibility.atStart.horizontal.altitudeDegrees -
              a.visibility.atStart.horizontal.altitudeDegrees ||
            a.target.slug.localeCompare(b.target.slug),
        )[0];
  if (!targetId && !judged)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "Nothing is observable across that slot.",
    );
  if (!judged) return error(response, 404, "NOT_FOUND", "No such target.");
  if (!judged.visibility.observable)
    return error(
      response,
      422,
      "TARGET_NOT_OBSERVABLE",
      "The target is not observable across that slot.",
      { blockReasons: judged.visibility.blockReasons },
    );

  const free = prize?.kind === "FREE_SLOT" || Boolean(gift);
  // DV-095, the platform's order: the tier discount, any discount prize, then points,
  // never below the scheme's minimum payable.
  const slotMinor = 150 * durationMinutes;
  const club = loyaltyAccountOf(user.id);
  const tierDiscountMinor = free
    ? 0
    : Math.floor((slotMinor * loyaltyTierOf(club).tier.discountPercent) / 100);
  const prizeDiscountMinor =
    prize?.kind === "DISCOUNT"
      ? Math.floor(((slotMinor - tierDiscountMinor) * prize.percentOff) / 100)
      : 0;
  const discountedMinor = slotMinor - tierDiscountMinor - prizeDiscountMinor;
  const spent = loyaltyPoints ?? 0;
  const pointsMinor = Math.floor((spent * 100) / loyaltyScheme.pointsPerGelRedeemed);
  if (spent > 0) {
    const most = Math.max(discountedMinor - loyaltyScheme.minimumPayableMinor, 0);
    if (pointsMinor > most)
      return error(response, 422, "VALIDATION_FAILED", "Too many points for this booking.");
    if (club.balance < spent)
      return error(response, 422, "VALIDATION_FAILED", "Not enough loyalty points.");
  }
  const paymentId = free ? null : randomUUID();
  const paymentIntent = free
    ? null
    : {
        paymentId,
        provider: "SANDBOX",
        status: "PENDING",
        // As the platform: its checkout page, on the web client's origin under /api.
        redirectUrl: `${appOrigin}/api/payments/${paymentId}/sandbox-checkout`,
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      };
  const booking = zGetBookingResponse.parse({
    id: randomUUID(),
    userId: user.id,
    observatoryId,
    targetId: judged.target.id,
    slotStartAt: new Date(slotStartAt).toISOString(),
    durationMinutes,
    status: free ? "CONFIRMED" : "PENDING_PAYMENT",
    priceMinor: free ? 0 : discountedMinor - pointsMinor,
    currency: "GEL",
    paymentId,
    paymentIntent,
    missionId: null,
    tierDiscountMinor,
    loyaltyPointsRedeemed: spent,
    subscriptionMinutesSpent: 0,
    entitlement: null,
    createdAt: new Date().toISOString(),
  });
  const answer = zCreateBookingResponse.parse({ booking, paymentIntent });
  if (spent > 0) loyaltyEntry(club, "REDEEMED", -spent, { bookingId: booking.id });
  if (gift) Object.assign(gift, { status: "REDEEMED", redeemedBookingId: booking.id });
  if (prize)
    Object.assign(prize, {
      status: "REDEEMED",
      voucherCode: null,
      redeemedBookingId: booking.id,
    });
  if (!createdBookings.has(session)) createdBookings.set(session, []);
  createdBookings.get(session).push(booking);
  if (paymentId)
    payments.set(paymentId, { session, bookingId: booking.id, locale: locale ?? "en" });
  if (key) idempotentBookings.set(`${session}:${key}`, answer);
  send(response, 201, answer);
}

/**
 * A free replacement for a lost slot, as `rescheduleMyBooking` answers: an OPEN
 * entitlement, a slot GET /slots offers, a target up across it; confirmed at once, free,
 * and the entitlement claimed. The fake makes no mission for it.
 */
async function rescheduleBooking(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const session = cookiesOf(request)[sessionCookie];
  const original = bookingsOf(request, user).find((candidate) => candidate.id === id);
  if (!original) return error(response, 404, "NOT_FOUND", "No such booking.");
  if (original.entitlement?.status !== "OPEN")
    return error(
      response,
      409,
      "CONFLICT",
      "This booking has no open refund or reschedule.",
    );

  const body = zRescheduleBookingBody.safeParse(await json(request));
  if (!body.success)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "RescheduleBookingRequest is malformed.",
    );
  const { slotStartAt } = body.data;
  const targetId = body.data.targetId ?? original.targetId;
  const index = slotAt(slotStartAt);
  if (index === null)
    return error(response, 422, "VALIDATION_FAILED", "That is not an offered slot.");
  if (slotTaken(slotStartAt, index))
    return error(response, 409, "SLOT_UNAVAILABLE", "That slot has just been taken.");
  const judged = slotTargets(slotStartAt, original.durationMinutes).items.find(
    (item) => item.target.id === targetId,
  );
  if (!judged) return error(response, 404, "NOT_FOUND", "No such target.");
  if (!judged.visibility.observable)
    return error(
      response,
      422,
      "TARGET_NOT_OBSERVABLE",
      "The target is not observable across that slot.",
      { blockReasons: judged.visibility.blockReasons },
    );

  const replacement = zRescheduleBookingResponse.parse({
    ...original,
    id: randomUUID(),
    targetId,
    slotStartAt: new Date(slotStartAt).toISOString(),
    status: "CONFIRMED",
    priceMinor: 0,
    paymentId: null,
    paymentIntent: null,
    missionId: null,
    tierDiscountMinor: 0,
    loyaltyPointsRedeemed: 0,
    subscriptionMinutesSpent: 0,
    entitlement: null,
    createdAt: new Date().toISOString(),
  });
  if (!createdBookings.has(session)) createdBookings.set(session, []);
  createdBookings.get(session).push(replacement);
  if (!bookingChanges.has(session)) bookingChanges.set(session, new Map());
  bookingChanges.get(session).set(
    id,
    zGetBookingResponse.parse({
      ...original,
      entitlement: {
        ...original.entitlement,
        status: "RESCHEDULED",
        rescheduledBookingId: replacement.id,
      },
    }),
  );
  send(response, 201, replacement);
}

/** The sandbox provider's page, standing in for a hosted checkout: pay or decline. */
async function sandboxCheckout(request, response, paymentId) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const session = cookiesOf(request)[sessionCookie];
  const payment = payments.get(paymentId);
  if (!payment || payment.session !== session)
    return error(response, 404, "NOT_FOUND", "No such payment.");

  if (request.method === "GET") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return response.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sandbox checkout</title></head><body>
<h1>Sandbox checkout</h1><p>No money moves.</p>
<form method="post"><button name="result" value="PAID">Pay</button><button name="result" value="DECLINED">Decline</button></form>
</body></html>`);
  }

  let raw = "";
  for await (const chunk of request) raw += chunk;
  const result = new URLSearchParams(raw).get("result");
  if (result !== "PAID" && result !== "DECLINED")
    return error(response, 422, "VALIDATION_FAILED", "Pay or decline.");
  if (payment.starId) {
    const star = stars.find((row) => row.id === payment.starId);
    if (star.status === "PENDING_PAYMENT") {
      star.status = result === "PAID" ? "REGISTERED" : "CANCELLED";
      if (result === "PAID") star.registeredAt = new Date().toISOString();
    }
    response.writeHead(303, { location: `${appOrigin}/${payment.locale}/stars/${payment.starId}` });
    return response.end();
  }
  if (payment.giftId) {
    const gift = gifts.find((row) => row.id === payment.giftId);
    if (gift.status === "PENDING_PAYMENT") {
      gift.status = result === "PAID" ? "ACTIVE" : "CANCELLED";
      if (result === "PAID")
        gift.expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60_000).toISOString();
    }
    response.writeHead(303, {
      location: `${appOrigin}/${payment.locale}/gift/${payment.giftId}`,
    });
    return response.end();
  }
  if (payment.missionId) {
    settlePack(payment, result);
    response.writeHead(303, {
      location: `${appOrigin}/${payment.locale}/app/missions/${payment.missionId}/watch`,
    });
    return response.end();
  }
  const rows = createdBookings.get(session);
  const index = rows.findIndex((row) => row.id === payment.bookingId);
  rows[index] = zGetBookingResponse.parse({
    ...rows[index],
    status: result === "PAID" ? "CONFIRMED" : "CANCELLED",
    paymentIntent: null,
  });
  // ADR-084: a settled payment earns points; a declined one gives spent points back.
  if (result === "PAID") settleLoyalty(user.id, rows[index]);
  else if (rows[index].loyaltyPointsRedeemed > 0)
    loyaltyEntry(loyaltyAccountOf(user.id), "REDEMPTION_RELEASED", rows[index].loyaltyPointsRedeemed, {
      bookingId: rows[index].id,
    });
  response.writeHead(303, {
    location: `${appOrigin}/${payment.locale}/app/bookings/${payment.bookingId}`,
  });
  response.end();
}

const missionHistories = {
  [missions[0].id]: [
    "REQUESTED",
    "SCHEDULED",
    "PREPARING",
    "SLEWING",
    "VERIFYING",
    "CENTERING",
    "OBSERVING",
  ],
  [missions[1].id]: ["REQUESTED", "SCHEDULED"],
  [missions[2].id]: [
    "REQUESTED",
    "SCHEDULED",
    "PREPARING",
    "SLEWING",
    "VERIFYING",
    "CENTERING",
    "OBSERVING",
    "CAPTURING",
    "PROCESSING",
    "COMPLETE",
  ],
};
const missionEvents = Object.fromEntries(
  missions.map((mission, missionIndex) => [
    mission.id,
    missionHistories[mission.id].map((state, index) => ({
      id: `7${missionIndex}000000-0000-4000-8000-0000000000${String(index).padStart(2, "0")}`,
      missionId: mission.id,
      at: new Date(Date.parse(mission.requestedAt) + index * 60_000).toISOString(),
      state,
      failureReason: null,
      source: index < 2 ? "CLOUD" : "AGENT",
      commandId: null,
      detail: null,
    })),
  ]),
);

// The observer's Collection: three simulated captures from the completed M13 mission,
// newest first. The first has every asset, the second no FITS, the third nothing but
// its record -- the agent that took it predates thumbnails. Paged by PAGE_SIZE with the
// platform's cursor, the last capture's id.
const storageOrigin = `http://127.0.0.1:${port}`;
const captures = [
  { n: 1, at: "2026-09-22T20:10:00.000Z", assets: ["THUMBNAIL", "IMAGE", "FITS"] },
  { n: 2, at: "2026-09-22T20:06:00.000Z", assets: ["THUMBNAIL", "IMAGE"] },
  { n: 3, at: "2026-09-22T20:02:00.000Z", assets: [] },
].map(({ assets, at, n }) => ({
  assets,
  capture: zGetCaptureResponse.parse({
    id: `60000000-0000-4000-8000-00000000000${n}`,
    missionId: "22000000-0000-4000-8000-000000000003",
    userId,
    targetId: "30000000-0000-4000-8000-000000000013",
    capturedAt: at,
    imagingProfile: "GLOBULAR_CLUSTER",
    opticalConfig: "F6_3_REDUCER",
    exposureMilliseconds: 4000,
    gain: 200,
    framesStacked: 30 * n,
    integrationSeconds: 120 * n,
    widthPx: 3840,
    heightPx: 2160,
    solvedFocalLengthMm: n === 1 ? 948.2 : null,
    fitsAvailable: assets.includes("FITS"),
    visibility: "PRIVATE",
    mode: "SIMULATED",
    thumbnailUrl: null,
  }),
}));

// ADR-065: the sharer's two REAL captures of Saturn. One is in the gallery from the start,
// so a stranger can open it; the other is private until the e2e shares it.
for (const [n, visibility] of [
  [4, "GALLERY"],
  [5, "PRIVATE"],
]) {
  captures.push({
    assets: ["THUMBNAIL", "IMAGE"],
    capture: zGetCaptureResponse.parse({
      id: `60000000-0000-4000-8000-00000000000${n}`,
      missionId: "22000000-0000-4000-8000-000000000003",
      userId: fakeAccounts["sharer@darkview.test"].id,
      targetId: "30000000-0000-4000-8000-000000000006",
      capturedAt: "2026-09-21T19:30:00.000Z",
      imagingProfile: "PLANETARY",
      opticalConfig: "F10_NATIVE",
      exposureMilliseconds: 15,
      gain: 120,
      framesStacked: 60,
      integrationSeconds: 0.9,
      widthPx: 3840,
      heightPx: 2160,
      solvedFocalLengthMm: null,
      fitsAvailable: false,
      visibility,
      mode: "REAL",
      thumbnailUrl: null,
    }),
  });
}

// A stand-in for a presigned GET: the bucket's origin, a key, a signature that means nothing.
function signed(id, kind) {
  return `${storageOrigin}/storage/${id}/${kind.toLowerCase()}?X-Amz-Signature=fake`;
}

function withThumbnail({ assets, capture }) {
  return {
    ...capture,
    thumbnailUrl: assets.includes("THUMBNAIL") ? signed(capture.id, "THUMBNAIL") : null,
  };
}

// A drawn field of points, deterministic, so a baseline is stable. It stands in for a
// simulated frame and is only ever shown under the simulated badge.
function simulatedFrame() {
  const points = Array.from({ length: 90 }, (_, index) => {
    const angle = index * 2.39996;
    const radius = 6 + Math.sqrt(index) * 30;
    const x = (800 + Math.cos(angle) * radius).toFixed(1);
    const y = (450 + Math.sin(angle) * radius * 0.9).toFixed(1);
    return `<circle cx="${x}" cy="${y}" r="${(3.2 - index / 40).toFixed(2)}" fill="#dfe6ec"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="#05080d"/>${points}</svg>`;
}

const auditEvents = [
  {
    id: "70000000-0000-4000-8000-000000000001",
    at: "2026-09-23T20:00:02.000Z",
    category: "MISSION",
    action: "mission.started",
    actorUserId: userId,
    missionId,
    commandId: null,
    detail: { state: "OBSERVING" },
  },
  {
    id: "70000000-0000-4000-8000-000000000002",
    at: "2026-09-23T19:59:00.000Z",
    category: "OPERATOR_OVERRIDE",
    action: "override.goto",
    actorUserId: fakeAccounts["operator@darkview.test"].id,
    missionId,
    commandId: "80000000-0000-4000-8000-000000000001",
    detail: { reason: "Centring by hand" },
  },
  {
    id: "70000000-0000-4000-8000-000000000003",
    at: "2026-09-23T19:40:00.000Z",
    category: "AGENT_LINK",
    action: "agent.connected",
    actorUserId: null,
    missionId: null,
    commandId: null,
    detail: { agentVersion: "0.1.0-sim" },
  },
];

/** Cursor paging over an already-sorted array: the cursor is the next index. */
function paginate(rows, cursor) {
  const start = cursor ? Number(cursor) : 0;
  const slice = rows.slice(start, start + PAGE_SIZE);
  const next = start + PAGE_SIZE;
  return {
    items: slice,
    page: {
      hasMore: next < rows.length,
      nextCursor: next < rows.length ? String(next) : null,
    },
  };
}

// DV-073. The public status view: no device address, no driver state, no credential.
function publicStatus() {
  return zGetObservatoryStatusResponse.parse({
    observatoryId,
    mode: observatory.mode,
    link: "ONLINE",
    weather: {
      status: "CLEAR",
      source: "OPERATOR",
      holdActive: false,
      note: null,
      updatedAt: new Date().toISOString(),
    },
    missionInProgress: observatory.activeMissionId !== null,
    // Null unless the session owner opted in (ADR-007); the fake keeps it null.
    currentTargetName: null,
    lastSuccessfulMissionAt: "2026-09-22T20:12:00.000Z",
    updatedAt: new Date().toISOString(),
  });
}

// Three bookable hours, the last of which has no stored forecast, so the page has to
// show an UNKNOWN hour rather than quietly implying it is clear.
/**
 * Phase 6.0: thirty days of the link, ending on the fake's fixed night. Dates are
 * fixed so the visual baseline does not move with the calendar. History begins on
 * the fifth day; one interruption of twelve minutes on 2026-09-19.
 */
function observatoryUptime() {
  const day = 86_400;
  const start = Date.parse("2026-08-24T20:00:00.000Z");
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(start + (index + 1) * day * 1000 - 20 * 3600_000)
      .toISOString()
      .slice(0, 10);
    if (index < 4)
      return { date, measuredSeconds: 0, onlineSeconds: 0, uptimePercent: null };
    const measured = index === 29 ? 23 * 3600 : day;
    const online = date === "2026-09-19" ? measured - 12 * 60 : measured;
    return {
      date,
      measuredSeconds: measured,
      onlineSeconds: online,
      uptimePercent: Math.round((online / measured) * 10_000) / 100,
    };
  });
  const measured = days.reduce((sum, item) => sum + item.measuredSeconds, 0);
  const online = days.reduce((sum, item) => sum + item.onlineSeconds, 0);
  return zGetObservatoryUptimeResponse.parse({
    observatoryId,
    timezone: "Asia/Tbilisi",
    from: new Date(start).toISOString(),
    to: "2026-09-23T19:00:00.000Z",
    uptimePercent: Math.round((online / measured) * 10_000) / 100,
    days,
    incidents: [
      { lostAt: "2026-09-19T18:40:00.000Z", restoredAt: "2026-09-19T18:52:00.000Z" },
    ],
  });
}

function viewingConditions() {
  const fetchedAt = new Date(Date.now() - 20 * 60_000).toISOString();
  const known = (at, cloud, seeing) => ({
    at,
    status: "KNOWN",
    source: "OPEN_METEO",
    fetchedAt,
    cloudCoverPercent: cloud,
    cloudCoverLowPercent: Math.round(cloud / 3),
    cloudCoverMidPercent: Math.round(cloud / 3),
    cloudCoverHighPercent: Math.round(cloud / 3),
    precipitationProbabilityPercent: 5,
    relativeHumidityPercent: 62,
    windSpeedMetresPerSecond: 2.4,
    seeingArcseconds: seeing,
  });
  return zGetObservatoryConditionsResponse.parse({
    observatoryId,
    date: "2026-09-23",
    items: [
      known("2026-09-23T20:00:00.000Z", 12, 1.8),
      known("2026-09-23T21:00:00.000Z", 48, 2.6),
      {
        at: "2026-09-23T22:00:00.000Z",
        status: "UNKNOWN",
        source: null,
        fetchedAt: null,
        cloudCoverPercent: null,
        cloudCoverLowPercent: null,
        cloudCoverMidPercent: null,
        cloudCoverHighPercent: null,
        precipitationProbabilityPercent: null,
        relativeHumidityPercent: null,
        windSpeedMetresPerSecond: null,
        seeingArcseconds: null,
      },
    ],
  });
}

function observatoryState() {
  const now = new Date().toISOString();
  const device = { health: "OK", detail: null };
  return zOperatorObservatoryState.parse({
    observatoryId,
    activeMissionId: observatory.activeMissionId,
    activeSessionId: observatory.activeMissionId
      ? "40000000-0000-4000-8000-000000000001"
      : null,
    linkLatencyMs: null,
    lastHeartbeatAt: now,
    updatedAt: now,
    telemetry: {
      mode: observatory.mode,
      link: "ONLINE",
      mount: device,
      camera: device,
      focuser: device,
      weather: {
        status: "CLEAR",
        source: "OPERATOR",
        holdActive: false,
        note: null,
        updatedAt: now,
      },
      pointingEquatorial: observatory.parked
        ? null
        : { raHours: 16.695, decDegrees: 36.46, epoch: "J2000" },
      pointingHorizontal: observatory.parked
        ? { altitudeDegrees: 0, azimuthDegrees: 180 }
        : { altitudeDegrees: 61.2, azimuthDegrees: 241.7 },
      tracking: !observatory.parked,
      parked: observatory.parked,
      slewing: false,
      focuserPosition: 12_480,
      ambientTemperatureC: 14.5,
      agentVersion: "0.1.0-sim",
      reportedAt: now,
    },
    safetyEnvelope: {
      observatoryId,
      minAltitudeDegrees: 20,
      maxAltitudeDegrees: null,
      maxAltitudeMeasuredAt: null,
      maxAltitudeMeasuredBy: null,
      horizonMask: [],
      forbiddenAzimuthSectors: [],
      sunExclusionDegrees: 30,
      daylightLockSunAltitudeDegrees: -6,
      nudgeMaxDegrees: 1,
      nudgeRateDegreesPerSecond: 0.5,
      slewTimeoutSeconds: 120,
      heartbeatLossSeconds: 15,
      linkDeadSeconds: 60,
      refocusTemperatureDeltaC: 2,
      updatedAt: now,
    },
  });
}

function operator(request, response) {
  const user = sessionUser(request);
  if (!user) {
    error(response, 401, "UNAUTHENTICATED", "No session.");
    return false;
  }
  if (user.role !== "OPERATOR") {
    error(response, 403, "FORBIDDEN", "Operator only.");
    return false;
  }
  return true;
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

function error(response, status, code, message, details) {
  send(response, status, zApiError.parse({ code, message, ...(details && { details }) }));
}

// ADR-054: a session that has once called with `fake_mode=real` sees the real instrument,
// so the page's server-side reads, which forward only the session cookies, see it too.
function modeOf(request) {
  const cookies = cookiesOf(request);
  const session = sessions.get(cookies[sessionCookie]);
  if (cookies.fake_mode === "real" && session) session.mode = "REAL";
  return cookies.fake_mode === "real" || session?.mode === "REAL" ? "REAL" : "SIMULATED";
}

// Platform ADR-074/075: a session that has once called with `fake_hardware_test=1` also
// lists the hardware test observatory, so no other test's console shows the picker.
const hardwareTestObservatoryId = "10000000-0000-4000-8000-000000000074";
function seesHardwareTest(request) {
  const cookies = cookiesOf(request);
  const session = sessions.get(cookies[sessionCookie]);
  if (cookies.fake_hardware_test === "1" && session) session.hardwareTest = true;
  return cookies.fake_hardware_test === "1" || session?.hardwareTest === true;
}

async function scheduleOwnSession(request, response, where, mission) {
  if (!operator(request, response)) return;
  const body = zScheduleTestMissionRequest.safeParse(await json(request));
  if (!body.success)
    return error(response, 422, "VALIDATION_FAILED", "A length in quarter hours.");
  send(
    response,
    201,
    zAdminScheduleTestMissionResponse.parse({
      bookingId: randomUUID(),
      missionId: mission,
      observatoryId: where,
      targetId: body.data.targetId ?? targets.items[0].id,
      slotStartAt: new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString(),
      durationMinutes: body.data.durationMinutes,
      mode: "SIMULATED",
    }),
  );
}

function cookiesOf(request) {
  return Object.fromEntries(
    (request.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter(([name, value]) => name && value),
  );
}

function sessionUser(request) {
  const cookies = cookiesOf(request);
  const session = sessions.get(cookies[sessionCookie]);
  return session && session.csrf === cookies[csrfCookie] ? session.user : null;
}

async function json(request) {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// The week's vote (platform ADR-050): the candidates are tonight's observable targets,
// one vote per customer, moved when cast again. In memory, so every run starts at zero.
const votes = new Map();
const VOTE_WEEK = "2026-09-21";
function weekVote(user) {
  const tally = new Map();
  for (const targetId of votes.values())
    tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
  const candidates = tonightTargets()
    .items.filter((item) => item.visibility.observable)
    .map((item) => ({ targetId: item.target.id, votes: tally.get(item.target.id) ?? 0 }))
    .sort((a, b) => b.votes - a.votes);
  return zWeekVote.parse({
    observatoryId,
    week: VOTE_WEEK,
    // Far ahead, so the suite's clock never finds the ballot locked.
    locksAt: "2099-09-27T13:00:00.000Z",
    candidates,
    mine: (user && votes.get(user.id)) ?? null,
  });
}

// The weekly card draw (platform ADR-060, clients ADR-058). The odds are the platform's
// approved starting values. Every account is dealt the same three cards, decided at the
// deal: a discount, an observer seat and nothing, so a test knows what each turn wins.
// The week is fixed far ahead, as the vote's lock is, so the suite's clock never closes it.
const CARD_WEEK = "2099-09-21";
const cardOdds = zCardDrawOdds.parse({
  cards: [
    { rarity: "LEGENDARY", prizeKind: "FREE_SLOT", chance: 0.01 },
    { rarity: "EPIC", prizeKind: "OBSERVER_SEAT", chance: 0.1 },
    { rarity: "RARE", prizeKind: "DISCOUNT", chance: 0.25 },
    { rarity: "COMMON", prizeKind: null, chance: 0.64 },
  ],
  freeSlotsPerWeek: 2,
  // The fake's slots are 30 minutes long, so a free slot pays for 30.
  freeSlotDurationMinutes: 30,
  discountPercentOff: 20,
  prizeValidDays: 30,
});
const cardDeal = [
  { rarity: "RARE", targetSlug: "saturn", prizeKind: "DISCOUNT" },
  { rarity: "EPIC", targetSlug: "m13-hercules-cluster", prizeKind: "OBSERVER_SEAT" },
  { rarity: "COMMON", targetSlug: "albireo", prizeKind: null },
];
const cardDraws = new Map(); // userId -> { id, picked, pickedAt, key, prize }
const cardPrizes = new Map(); // userId -> CardPrize[]

function cardDrawOf(user) {
  let deal = cardDraws.get(user.id);
  if (!deal) {
    deal = { id: randomUUID(), picked: null, pickedAt: null, key: null, prize: null };
    cardDraws.set(user.id, deal);
  }
  return zCardDraw.parse({
    id: deal.id,
    observatoryId,
    week: CARD_WEEK,
    dealtAt: "2099-09-21T06:00:00.000Z",
    opensNextAt: "2099-09-27T20:00:00.000Z",
    picked: deal.picked,
    pickedAt: deal.pickedAt,
    cards: cardDeal.map((card, position) => {
      const turned = deal.picked !== null;
      return {
        position,
        turned,
        rarity: turned ? card.rarity : null,
        targetSlug: turned ? card.targetSlug : null,
        prize: turned && deal.picked === position ? deal.prize : null,
      };
    }),
    odds: cardOdds,
  });
}

function issueCardPrize(user, kind) {
  if (!kind) return null;
  const code = `STLR${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  const prize = {
    id: randomUUID(),
    kind,
    status: "ACTIVE",
    observatoryId,
    voucherCode: code,
    codeLast4: code.slice(-4),
    durationMinutes: kind === "FREE_SLOT" ? cardOdds.freeSlotDurationMinutes : null,
    percentOff: kind === "DISCOUNT" ? cardOdds.discountPercentOff : null,
    expiresAt: "2099-10-21T06:00:00.000Z",
    redeemedBookingId: null,
    redeemedObserverPackId: null,
    createdAt: "2099-09-21T06:00:00.000Z",
  };
  cardPrizes.set(user.id, [prize, ...(cardPrizes.get(user.id) ?? [])]);
  return prize;
}

async function pickCard(request, response, drawId) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const deal = cardDraws.get(user.id);
  if (!deal || deal.id !== drawId)
    return error(response, 404, "NOT_FOUND", "No such card draw.");
  const body = zPickCardBody.safeParse(await json(request));
  if (!body.success)
    return error(response, 422, "VALIDATION_FAILED", "PickCardRequest is malformed.");
  const key = request.headers["idempotency-key"] ?? null;
  if (deal.picked !== null) {
    if (key && key === deal.key) return send(response, 200, cardDrawOf(user));
    return error(
      response,
      409,
      "CARD_ALREADY_PICKED",
      "A card has already been turned this week.",
    );
  }
  deal.picked = body.data.position;
  deal.pickedAt = new Date().toISOString();
  deal.key = key;
  deal.prize = issueCardPrize(user, cardDeal[body.data.position].prizeKind);
  send(response, 200, cardDrawOf(user));
}

// ADR-066: Tonight, live. A browser picks a scenario with the `fake_tonight` cookie --
// live, live-real, full (the spectator view answers 503), none, offline, hold. A read
// with no such cookie and no session takes the one set through PUT /__test/tonight; a
// signed-in read without the cookie is always none, so no other spec ever sees it.
let tonightScenario = "none";
function tonightOf(request) {
  const cookies = cookiesOf(request);
  if (cookies.fake_tonight) return cookies.fake_tonight;
  return cookies[sessionCookie] ? "none" : tonightScenario;
}

const routes = {
  "GET /card-draws/odds": (_request, response) => send(response, 200, cardOdds),
  "GET /card-draws/current": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const query = new URL(request.url, "http://fake").searchParams;
    if (query.get("observatoryId") !== observatoryId)
      return error(response, 404, "NOT_FOUND", "No such observatory.");
    send(response, 200, cardDrawOf(user));
  },
  "GET /prizes": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    send(response, 200, zCardPrizeList.parse({ items: cardPrizes.get(user.id) ?? [] }));
  },
  "GET /votes": (request, response) => {
    const query = new URL(request.url, "http://fake").searchParams;
    if (query.get("observatoryId") !== observatoryId)
      return error(response, 404, "NOT_FOUND", "No such observatory.");
    send(response, 200, weekVote(sessionUser(request)));
  },
  "POST /votes": async (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const body = zCastVoteBody.safeParse(await json(request));
    if (!body.success)
      return error(response, 422, "VALIDATION_FAILED", "Malformed vote.");
    if (body.data.observatoryId !== observatoryId)
      return error(response, 404, "NOT_FOUND", "No such observatory.");
    const ballot = weekVote(user);
    if (!ballot.candidates.some((c) => c.targetId === body.data.targetId))
      return error(response, 422, "TARGET_NOT_A_CANDIDATE", "Not on the ballot.");
    votes.set(user.id, body.data.targetId);
    send(response, 201, weekVote(user));
  },
  "GET /observatories": (_request, response) => send(response, 200, observatories),
  // GET /loyalty/scheme: the club's rules as the live platform's seed sets them.
  "GET /loyalty/scheme": (_request, response) => send(response, 200, loyaltyScheme),
  // DV-091: the signed-in user's club account.
  "GET /loyalty": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    send(response, 200, loyaltyView(user.id));
  },
  // DV-092: idempotent by adjustmentId, 404 for nobody, 409 below zero.
  "POST /admin/loyalty/adjustments": async (request, response) => {
    if (!operator(request, response)) return;
    const body = zAdminAdjustLoyaltyPointsBody.safeParse(await json(request));
    if (!body.success)
      return error(response, 422, "VALIDATION_FAILED", "Malformed adjustment.");
    const { adjustmentId, userId, points, reason } = body.data;
    if (loyaltyAdjustments.has(adjustmentId))
      return send(response, 200, loyaltyView(loyaltyAdjustments.get(adjustmentId)));
    if (!userById(userId)) return error(response, 404, "NOT_FOUND", "No such user.");
    const account = loyaltyAccountOf(userId);
    if (account.balance + points < 0)
      return error(response, 409, "CONFLICT", "The balance would go below zero.");
    loyaltyEntry(account, "ADMIN_ADJUSTMENT", points, { reason });
    loyaltyAdjustments.set(adjustmentId, userId);
    send(response, 200, zAdminAdjustLoyaltyPointsResponse.parse(loyaltyView(userId)));
  },
  // Enabled only, as the platform answers (features/targets/catalogue.ts).
  "GET /targets": (request, response) =>
    sessionUser(request)?.id === fakeAccounts["failing@darkview.test"].id
      ? error(response, 500, "INTERNAL", "Simulated failure.")
      : send(
          response,
          200,
          zListTargetsResponse.parse({
            ...targets,
            items: targets.items.filter((row) => row.enabled),
          }),
        ),
  // GET /slots. The platform's night (e2e/fake-night.mjs): every slot of astronomical
  // darkness at Tbilisi, dusk to dawn, a start every 15 minutes, the fifth one booked and
  // the starts its 30 minutes plus turnaround overlap held with it. ADR-072: as long as
  // `durationMinutes` asks (30 by default), at 150 tetri a minute.
  // Computed, not stored, so a date always gives the same night. Public, like the
  // platform's.
  "GET /slots": (request, response) => {
    const query = new URL(request.url, "http://fake").searchParams;
    const date = query.get("date") ?? "";
    if (query.get("observatoryId") !== observatoryId) {
      return error(response, 404, "NOT_FOUND", "No such observatory.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return error(response, 422, "VALIDATION_FAILED", "`date` must be YYYY-MM-DD.");
    }
    const minutes = Number(query.get("durationMinutes") ?? 30);
    if (!fakeSessionLength(minutes)) {
      return error(
        response,
        422,
        "VALIDATION_FAILED",
        "`durationMinutes` is not a session length.",
      );
    }
    const { first, count } = fakeNight(date);
    const starts = fakeStarts(date, minutes);
    send(
      response,
      200,
      zListSlotsResponse.parse({
        observatoryId,
        date,
        items: Array.from({ length: starts }, (_, index) => {
          const startAt = first + index * 15 * 60_000;
          return {
            observatoryId,
            startAt: new Date(startAt).toISOString(),
            endAt: new Date(startAt + minutes * 60_000).toISOString(),
            durationMinutes: minutes,
            available: !fakeBlocked(index, minutes),
            priceMinor: 150 * minutes,
            currency: "GEL",
            unavailableReason: fakeBlocked(index, minutes) ? "ALREADY_BOOKED" : null,
            // ADR-068: cloudy early, clear after, and nothing stored for the last three.
            forecast:
              index >= count - 3
                ? { status: "UNKNOWN", cloudCoverPercent: null }
                : { status: "KNOWN", cloudCoverPercent: index < 6 ? 75 : 15 },
          };
        }),
      }),
    );
  },
  "POST /bookings": createBooking,
  // ADR-068: a place in line for a taken start (the fake's blocked ones).
  "GET /waitlist": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const items = waitlist
      .filter((row) => row.userId === user.id)
      .map((row) => {
        const entry = { ...row };
        delete entry.userId;
        return entry;
      });
    send(response, 200, zListMyWaitlistEntriesResponse.parse({ items }));
  },
  "POST /waitlist": async (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const body = zJoinWaitlistBody.safeParse(await json(request));
    if (!body.success)
      return error(response, 422, "VALIDATION_FAILED", "Malformed place.");
    const minutes = body.data.durationMinutes;
    const index = fakeSessionLength(minutes)
      ? slotAt(body.data.slotStartAt, minutes)
      : null;
    if (index === null)
      return error(response, 422, "VALIDATION_FAILED", "Not an offered slot.");
    if (!fakeBlocked(index, minutes))
      return error(response, 409, "CONFLICT", "Nobody holds that slot: book it instead.");
    const mine = waitlist.filter(
      (row) => row.userId === user.id && ["WAITING", "OFFERED"].includes(row.status),
    );
    if (
      mine.some(
        (row) => row.slotStartAt === new Date(body.data.slotStartAt).toISOString(),
      )
    )
      return error(response, 409, "CONFLICT", "You already wait for that slot.");
    if (mine.length >= 3)
      return error(
        response,
        422,
        "VALIDATION_FAILED",
        "You can wait for at most 3 slots at once.",
      );
    const row = {
      id: randomUUID(),
      userId: user.id,
      observatoryId,
      slotStartAt: new Date(body.data.slotStartAt).toISOString(),
      durationMinutes: body.data.durationMinutes,
      status: "WAITING",
      position: 1,
      offerExpiresAt: null,
      createdAt: new Date().toISOString(),
    };
    waitlist.push(row);
    const entry = { ...row };
    delete entry.userId;
    send(response, 201, zJoinWaitlistResponse.parse(entry));
  },
  "POST /stars": purchaseStar,
  "GET /stars": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const items = stars
      .filter((star) => star.buyerUserId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(starView);
    send(response, 200, zListMyStarNamesResponse.parse({ items }));
  },
  "GET /stars/taken": (request, response) => {
    if (cookiesOf(request).fake_stars === "unconfigured")
      return error(response, 503, "STAR_REGISTRY_UNAVAILABLE", "The star registry cannot be reached.");
    const items = [
      ...takenElsewhere,
      ...stars
        .filter((star) => star.status === "REGISTERED")
        .map((star) => ({ starCode: star.starCode, starName: star.starName, registeredAt: star.registeredAt })),
    ];
    send(response, 200, zListTakenStarsResponse.parse({ items }));
  },
  "POST /vouchers": purchaseGift,
  "GET /vouchers": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const items = gifts
      .filter((gift) => gift.buyerUserId === user.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(giftView);
    send(response, 200, zListMyGiftVouchersResponse.parse({ items }));
  },
  // As the platform: public, and 404 for an observatory it does not list.
  "GET /targets/visibility": (request, response) => {
    const query = new URL(request.url, "http://fake").searchParams;
    if (query.get("observatoryId") !== observatoryId)
      return error(response, 404, "NOT_FOUND", "No such observatory.");
    const startAt = query.get("startAt") ?? "";
    const durationMinutes = Number(query.get("durationMinutes"));
    if (Number.isNaN(Date.parse(startAt)) || !Number.isInteger(durationMinutes))
      return error(response, 422, "VALIDATION_FAILED", "startAt and durationMinutes.");
    send(response, 200, slotTargets(startAt, durationMinutes));
  },
  // As the platform: latest slot first, the id as the tiebreak, keyset on the id.
  "GET /bookings": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const cursor = new URL(request.url, "http://fake").searchParams.get("cursor");
    const mine = bookingsOf(request, user).sort(
      (left, right) =>
        right.slotStartAt.localeCompare(left.slotStartAt) ||
        right.id.localeCompare(left.id),
    );
    const start = cursor ? mine.findIndex((row) => row.id === cursor) + 1 : 0;
    const rows =
      cursor && start === 0 ? [] : mine.slice(start, start + BOOKINGS_PAGE_SIZE);
    const hasMore = start + BOOKINGS_PAGE_SIZE < mine.length && rows.length > 0;
    send(
      response,
      200,
      zListBookingsResponse.parse({
        items: rows,
        page: { hasMore, nextCursor: hasMore ? rows.at(-1).id : null },
      }),
    );
  },
  // As the platform: the caller's missions by requestedAt desc, keyset on the id.
  "GET /missions": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const cursor = new URL(request.url, "http://fake").searchParams.get("cursor");
    const mine = missions
      .filter((row) => row.userId === user.id)
      .sort(
        (left, right) =>
          right.requestedAt.localeCompare(left.requestedAt) ||
          right.id.localeCompare(left.id),
      );
    const start = cursor ? mine.findIndex((row) => row.id === cursor) + 1 : 0;
    const rows = cursor && start === 0 ? [] : mine.slice(start, start + PAGE_SIZE);
    const hasMore = start + PAGE_SIZE < mine.length && rows.length > 0;
    send(
      response,
      200,
      zListMissionsResponse.parse({
        items: rows,
        page: { hasMore, nextCursor: hasMore ? rows.at(-1).id : null },
      }),
    );
  },
  "GET /captures": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const cursor = new URL(request.url, "http://fake").searchParams.get("cursor");
    const mine = captures.filter((row) => row.capture.userId === user.id);
    // As the platform: a cursor it does not know starts nowhere, not at the top.
    const start = cursor ? mine.findIndex((row) => row.capture.id === cursor) + 1 : 0;
    const rows = cursor && start === 0 ? [] : mine.slice(start, start + PAGE_SIZE);
    const hasMore = start + PAGE_SIZE < mine.length && rows.length > 0;
    send(
      response,
      200,
      zListCapturesResponse.parse({
        items: rows.map(withThumbnail),
        page: { hasMore, nextCursor: hasMore ? rows.at(-1).capture.id : null },
      }),
    );
  },
  // GET /admin/observatories (platform ADR-074): every observatory, for the console's
  // picker. The fake has the one, so the picker stays hidden.
  "GET /admin/observatories": (request, response) => {
    if (!operator(request, response)) return;
    send(
      response,
      200,
      zAdminListObservatoriesResponse.parse({
        items: [
          {
            id: observatoryId,
            slug: "stellar",
            nameEn: "Stelar Observatory",
            nameKa: "სტელარის ობსერვატორია",
            mode: "SIMULATED",
            isDemo: false,
            hardwareTest: false,
            kind: "FIRST_PARTY",
            approvalStatus: "APPROVED",
          },
          ...(seesHardwareTest(request)
            ? [
                {
                  id: hardwareTestObservatoryId,
                  slug: "stellar-tbilisi-hardware",
                  nameEn: "Stelar Observatory — hardware test",
                  nameKa: "სტელარის ობსერვატორია — აპარატურის ტესტი",
                  mode: "SIMULATED",
                  isDemo: false,
                  hardwareTest: true,
                  kind: null,
                  approvalStatus: null,
                },
              ]
            : []),
        ],
      }),
    );
  },
  [`GET /admin/observatories/${hardwareTestObservatoryId}/state`]: (
    request,
    response,
  ) => {
    if (operator(request, response)) send(response, 200, observatoryState());
  },
  [`POST /admin/observatories/${hardwareTestObservatoryId}/test-mission`]: (
    request,
    response,
  ) => scheduleOwnSession(request, response, hardwareTestObservatoryId, randomUUID()),
  // Platform ADR-082: on a first-party observatory too, the target optional. It answers
  // the fake's live mission, so the room it leads to is one the fake knows.
  [`POST /admin/observatories/${observatoryId}/test-mission`]: (request, response) =>
    scheduleOwnSession(request, response, observatoryId, missionId),
  [`GET /admin/observatories/${observatoryId}/state`]: (request, response) => {
    if (operator(request, response)) send(response, 200, observatoryState());
  },
  [`POST /admin/observatories/${observatoryId}/mode`]: async (request, response) => {
    if (!operator(request, response)) return;
    const body = zSetObservatoryModeRequest.safeParse(await json(request));
    if (
      !body.success ||
      (body.data.mode === "REAL" && !body.data.attendedOperatorPresent)
    ) {
      return error(
        response,
        422,
        "VALIDATION_FAILED",
        "REAL needs attended presence and a reason.",
      );
    }
    observatory.mode = body.data.mode;
    send(response, 200, observatoryState());
  },
  "POST /admin/override": async (request, response) => {
    if (!operator(request, response)) return;
    const body = zOperatorOverrideRequest.safeParse(await json(request));
    if (!body.success)
      return error(response, 422, "VALIDATION_FAILED", "Malformed override.");
    if (body.data.missionId !== observatory.activeMissionId) {
      return error(response, 409, "MISSION_NOT_ACTIVE", "No such live mission.");
    }
    if (body.data.type === "PARK") setTimeout(() => (observatory.parked = true), 1500);
    const issuedAt = new Date();
    send(
      response,
      202,
      zMissionCommandAccepted.parse({
        commandId: randomUUID(),
        missionId: body.data.missionId,
        type: body.data.type,
        issuedAt: issuedAt.toISOString(),
        expiresAt: new Date(issuedAt.getTime() + 30_000).toISOString(),
        status: "ACCEPTED",
        rejectionReason: null,
      }),
    );
  },
  "GET /admin/missions": (request, response) => {
    if (!operator(request, response)) return;
    const query = new URL(request.url, "http://fake").searchParams;
    const state = query.get("state");
    const rows = state ? missions.filter((row) => row.state === state) : missions;
    send(
      response,
      200,
      zAdminListMissionsResponse.parse(paginate(rows, query.get("cursor"))),
    );
  },
  "GET /admin/logs": (request, response) => {
    if (!operator(request, response)) return;
    const query = new URL(request.url, "http://fake").searchParams;
    const missionFilter = query.get("missionId");
    const category = query.get("category");
    const rows = auditEvents.filter(
      (row) =>
        (!missionFilter || row.missionId === missionFilter) &&
        (!category || row.category === category),
    );
    send(
      response,
      200,
      zAdminListAuditEventsResponse.parse(paginate(rows, query.get("cursor"))),
    );
  },
  "GET /targets/tonight": (request, response) => {
    const query = new URL(request.url, "http://fake").searchParams;
    if (query.get("observatoryId") !== observatoryId) {
      return error(response, 404, "NOT_FOUND", "No such observatory.");
    }
    send(response, 200, tonightTargets());
  },
  [`GET /observatories/${observatoryId}/state`]: (request, response) => {
    const status = { ...publicStatus(), mode: modeOf(request) };
    const scenario = tonightOf(request);
    if (scenario === "offline") status.link = "OFFLINE";
    if (scenario === "hold")
      status.weather = { ...status.weather, status: "CLOUDY", holdActive: true };
    send(response, 200, status);
  },
  // ADR-066: the session open to anyone, or none.
  "GET /tonight": (request, response) => {
    const scenario = tonightOf(request);
    const live = ["live", "live-real", "full"].includes(scenario);
    send(
      response,
      200,
      zGetTonightResponse.parse({
        live: live
          ? {
              missionId,
              observatoryId,
              target: {
                slug: "saturn",
                nameEn: "Saturn",
                nameKa: "სატურნი",
                type: "PLANET",
              },
              state: "OBSERVING",
              mode: scenario === "live-real" ? "REAL" : "SIMULATED",
              // Fixed, so the visual baseline does not move with the clock: 00:30 in Tbilisi.
              endsAt: "2026-09-23T20:30:00.000Z",
              spectatorCapacity: 20,
              streamPath: `/stream/mission/${missionId}/spectate`,
            }
          : null,
      }),
    );
  },
  // Test-only: the scenario for reads that carry no cookie of the test's own -- a
  // signed-out page's server-side reads forward only the session cookies.
  "PUT /__test/tonight": async (request, response) => {
    const body = await json(request);
    tonightScenario = body?.scenario ?? "none";
    send(response, 200, { scenario: tonightScenario });
  },
  [`GET /observatories/${observatoryId}/conditions`]: (_request, response) =>
    send(response, 200, viewingConditions()),
  [`GET /observatories/${observatoryId}/uptime`]: (_request, response) =>
    send(response, 200, observatoryUptime()),
  // Phase 6.2: the site to a tenth of a degree, and a horizon higher to the east where
  // the city's hills are. Fixture data, as the platform's development seed is.
  [`GET /observatories/${observatoryId}/horizon`]: (_request, response) =>
    send(
      response,
      200,
      zGetObservatoryHorizonResponse.parse({
        observatoryId,
        latitudeDegrees: 41.7,
        longitudeDegrees: 44.8,
        minAltitudeDegrees: 20,
        mask: [
          { azimuthDegrees: 0, minAltitudeDegrees: 22 },
          { azimuthDegrees: 60, minAltitudeDegrees: 30 },
          { azimuthDegrees: 120, minAltitudeDegrees: 26 },
          { azimuthDegrees: 240, minAltitudeDegrees: 20 },
        ],
      }),
    ),
  "GET /me": (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    send(response, 200, zUser.parse(user));
  },
  // Platform ADR-048, as the browser sees it: the start sends it on (here, straight
  // to the callback, through the website's /api path as Google would), and the
  // callback signs the observer in or lands on sign-in with error=google.
  "GET /auth/google/start": (request, response) => {
    const query = new URL(request.url, "http://fake").searchParams;
    const locale = query.get("locale") === "ka" ? "ka" : "en";
    const outcome = query.get("outcome") === "refused" ? "refused" : "ok";
    response.writeHead(303, {
      location: `/api/auth/google/callback?code=fake&state=${outcome}&locale=${locale}`,
      "cache-control": "no-store",
    });
    response.end();
  },
  "GET /auth/google/callback": (request, response) => {
    const query = new URL(request.url, "http://fake").searchParams;
    const locale = query.get("locale") === "ka" ? "ka" : "en";
    if (query.get("state") !== "ok") {
      response.writeHead(303, { location: `/${locale}/sign-in?error=google` });
      return response.end();
    }
    const token = randomUUID();
    const csrf = randomUUID();
    sessions.set(token, { user: users.get("observer@darkview.test"), csrf });
    response.writeHead(303, {
      location: `/${locale}/app`,
      "set-cookie": [
        `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`,
        `${csrfCookie}=${csrf}; Path=/; SameSite=Lax${secure}`,
      ],
    });
    response.end();
  },
  "POST /auth/sign-in": async (request, response) => {
    const body = await json(request);
    const user = users.get(body?.email);
    if (!user || body?.password !== (passwords.get(body.email) ?? fakePassword)) {
      const pending = [...pendingVerifications.values()].find(
        (entry) => entry.user.email === body?.email && entry.password === body?.password,
      );
      if (pending)
        return error(response, 403, "EMAIL_UNVERIFIED", "Verify your email first.");
      return error(response, 401, "UNAUTHENTICATED", "Email or password is incorrect.");
    }
    const token = randomUUID();
    const csrf = randomUUID();
    sessions.set(token, { user, csrf });
    send(response, 200, zUser.parse(user), {
      "set-cookie": [
        `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`,
        `${csrfCookie}=${csrf}; Path=/; SameSite=Lax${secure}`,
      ],
    });
  },
  // ADR-016: 202 whether or not the address holds an account, and no session until
  // the address is verified.
  "POST /auth/register": async (request, response) => {
    const body = zRegisterRequest.safeParse(await json(request));
    if (!body.success) {
      return error(response, 422, "VALIDATION_FAILED", "Name, email and password.");
    }
    const { displayName, email, locale, password, referralCode } = body.data;
    // DV-096: an unknown code is ignored; a known one pays both on the first payment.
    const referrer = referralCode
      ? [...users.values()].find((row) => referralCodeFor(row.id) === referralCode)
      : null;
    // Platform ADR-049, as the demo answers it: an address on demo.test is verified at
    // once and signed in, 200 with the user and the session cookies.
    if (!users.has(email) && email.endsWith("@demo.test")) {
      const user = zUser.parse({
        id: randomUUID(),
        email,
        displayName,
        role: "USER",
        locale,
        createdAt: new Date().toISOString(),
      });
      users.set(email, user);
      passwords.set(email, password);
      if (referrer) referrals.set(user.id, referrer.id);
      const token = randomUUID();
      const csrf = randomUUID();
      sessions.set(token, { user, csrf });
      return send(response, 200, user, {
        "set-cookie": [
          `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`,
          `${csrfCookie}=${csrf}; Path=/; SameSite=Lax${secure}`,
        ],
      });
    }
    if (!users.has(email)) {
      const token = randomUUID();
      pendingVerifications.set(token, {
        password,
        user: zUser.parse({
          id: randomUUID(),
          email,
          displayName,
          role: "USER",
          locale,
          createdAt: new Date().toISOString(),
        }),
      });
      console.log(
        `[fake-platform] verify ${email}: ${appOrigin}/${locale}/verify-email/${token}`,
      );
    }
    send(response, 202, undefined);
  },
  "POST /auth/verify-email": async (request, response) => {
    const body = zVerifyEmailRequest.safeParse(await json(request));
    if (!body.success) return error(response, 422, "VALIDATION_FAILED", "A token.");
    const change = pendingEmailChanges.get(body.data.token);
    if (change) {
      // ADR-042: the account moves, every session ends, and the opener is signed in.
      pendingEmailChanges.delete(body.data.token);
      const user = [...users.values()].find((row) => row.id === change.userId);
      const password = passwords.get(user.email) ?? fakePassword;
      users.delete(user.email);
      passwords.delete(user.email);
      user.email = change.email;
      users.set(user.email, user);
      passwords.set(user.email, password);
      for (const [token, session] of sessions) {
        if (session.user.id === user.id) sessions.delete(token);
      }
      const token = randomUUID();
      const csrf = randomUUID();
      sessions.set(token, { user, csrf });
      return send(response, 200, zUser.parse(user), {
        "set-cookie": [
          `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`,
          `${csrfCookie}=${csrf}; Path=/; SameSite=Lax${secure}`,
        ],
      });
    }
    const pending = pendingVerifications.get(body.data.token);
    if (!pending) return error(response, 403, "FORBIDDEN", "This link is not valid.");
    pendingVerifications.delete(body.data.token);
    users.set(pending.user.email, pending.user);
    passwords.set(pending.user.email, pending.password);
    const token = randomUUID();
    const csrf = randomUUID();
    sessions.set(token, { user: pending.user, csrf });
    send(response, 200, zUser.parse(pending.user), {
      "set-cookie": [
        `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`,
        `${csrfCookie}=${csrf}; Path=/; SameSite=Lax${secure}`,
      ],
    });
  },
  // ADR-040: 202 whatever the address; a link only for an account.
  "POST /auth/password-reset": async (request, response) => {
    const body = zPasswordResetRequest.safeParse(await json(request));
    if (!body.success) return error(response, 422, "VALIDATION_FAILED", "An email.");
    const { email, locale } = body.data;
    if (users.has(email)) {
      const token = resetToken(email);
      pendingResets.set(token, email);
      console.log(
        `[fake-platform] reset ${email}: ${appOrigin}/${locale}/reset-password/${token}`,
      );
    }
    send(response, 202, undefined);
  },
  "POST /auth/password-reset/confirm": async (request, response) => {
    const body = zPasswordResetConfirmRequest.safeParse(await json(request));
    // As the platform does: the refused fields by path, never their values.
    if (!body.success) {
      return error(response, 422, "VALIDATION_FAILED", "A token and a password.", {
        fields: [...new Set(body.error.issues.map((issue) => issue.path.join(".")))],
      });
    }
    const email = pendingResets.get(body.data.token);
    if (!email) {
      return error(
        response,
        404,
        "NOT_FOUND",
        "The reset link is invalid, used or expired.",
      );
    }
    pendingResets.delete(body.data.token);
    passwords.set(email, body.data.password);
    const user = users.get(email);
    for (const [token, session] of sessions) {
      if (session.user.id === user.id) sessions.delete(token);
    }
    const token = randomUUID();
    const csrf = randomUUID();
    sessions.set(token, { user, csrf });
    send(response, 200, zUser.parse(user), {
      "set-cookie": [
        `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax${secure}`,
        `${csrfCookie}=${csrf}; Path=/; SameSite=Lax${secure}`,
      ],
    });
  },
  // ADR-042: the name and the language the platform writes in.
  "PATCH /me": async (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const body = zUpdateProfileRequest.safeParse(await json(request));
    if (!body.success) {
      return error(response, 422, "VALIDATION_FAILED", "UpdateProfileRequest.", {
        fields: [...new Set(body.error.issues.map((issue) => issue.path.join(".")))],
      });
    }
    const { displayName, locale } = body.data;
    if (displayName === undefined && locale === undefined) {
      return error(response, 422, "VALIDATION_FAILED", "Name a field.");
    }
    if (displayName !== undefined) {
      if (displayName.trim().length < 2) {
        return error(response, 422, "VALIDATION_FAILED", "Too short.", {
          fields: ["displayName"],
        });
      }
      user.displayName = displayName.trim();
    }
    if (locale !== undefined) user.locale = locale;
    send(response, 200, zUser.parse(user));
  },
  // ADR-042: 202 whether or not the address is free; a link only when it is.
  "POST /me/email": async (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const body = zChangeEmailRequest.safeParse(await json(request));
    if (!body.success) {
      return error(response, 422, "VALIDATION_FAILED", "ChangeEmailRequest.", {
        fields: [...new Set(body.error.issues.map((issue) => issue.path.join(".")))],
      });
    }
    if (body.data.currentPassword !== (passwords.get(user.email) ?? fakePassword)) {
      return error(response, 422, "VALIDATION_FAILED", "Wrong current password.", {
        fields: ["currentPassword"],
      });
    }
    const email = body.data.email.trim().toLowerCase();
    if (email === user.email) {
      return error(response, 422, "VALIDATION_FAILED", "Already the address.", {
        fields: ["email"],
      });
    }
    if (!users.has(email)) {
      const token = emailChangeToken(email);
      pendingEmailChanges.set(token, { userId: user.id, email });
      console.log(
        `[fake-platform] change ${user.email} -> ${email}: ${appOrigin}/${user.locale}/verify-email/${token}`,
      );
    }
    send(response, 202, undefined);
  },
  // ADR-040: this session stays, every other ends.
  "POST /me/password": async (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const body = zChangePasswordRequest.safeParse(await json(request));
    if (!body.success) {
      return error(response, 422, "VALIDATION_FAILED", "ChangePasswordRequest.", {
        fields: [...new Set(body.error.issues.map((issue) => issue.path.join(".")))],
      });
    }
    if (body.data.currentPassword !== (passwords.get(user.email) ?? fakePassword)) {
      return error(response, 422, "VALIDATION_FAILED", "Wrong current password.", {
        fields: ["currentPassword"],
      });
    }
    passwords.set(user.email, body.data.password);
    const current = cookiesOf(request)[sessionCookie];
    for (const [token, session] of sessions) {
      if (session.user.id === user.id && token !== current) sessions.delete(token);
    }
    send(response, 204, undefined);
  },
  // ADR-044: 409 with the blockers the platform would name, else the account is gone.
  // The fake knows the bookings and the live mission, so it names those three.
  "DELETE /me": async (request, response) => {
    const user = sessionUser(request);
    if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
    const body = zDeleteAccountRequest.safeParse(await json(request));
    if (!body.success) {
      return error(response, 422, "VALIDATION_FAILED", "DeleteAccountRequest.", {
        fields: [...new Set(body.error.issues.map((issue) => issue.path.join(".")))],
      });
    }
    if (body.data.currentPassword !== (passwords.get(user.email) ?? fakePassword)) {
      return error(response, 422, "VALIDATION_FAILED", "Wrong current password.", {
        fields: ["currentPassword"],
      });
    }
    const now = Date.now();
    const mine = bookingsOf(request, user);
    const blockers = [];
    if (user.role === "OPERATOR") blockers.push("OPERATOR");
    if (user.id === userId) blockers.push("LIVE_MISSION");
    if (
      mine.some(
        (row) =>
          row.status === "CONFIRMED" &&
          Date.parse(row.slotStartAt) + row.durationMinutes * 60_000 > now,
      )
    )
      blockers.push("UPCOMING_BOOKING");
    if (
      mine.some(
        (row) =>
          row.status === "PENDING_PAYMENT" &&
          row.paymentIntent?.expiresAt &&
          Date.parse(row.paymentIntent.expiresAt) > now,
      )
    )
      blockers.push("HELD_BOOKING");
    if (mine.some((row) => row.entitlement?.status === "OPEN"))
      blockers.push("OPEN_ENTITLEMENT");
    if (blockers.length > 0) {
      return error(
        response,
        409,
        "CONFLICT",
        "The account has something to settle first.",
        {
          blockers,
        },
      );
    }
    users.delete(user.email);
    for (const [token, session] of sessions) {
      if (session.user.id === user.id) sessions.delete(token);
    }
    send(response, 204, undefined, {
      "set-cookie": [
        `${sessionCookie}=; Path=/; Max-Age=0${secure}`,
        `${csrfCookie}=; Path=/; Max-Age=0${secure}`,
      ],
    });
  },
  "POST /auth/sign-out": (request, response) => {
    if (!sessionUser(request))
      return error(response, 401, "UNAUTHENTICATED", "No session.");
    sessions.delete(cookiesOf(request)[sessionCookie]);
    send(response, 204, undefined, {
      "set-cookie": [
        `${sessionCookie}=; Path=/; Max-Age=0${secure}`,
        `${csrfCookie}=; Path=/; Max-Age=0${secure}`,
      ],
    });
  },
};

async function cancelMission(request, response, id) {
  if (!operator(request, response)) return;
  const body = zAdminCancelMissionRequest.safeParse(await json(request));
  if (!body.success) {
    return error(response, 422, "VALIDATION_FAILED", "A reason and a resolution.");
  }
  const mission = missions.find((row) => row.id === id);
  if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");

  mission.state = "CANCELLED";
  mission.endedAt = new Date().toISOString();
  if (observatory.activeMissionId === id) observatory.activeMissionId = null;
  auditEvents.unshift({
    id: randomUUID(),
    at: mission.endedAt,
    category: "MISSION",
    action: "mission.cancelled",
    actorUserId: sessionUser(request).id,
    missionId: id,
    commandId: null,
    detail: { reason: body.data.reason, resolution: body.data.resolution },
  });
  send(response, 200, mission);
}

// Phase 4 slice 2: the live session, the mission channel and the stream, as the platform's
// API (POST /missions/{id}/start) and realtime service (/ws/mission/{id},
// /stream/mission/{id}) answer them. The web app proxies both realtime paths here.
//
// A test picks a scenario with the `fake_live` cookie, per browser context, so parallel
// tests never share one: slow, error, offline, hold, drop, expire, forbidden, open, and
// the observation stopped short: not-visible, hardware, cancelled, failed, heartbeat. The
// fake does not rotate a session on a second start as the platform does, because every
// parallel test signs in as the same observer and would revoke the others'.
const liveSessions = new Map();
const streamTokens = new Map();
const LIVE_STATES = [
  "PREPARING",
  "SLEWING",
  "VERIFYING",
  "CENTERING",
  "OBSERVING",
  "CAPTURING",
];
const SESSION_MINUTES = 30;
const STREAM_TTL_SECONDS = 300;

// One JPEG, drawn by code and deterministic: a field of points standing in for a simulated
// camera frame. Only ever offered with mode SIMULATED.
const simulatedJpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//wAALCACWAPABAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APNaKKltreW6mEMK5c9BnFRkEEg9RSVN/o/2T+P7Rv8A+A7ahpQSCCOoqS5uJbqYzTtuc9TUVFOjR5ZFjjUs7HAAHJNEiPFI0cilXU4II5BptWIYoHtZpJJ9kqY2Jtzv9ee1V6Knurn7R5f7qOPy0C/IMZ9z71BRRSkEHBGKSpYIfO3/ALxE2KW+Y4z7CoqKlkeNoY1SPa653Nn71RUUVPc3H2jy/wB1HHsQL8gxn3PvUFKCQcg4NJSkEHBGKSpYIfO3/vETapb5jjPsKioqV3jaGNVj2uudzZ+9UVOjd4pFkjYq6nIIPINEjvLI0kjFnY5JJ5JptFS21vLdTCKFcuegzioyCCQeopKm/wBH+yfx/aN3/AdtQ0oOCCOoqS4nkuZTLKcsepxioqKdGjyyKkalmY4AHUmiRHikZJFKspwQeoNNqxFFA9rNJJPslTGxNud/rzVeiipv9H+yfx+fu/4DtqGlBwQR2p9xPJcSmWU5Y9TjFR0UUUVYhhhe2mkebbKmNibc7vXntVepHikjCtJGwVuRkdanvblLt4/Jt1iCIFwvf3NQRJG2/wAyTZhcjjOT6UwEg5BwaSlII6ikqWGHzd/7xE2qW+Y4z7CoqKld42hjVY9rrnc2fvVFTo3eKRXjYqynII6g0SO8sjPIxZmOST1JptFTWttLdzrDAoZ26DOKhooooooooooqxG8tpuzHjzUx8w7HvTI4d8MknmINmPlJ5P0p0bNcyxQzTEJkKCx4UU8SvYXUotpA2CV3YzkVFJBLGEeaN1WTkEjGfpT7o2olU2nmbcc7/Wm3Nx9ocN5SR4GMIMU2WSSQJ5n8IwOO1MwcZxSUUUUUUUUUoJByCQaSiiiiiiiipIY/NkCb1TPdjgUiRvJJsjUu3oBmnyzSTMgmbIQBRx0FOvVt0uWW0cvFxgmh2tjZoqxuJwx3Nngikijha3ld5tsi42JjO78abJNPNGqyO7pGMKCchae62ws0ZJHM5Y7lI4AouLrz4ok8mJPLGMquC31pJ7meaOOOU5WMYUYxxRNO7wRQuoAjzg45OagoooooooooooooooooqaGDzUdvMRdgzhjyfpSwW3nRyP5saeWM4Y4J+lLZxXEju9rkNGpYkHGB3pbF7ZLtWvUZ4udwHXpUKMqzB9gZQ2dp7ipLmaOe7aVYViRmzsXoBUl79nuL8jTomWNsBEPXP/66JGu7AT2Ug2byBIpHpST2MkFlb3TMhSfO0A8jHrRe3Mdx5PlQLF5cYVsfxEd6ZLPNcGPedxjUKuB0AoubqW6kV5yGKjHTHFFy8M0i+RD5QxgjdnJptzA1vMYmIJHcVFRRRRRRRRRRRRRRRU8Fv50cj+bGmwZwxwT9KW0gjn83zJlj2IWGf4j6UWSXEsxhtWIdwQQGxkUlq8UNyGuYfNQZBTdjP40tpci1u1nEMcgXPySDIp8M9u+oie7h/cs+5o4+OPQVEULySSW0biNDu9doz3NTQQrdpcz3F2qSIu4B8kuc9KbYwJdSmOa5WFVQsC+cZ9KLG7+xTM/kRT5G3Ei5H1pLW9uLOZ5ICEZgQflzxRa3CQNN5sIkMiFRn+EnvTIYUkjlZplQoMgH+KoiSeTSUUUUUUUUUUUUUUUqqWYKoJJ6AVJbwmecRF1jz3c4ApREi3XlSSgIGwXHIx602ULHMwik3KDhW6ZFT3Vn9lhgl8+GXzRnajZK+xpL25iuZleK2SFVUAqvQkd6L64ju5laG2SABQu1O5HepH/tDShJbvvh8+Mbl/vKeajsLaK6mZJrlIAELBn7kDpRYx2jzut7K6RhTtKLnJ7VDE5jmV0G4qcjIzUs95JPfG7ZUDlt2Aox+VEtwt1fGe5GFdsuIxjj2pvkmed1s45HQEkDGTj3pplxB5JjX72d2OfpTHR0xvUjIyM9xTaKKKKKKKKKKKKKfFI8UgeNsMOhpZFkwJZA2HJIYjrUtzDbxxRNDceY7DLrtxtNN8yH7H5Xk/vt+fM3dvTFNVPLeJ7iN/Kbn03D2qWeW1GoGW2hP2cNlY3OePQ029mS5u5JoYFhRjkIvRaaJvMnR7ovIowD83OB2p161s95I1ojxwFvlVjkgU6/jtEnRbCV5UKDJZcHdjkVMhu9Fuf3kCq7x9JFB4Ydahs5ZLeX7WLdJUQ4Idcrk+tIhiur1mndbdHJJKrwvsBUcUssDM0Ejr2LKccUFIzb+YZf3u7GzHb1zTHd3xvYnAwM9hTaKKKKKKKKKKKKKKs2sU17KlssmAM7dx4HemW0i290ryRLKqHlT0NPjt5LySZoIwAilyoOMCmzXVxcxxRSyM6xLhB6CnyPZnT40jicXQY73LcEduKfDc3FhFPAYlH2hAD5icgdcimvYyR2EV6zRmORyoUON3HtSag9nJMpsYnjjCAEO2fmxzTbezuLmKWWCJnSFdzkdhUlrGL+ci6uxFtjJDSZOcDgVEt3PHavarKfJdslR0JFPkgtVsEmS63TscNFt+6PrSQ3bxWs1sqqVmxkkcjHpTGhaCZFuo3QHkjGDimz+V5p8jd5fbd1qOiiiiiiiiiiiiilHXmpJWV5i0EZQegOcVJC9sLSdZo2M7Y8th0HrTRbzC0+0gYiLbM570+xu5bKRpY0RtylPnXI5FNgtbm5SWaCMssI3OR/CKLq7uL2QSXMjSMqhQT2ApyWUsmnSXgdPLjcKVLjOT7UWl1FBBcRyWyStKm1WbOUOeoptmlzPN9mtN5eb5Sqn71Lb2Us98tp8qSFtp3nABpYjDbSzx3MImO0qpDcK3r71WGVIbHHbPeprmZriYzCJYxxwgwBT3S6uYDdSMXRPl3M3IqrRRRRRRRRRRRRRRSgZOBVpWutNlyMIzL7HimxQJLazzPMqumMIerZqNYJ2t2lWNzCp5bHANP+0T/Yvs2f3G/fjHf606KG7FlLcRBxBkI7A8H2NFpey20M8UaIwnXa25QSB7VHbQTXU629upd3PCjvU0EyWaXUFxaJJI67AXzmM5pPs09vaRX6SqoZyF2v8wI9qY9tcrbLeOjeW7EB/U0n2f8A0L7T5sf39uzPzfXHpT913dWqxqjPFbgn5V+7n1NJFc3P2V7SPmNvmZQuaiijklDBOijcRntUdFFFFFFFFFFFFFFFPjKmVfNLFM8464qR445boR2YYqxAUN1zSu9zAr2hd1XdhkB4Jp0d7cpZvZIf3TnLLtGc07T7ee9nFlFLsD5JDHAyBTbO7ksJ3aNY2YqUO5cjnikkgurPybhlaLzBujYcUqratYyySzSfat42rjgjuc037JP9h+17f3G/ZnPeljhup7KR03NBAQWGeFJ9qW1htpIZmnufKdBlF253n+lFmLtkmS1dguwtIA2MgUy0a5WRja7920g7R2qHJBPXPekooooooooooooooooqe3hncNLDx5XJOcYpqSyrOJ1JMinduPPNSQ3lzFeG7jP73JJbbnrSbbq6eW4VHcj5nZR0pyQWzWDzPc7ZwcLFt+8PrUBkd9iyOzKnAGeg9qfd/Z/tB+yb/K4xv60+4S6toI4ZWYRSASKm7I570MlzBaK24rDcdg3DY9RRClsbSdpXYTDHlqOh9abAs4illhYqijDkHHBqOKWSJi0TspIxkHFM60UUUUUUUUUUUUUUUUUoJHQ1Pbz3EUMohzsYYc4zRb3U8EUqQnCyDD8ZpLd7kJIlu0gUrlwvce9Lb2vnxSyedEnljOHbBb6U3z/9E+z+Un392/HzfTPpRHHC1vK7zbZFxsTH3qLeMTzpHJKI1JxuboKZINrlA+5VOAR0qW4+y+VF9n8zfj592MZ9qjlikhCh+A43DnqKjoooooooooooooooooooqRJnSJ41OFfG4etOhuZYI5EjYBZBhuKLeaaJmWA8yLsIAzkGkii3XCxSN5eWwSe1PV1tLxioSZUJA3DINRFHKGXYdmcZxxmnzNAyRCFGDgYck5yadBItuZVlhDFlKgH+E+tV6UknqaSiiiiiiiiiiiiiiiiiiiiilVirBlJBHQihmLMWYkk8kmkqTz5Ps/kbv3e7dj3pisVYMpwRyDTpJHlkLyHLHqaZRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRRX/9k=",
  "base64",
);

async function startSession(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const booked = bookedOf(id, user);
  if (booked) return startBooked(request, response, booked, user);
  const mission = missions.find((row) => row.id === id && row.userId === user.id);
  if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
  const scenario = cookiesOf(request).fake_live ?? null;

  if (scenario === "slow") await new Promise((resolve) => setTimeout(resolve, 1500));
  if (scenario === "error") return error(response, 500, "INTERNAL", "Simulated failure.");

  const scheduled = mission.state === "SCHEDULED";
  // As ADR-018: no start before the booked slot opens. `open` stands in for a slot that has.
  if (scheduled && scenario !== "open") {
    return error(
      response,
      409,
      "MISSION_NOT_ACTIVE",
      "The booked slot has not started yet.",
    );
  }
  if (!scheduled && !LIVE_STATES.includes(mission.state)) {
    return error(response, 409, "MISSION_NOT_ACTIVE", "No live session to open.");
  }

  const issuedAt = new Date();
  const expiresAt =
    scenario === "expire"
      ? new Date(issuedAt.getTime() + 4_000)
      : scenario === "open"
        ? new Date(Date.parse(mission.scheduledStartAt) + SESSION_MINUTES * 60_000)
        : new Date(issuedAt.getTime() + SESSION_MINUTES * 60_000);
  const session = zStartMissionSessionResponse.parse({
    sessionId: randomUUID(),
    missionId: mission.id,
    userId: user.id,
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    missionChannelUrl: `/ws/mission/${mission.id}`,
    allowedCommands: ["NUDGE", "CAPTURE", "RECENTER", "ABORT"],
  });
  liveSessions.set(session.sessionId, { ...session, scenario, mode: modeOf(request) });
  send(response, 200, session);
}

function channelMessage(body) {
  return zMissionChannelMessage.parse({
    messageId: randomUUID(),
    sentAt: new Date().toISOString(),
    ...body,
  });
}

// What the channel says to one subscriber, by scenario. Every message is parsed by the
// generated validator on its way out.
function subscribed(socket, mission, session) {
  // Slice 3: a command's verdict comes back on the channel of the session that sent it.
  session.sockets ??= new Set();
  session.sockets.add(socket);
  socket.on("close", () => session.sockets.delete(socket));
  const say = (body) =>
    socket.sendJson(channelMessage({ missionId: mission.id, ...body }));
  const state = (value, failureReason = null) =>
    say({ type: "MISSION_STATE", state: value, failureReason, remainingSeconds: null });
  // `pointing` as the realtime service rounds it, to 0.1°; null when there is none.
  const telemetry = (link, pointing = null) =>
    say({
      type: "MISSION_TELEMETRY",
      mode: session.mode ?? "SIMULATED",
      link,
      tracking: link === "ONLINE",
      centeringIteration: null,
      residualArcminutes: null,
      nudgeUsedDegrees: null,
      ambientTemperatureC: null,
      pointing,
    });
  const at = (altitudeDegrees, azimuthDegrees) => ({ altitudeDegrees, azimuthDegrees });

  // A4: an observation stopped short, as the channel reports it after the session opened.
  const stopped = {
    "not-visible": ["NOT_VISIBLE", "TARGET_SET_BELOW_LIMIT"],
    hardware: ["HARDWARE_ERROR", "MOUNT_FAULT"],
    cancelled: ["CANCELLED", "OPERATOR_ABORT"],
    failed: ["FAILED", "CENTERING_ITERATIONS_EXHAUSTED"],
  }[session.scenario];
  if (stopped) {
    state(mission.state);
    telemetry("ONLINE", at(18, 290));
    return setTimeout(() => state(...stopped), 300);
  }

  switch (session.scenario) {
    // Heartbeat loss: the link goes, then the cloud closes the mission out, as the
    // platform's realtime service does (link/prisma-store.ts, AGENT_LINK_LOST).
    case "heartbeat":
      state(mission.state);
      telemetry("OFFLINE");
      return setTimeout(() => state("FAILED", "AGENT_LINK_LOST"), 300);
    case "hold":
      state("WEATHER_HOLD", "WEATHER_UNSAFE");
      return telemetry("ONLINE", at(18, 290));
    case "offline":
      state(mission.state);
      return telemetry("OFFLINE");
    case "drop":
      state(mission.state);
      return setTimeout(() => socket.destroy(), 300);
    case "open": {
      // The mount leaves park, travels to Saturn (tonight 38°, 160°) and settles on it.
      state("PREPARING");
      telemetry("ONLINE", null);
      const steps = [
        () => state("SLEWING"),
        () => telemetry("ONLINE", at(5, 100)),
        () => telemetry("ONLINE", at(20, 130)),
        () => telemetry("ONLINE", at(33.4, 152.6)),
        () => state("CENTERING"),
        () => telemetry("ONLINE", at(38, 160)),
      ];
      const timers = steps.map((step, index) => setTimeout(step, 800 + index * 400));
      return socket.on("close", () => timers.forEach(clearTimeout));
    }
    // Phase 6.2: a live session whose channel drops once, two seconds after its stream
    // is offered, and then comes back as usual.
    case "blip":
      if (!session.blipped) {
        session.blipped = true;
        const timer = setTimeout(() => socket.destroy(), 2500);
        socket.on("close", () => clearTimeout(timer));
      }
    // falls through
    default: {
      state(mission.state);
      telemetry("ONLINE", at(18, 290));
      const token = randomUUID();
      const expiresAt = new Date(
        Math.min(Date.now() + STREAM_TTL_SECONDS * 1000, Date.parse(session.expiresAt)),
      );
      streamTokens.set(token, {
        missionId: mission.id,
        userId: session.userId,
        expiresAt,
      });
      say({
        type: "MISSION_STREAM",
        streamUrl: `${appOrigin}/stream/mission/${mission.id}?t=${token}`,
        encoding: "JPEG",
        mode: session.mode ?? "SIMULATED",
        expiresAt: expiresAt.toISOString(),
      });
      // #199: what the frame now at the URL is. Fixed, so the room's baseline holds.
      say({
        type: "MISSION_FRAME",
        sequence: 12,
        capturedAt: new Date().toISOString(),
        exposureMilliseconds: 2000,
        gain: 200,
        stackedFrames: 12,
        mode: session.mode ?? "SIMULATED",
      });
    }
  }
}

// ADR-079 and ADR-080: a booked session, start to park, as the platform runs it with the
// simulated agent. Each test creates its own with POST /__test/booked, owned by the
// booker, so no shared fixture, list or baseline moves. A booked mission has its own
// clock, `Date.now() + offsetMs`: POST /__test/booked/{id}/advance moves it, as the test
// moves the browser's, so the 10-minute dwell and the 30-second cooldown pass in a
// moment. POST /__test/booked/{id}/health stands in for the agent's watchdog.
const bookedMissions = new Map();
const DWELL_MS = 600_000;
const CAPTURE_COOLDOWN_MS = 30_000;
const MAX_CAPTURES = 50;
const bookerId = "00000000-0000-4000-8000-000000000012";

const bookedClock = (booked) => Date.now() + booked.offsetMs;
const bookedOf = (id, user) => {
  const booked = bookedMissions.get(id);
  return booked && (!user || booked.mission.userId === user.id) ? booked : null;
};

function createBooked(body) {
  const id = randomUUID();
  const opens = Date.now() + (body?.opensInSeconds ?? 10) * 1000;
  const mission = zGetMissionResponse.parse({
    id,
    userId: bookerId,
    bookingId: null,
    targetId: "30000000-0000-4000-8000-000000000006",
    currentTargetId: null,
    sessionEndsAt: new Date(opens + (body?.minutes ?? 30) * 60_000).toISOString(),
    retargetAllowedAt: null,
    observatoryId,
    state: "SCHEDULED",
    failureReason: null,
    mode: "SIMULATED",
    scheduledStartAt: new Date(opens).toISOString(),
    requestedAt: new Date().toISOString(),
    startedAt: null,
    endedAt: null,
    captureIds: [],
    observable: false,
    observerCapacity: 5,
  });
  const booked = {
    mission,
    offsetMs: 0,
    dwellFrom: null,
    lastCaptureAt: null,
    capturing: false,
    imageHealth: null,
    endPhase: null,
    ended: false,
    sockets: new Set(),
  };
  bookedMissions.set(id, booked);
  booked.ticker = setInterval(() => bookedTick(booked), 250);
  return mission;
}

function bookedSay(booked, body) {
  for (const socket of booked.sockets)
    socket.sendJson(channelMessage({ missionId: booked.mission.id, ...body }));
}

function bookedState(booked, state, failureReason = null) {
  booked.mission.state = state;
  if (state !== "OBSERVING") booked.imageHealth = null;
  bookedSay(booked, {
    type: "MISSION_STATE",
    state,
    failureReason,
    remainingSeconds: null,
  });
}

/** The dwell lock as the cloud words it: null once lifted, or waived (UNRECOVERED). */
function retargetAllowedAt(booked) {
  if (booked.dwellFrom === null || booked.imageHealth?.status === "UNRECOVERED")
    return null;
  const lifts = booked.dwellFrom + DWELL_MS;
  return lifts > bookedClock(booked) ? new Date(lifts).toISOString() : null;
}

function captureAllowedAt(booked) {
  if (booked.capturing || booked.lastCaptureAt === null) return null;
  const lifts = booked.lastCaptureAt + CAPTURE_COOLDOWN_MS;
  return lifts > bookedClock(booked) ? new Date(lifts).toISOString() : null;
}

function bookedTelemetry(booked) {
  const parked = booked.endPhase === "PARKED" || booked.endPhase === "PARKING";
  bookedSay(booked, {
    type: "MISSION_TELEMETRY",
    mode: "SIMULATED",
    link: "ONLINE",
    tracking: !parked,
    centeringIteration: null,
    residualArcminutes: null,
    nudgeUsedDegrees: null,
    ambientTemperatureC: null,
    pointing: parked ? null : { altitudeDegrees: 38, azimuthDegrees: 160 },
    currentTargetId: booked.mission.currentTargetId,
    retargetAllowedAt: retargetAllowedAt(booked),
    captureAllowedAt: captureAllowedAt(booked),
    imageHealth: booked.mission.state === "OBSERVING" ? booked.imageHealth : null,
    endPhase: booked.endPhase,
  });
}

function bookedStream(booked, socket) {
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + STREAM_TTL_SECONDS * 1000);
  streamTokens.set(token, { missionId: booked.mission.id, userId: bookerId, expiresAt });
  socket.sendJson(
    channelMessage({
      missionId: booked.mission.id,
      type: "MISSION_STREAM",
      streamUrl: `${appOrigin}/stream/mission/${booked.mission.id}?t=${token}`,
      encoding: "JPEG",
      mode: "SIMULATED",
      expiresAt: expiresAt.toISOString(),
    }),
  );
}

/** Steps a beat apart on the real clock, so a test sees each state go by. */
function bookedSteps(booked, steps, everyMs = 500) {
  steps.forEach((step, index) => setTimeout(step, everyMs * (index + 1)));
}

/** The first acquisition, and every RETARGET's: slew, verify, centre, observe. */
function acquire(booked, targetId, first) {
  booked.mission.currentTargetId = targetId;
  booked.dwellFrom = bookedClock(booked);
  booked.imageHealth = null;
  bookedSteps(booked, [
    ...(first ? [() => bookedState(booked, "PREPARING")] : []),
    () => bookedState(booked, "SLEWING"),
    () => bookedState(booked, "VERIFYING"),
    () => bookedState(booked, "CENTERING"),
    () => {
      bookedState(booked, "OBSERVING");
      booked.imageHealth = {
        status: "OK",
        reason: null,
        step: null,
        attempt: null,
        since: new Date(bookedClock(booked)).toISOString(),
        nextRetryAt: null,
      };
      bookedTelemetry(booked);
    },
  ]);
}

/** The slot's end, on the mission's clock: finish, complete, park, say so once. */
function bookedTick(booked) {
  const { mission } = booked;
  if (booked.ended || mission.state === "SCHEDULED") return;
  if (bookedClock(booked) < Date.parse(mission.sessionEndsAt) || booked.endPhase) return;
  booked.endPhase = "FINISHING";
  bookedTelemetry(booked);
  bookedSteps(
    booked,
    [
      () => {
        mission.endedAt = new Date(bookedClock(booked)).toISOString();
        bookedState(booked, "COMPLETE");
        booked.endPhase = "PARKING";
        bookedTelemetry(booked);
      },
      () => {
        booked.endPhase = "PARKED";
        bookedTelemetry(booked);
      },
      () => {
        booked.ended = true;
        clearInterval(booked.ticker);
        bookedSay(booked, {
          type: "MISSION_SESSION_ENDED",
          state: "COMPLETE",
          failureReason: null,
          endReason: "SLOT_ENDED",
          endedAt: mission.endedAt,
          parked: true,
          captureIds: mission.captureIds,
          summaryEmailQueued: true,
        });
      },
    ],
    1500,
  );
}

/** GET /missions/{id}/targets: what is up now, ranked, the current one flagged. */
function missionTargets(mission, now, currentTargetId, lockedUntil) {
  const endsAt = mission.sessionEndsAt ?? new Date(now + 30 * 60_000).toISOString();
  const evaluatedAt = new Date(now).toISOString();
  return zListMissionTargetsResponse.parse({
    missionId: mission.id,
    observatoryId,
    evaluatedAt,
    windowEndsAt: new Date(Math.min(Date.parse(endsAt), now + DWELL_MS)).toISOString(),
    sessionEndsAt: endsAt,
    currentTargetId,
    retargetAllowedAt: lockedUntil,
    items: slotTargets(evaluatedAt, 10)
      .items.filter((item) => item.visibility.observable)
      .sort(
        (a, b) =>
          b.visibility.atStart.horizontal.altitudeDegrees -
          a.visibility.atStart.horizontal.altitudeDegrees,
      )
      .map(({ target, visibility }) => ({
        target,
        visibility,
        observableUntil: endsAt,
        current: target.id === currentTargetId,
      })),
  });
}

function startBooked(request, response, booked, user) {
  const { mission } = booked;
  const now = bookedClock(booked);
  if (
    now < Date.parse(mission.scheduledStartAt) ||
    now >= Date.parse(mission.sessionEndsAt)
  )
    return error(response, 409, "MISSION_NOT_ACTIVE", "Outside the booked slot.");
  if (mission.state !== "SCHEDULED" && !LIVE_STATES.includes(mission.state))
    return error(response, 409, "MISSION_NOT_ACTIVE", "No live session to open.");
  if (mission.state === "SCHEDULED") {
    mission.state = "PREPARING";
    mission.startedAt = new Date(now).toISOString();
    acquire(booked, mission.targetId, true);
  }
  const session = zStartMissionSessionResponse.parse({
    sessionId: randomUUID(),
    missionId: mission.id,
    userId: user.id,
    issuedAt: new Date(now).toISOString(),
    expiresAt: mission.sessionEndsAt,
    missionChannelUrl: `/ws/mission/${mission.id}`,
    allowedCommands: ["NUDGE", "CAPTURE", "RECENTER", "RETARGET", "ABORT"],
  });
  liveSessions.set(session.sessionId, {
    ...session,
    scenario: "booked",
    mode: "SIMULATED",
  });
  send(response, 200, session);
}

function subscribedBooked(socket, booked) {
  booked.sockets.add(socket);
  socket.on("close", () => booked.sockets.delete(socket));
  socket.sendJson(
    channelMessage({
      missionId: booked.mission.id,
      type: "MISSION_STATE",
      state: booked.mission.state,
      failureReason: null,
      remainingSeconds: null,
    }),
  );
  bookedTelemetry(booked);
  if (LIVE_STATES.includes(booked.mission.state)) bookedStream(booked, socket);
}

function bookedCommand(response, booked, body) {
  const { mission } = booked;
  const now = bookedClock(booked);
  const left = Date.parse(mission.sessionEndsAt) - now;
  const refuse = (code, reason, extra = {}) =>
    error(response, 409, code, `Refused: ${reason ?? code}.`, {
      ...(reason && { rejectionReason: reason }),
      ...extra,
    });
  const { type } = body;
  if (type === "RETARGET") {
    const targetId = body.retarget?.targetId;
    if (!targetId)
      return error(response, 422, "VALIDATION_FAILED", "retarget is required.");
    if (mission.state !== "OBSERVING") return refuse("MISSION_BUSY", "MISSION_BUSY");
    if (left < 300_000) return refuse("SESSION_ENDING", "SESSION_ENDING");
    if (targetId === mission.currentTargetId) return refuse("CONFLICT", null);
    const locked = retargetAllowedAt(booked);
    if (locked) return refuse("DWELL_LOCKED", "DWELL_LOCKED", { allowedAt: locked });
    const up = missionTargets(mission, now, mission.currentTargetId, null).items;
    if (!up.some((item) => item.target.id === targetId))
      return refuse("TARGET_NOT_OBSERVABLE", "TARGET_NOT_VISIBLE_NOW", {
        blockReasons: ["BELOW_MIN_ALTITUDE"],
      });
  }
  if (type === "CAPTURE") {
    if (booked.capturing || ["CAPTURING", "PROCESSING"].includes(mission.state))
      return refuse("CAPTURE_IN_PROGRESS", "CAPTURE_IN_PROGRESS");
    const cooled = captureAllowedAt(booked);
    if (cooled)
      return refuse("CAPTURE_COOLDOWN", "CAPTURE_COOLDOWN", { allowedAt: cooled });
    if (mission.captureIds.length >= MAX_CAPTURES)
      return refuse("CAPTURE_LIMIT_REACHED", "CAPTURE_LIMIT_REACHED");
    if (left < 60_000) return refuse("SESSION_ENDING", "SESSION_ENDING");
  }

  const accepted = zSubmitMissionCommandResponse.parse({
    commandId: randomUUID(),
    missionId: mission.id,
    type: type === "RECENTER" ? "GOTO" : type,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + COMMAND_TTL_SECONDS * 1000).toISOString(),
    status: "ACCEPTED",
  });
  send(response, 202, accepted);
  if (type === "CAPTURE") {
    booked.capturing = true;
    booked.lastCaptureAt = now;
  }
  setTimeout(() => {
    bookedSay(booked, {
      type: "MISSION_COMMAND_RESULT",
      commandId: accepted.commandId,
      status: "ACCEPTED",
      rejectionReason: null,
    });
    if (type === "RETARGET") acquire(booked, body.retarget.targetId, false);
    if (type === "CAPTURE") bookedCapture(booked);
    if (type === "ABORT") {
      mission.endedAt = new Date(bookedClock(booked)).toISOString();
      bookedState(booked, "CANCELLED", "CUSTOMER_CANCELLED");
    }
  }, 300);
}

/** CAPTURING, PROCESSING, the Capture against the object on the telescope, OBSERVING. */
function bookedCapture(booked) {
  const { mission } = booked;
  const target = targets.items.find((row) => row.id === mission.currentTargetId);
  bookedSteps(booked, [
    () => bookedState(booked, "CAPTURING"),
    () => bookedState(booked, "PROCESSING"),
    () => {
      const capture = zGetCaptureResponse.parse({
        id: randomUUID(),
        missionId: mission.id,
        userId: bookerId,
        targetId: mission.currentTargetId,
        capturedAt: new Date(bookedClock(booked)).toISOString(),
        imagingProfile: target.imagingProfile,
        opticalConfig: target.opticalConfig,
        exposureMilliseconds: 2000,
        gain: 200,
        framesStacked: 12,
        integrationSeconds: 24,
        widthPx: 3840,
        heightPx: 2160,
        solvedFocalLengthMm: null,
        fitsAvailable: false,
        visibility: "PRIVATE",
        mode: "SIMULATED",
        thumbnailUrl: null,
      });
      captures.unshift({ assets: ["THUMBNAIL", "IMAGE"], capture });
      mission.captureIds.push(capture.id);
      booked.capturing = false;
      bookedSay(booked, {
        type: "MISSION_CAPTURE_READY",
        capture: withThumbnail({ assets: ["THUMBNAIL", "IMAGE"], capture }),
      });
      bookedState(booked, "OBSERVING");
      bookedTelemetry(booked);
    },
  ]);
}

// Phase 4 slice 3: `submitMissionCommand`, as the platform's API answers it, and the
// agent's one verdict on the channel. The `fake_command` cookie picks the outcome for this
// browser context: unset, the agent accepts; `refuse`, it refuses a nudge past its limit;
// `cloud`, the cloud refuses it first (409); `silent`, no verdict ever comes.
// Every parallel test is the same user on the same mission, and the platform relays a
// verdict to the newest session, which may be another test's. A test that sets the
// `fake_room` cookie hears only the verdicts on the commands it sent itself.
const COMMAND_TTL_SECONDS = 15;

async function submitCommand(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const booked = bookedOf(id, user);
  const mission =
    booked?.mission ?? missions.find((row) => row.id === id && row.userId === user.id);
  if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
  const body = zSubmitMissionCommandBody.safeParse(await json(request));
  if (!body.success)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "MissionCommandRequest is malformed.",
    );
  if (booked) {
    const held = [...liveSessions.values()].some(
      (candidate) =>
        candidate.missionId === id &&
        Date.parse(candidate.expiresAt) > bookedClock(booked),
    );
    if (!held)
      return error(response, 409, "MISSION_NOT_ACTIVE", "No session owns this mission.");
    return bookedCommand(response, booked, body.data);
  }

  const session = [...liveSessions.values()]
    .filter(
      (candidate) =>
        candidate.missionId === id &&
        candidate.userId === user.id &&
        Date.parse(candidate.expiresAt) > Date.now(),
    )
    .at(-1);
  if (!session)
    return error(response, 409, "MISSION_NOT_ACTIVE", "No session owns this mission.");

  const outcome = cookiesOf(request).fake_command ?? null;
  if (outcome === "cloud")
    return error(response, 409, "SAFETY_REFUSED", "MAX_ALT_SAFE is UNMEASURED.", {
      rejectionReason: "SAFETY_ENVELOPE_UNMEASURED",
    });

  const { type } = body.data;
  const issuedAt = new Date();
  const accepted = zSubmitMissionCommandResponse.parse({
    commandId: randomUUID(),
    missionId: id,
    type: type === "RECENTER" ? "GOTO" : type,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(
      issuedAt.getTime() + (outcome === "silent" ? 1 : COMMAND_TTL_SECONDS) * 1000,
    ).toISOString(),
    status: "ACCEPTED",
  });
  send(response, 202, accepted);
  if (outcome === "silent") return;

  const room = cookiesOf(request).fake_room ?? null;
  const sockets = room
    ? [...liveSessions.values()]
        .filter((candidate) => candidate.missionId === id)
        .flatMap((candidate) => [...(candidate.sockets ?? [])])
        .filter((socket) => socket.room === room)
    : [...(session.sockets ?? [])].filter((socket) => !socket.room);
  const say = (body) => {
    for (const socket of sockets)
      socket.sendJson(channelMessage({ missionId: id, ...body }));
  };
  const refused = outcome === "refuse" && type === "NUDGE";
  setTimeout(() => {
    say({
      type: "MISSION_COMMAND_RESULT",
      commandId: accepted.commandId,
      status: refused ? "REJECTED" : "ACCEPTED",
      rejectionReason: refused ? "SAFETY_NUDGE_LIMIT_EXCEEDED" : null,
    });
    if (refused) return;
    const state = (value, failureReason = null) =>
      say({ type: "MISSION_STATE", state: value, failureReason, remainingSeconds: null });
    if (type === "CAPTURE") {
      state("CAPTURING");
      setTimeout(() => state("OBSERVING"), 1200);
    }
    if (type === "ABORT") state("CANCELLED", "CUSTOMER_CANCELLED");
  }, 300);
}

// Phase 4 slice 4: the owner opens or closes the session to observers, as
// `setMissionObservation` answers. The change is the answer's only: the mission row is
// shared by every parallel test and stays as it is.
async function setObservation(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const mission = missions.find((row) => row.id === id && row.userId === user.id);
  if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
  const body = zSetMissionObservationBody.safeParse(await json(request));
  if (!body.success)
    return error(
      response,
      422,
      "VALIDATION_FAILED",
      "MissionObservationSettings is malformed.",
    );
  if (!LIVE_STATES.includes(mission.state))
    return error(
      response,
      409,
      "MISSION_NOT_ACTIVE",
      `A mission in ${mission.state} has no session to open.`,
    );
  const { observable } = body.data;
  send(
    response,
    200,
    zSetMissionObservationResponse.parse({
      ...mission,
      observable,
      observerCapacity: 5,
      observerCount: observable ? (mission.observerCount ?? 0) : 0,
    }),
  );
}

// Phase 4 slice 5: watching somebody else's session, as `getMissionWatchView`,
// `purchaseObserverPack`, `joinMissionAsObserver` and `leaveMissionAsObserver` answer, and
// the channel admitting an attached seat. Two sessions Nino has opened to watchers, kept
// out of `missions` so no list, baseline or operator view changes: one with seats free,
// one with every seat sold.
//
// The packs and seats belong to the session that bought them, as the booking changes do,
// so a test that buys signs in on a session of its own and parallel tests never share a
// seat. The `fake_watch` cookie picks a scenario per browser context: `settling`, the
// checkout's payment settles two joins late; `offline`, the agent is not connected;
// `closed`, Nino closes the session to watchers a moment after the channel opens.
//
// The checkout is the platform's as docs/platform-requests/observer-pack-checkout.md
// asks for it: an Observer Pack payment carries a redirectUrl, and the checkout returns
// to the watch page in the account's locale.
const ninoId = fakeAccounts["nino@darkview.test"].id;
const watchedMissions = [
  {
    id: "23000000-0000-4000-8000-000000000004",
    userId: ninoId,
    bookingId: "54000000-0000-4000-8000-000000000004",
    targetId: "30000000-0000-4000-8000-000000000006",
    observatoryId,
    state: "OBSERVING",
    failureReason: null,
    mode: "SIMULATED",
    scheduledStartAt: "2026-09-23T20:00:00.000Z",
    requestedAt: "2026-09-23T19:40:00.000Z",
    startedAt: "2026-09-23T20:00:00.000Z",
    endedAt: null,
    captureIds: [],
    observable: true,
    observerCapacity: 5,
    observerCount: 2,
  },
  {
    id: "24000000-0000-4000-8000-000000000005",
    userId: ninoId,
    bookingId: "55000000-0000-4000-8000-000000000005",
    targetId: "30000000-0000-4000-8000-000000000006",
    observatoryId,
    state: "OBSERVING",
    failureReason: null,
    mode: "SIMULATED",
    scheduledStartAt: "2026-09-23T20:00:00.000Z",
    requestedAt: "2026-09-23T19:40:00.000Z",
    startedAt: "2026-09-23T20:00:00.000Z",
    endedAt: null,
    captureIds: [],
    observable: true,
    observerCapacity: 5,
    observerCount: 5,
  },
];
// session → missionId → { pack, seat, closed, settlesAfter }
const watchSeats = new Map();
const OBSERVER_PACK_PRICE_MINOR = 1500;

function watchable(id) {
  return [...missions, ...watchedMissions].find((row) => row.id === id) ?? null;
}

function seatOf(request, id) {
  const session = cookiesOf(request)[sessionCookie];
  if (!watchSeats.has(session)) watchSeats.set(session, new Map());
  const seats = watchSeats.get(session);
  if (!seats.has(id)) seats.set(id, { pack: null, seat: null, closed: false });
  return seats.get(id);
}

/** As the platform: open while the owner has opened it, the mission is live, and this
 * session has not seen Nino close it. */
function openToWatchers(mission, seat) {
  return (
    Boolean(mission.observable) && LIVE_STATES.includes(mission.state) && !seat.closed
  );
}

function watchedMission(mission, seat) {
  return {
    ...mission,
    observable: openToWatchers(mission, seat),
    observerCount: (mission.observerCount ?? 0) + (seat.seat ? 1 : 0),
  };
}

function getWatchView(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const mission = watchable(id);
  const seat = mission && seatOf(request, id);
  // The owner, a seat attached, a paid pack in any state (ADR-045), or anybody while it
  // is open: everyone else, the same 404.
  const paid = seat?.pack?.observerPack.status === "PAID";
  if (
    !mission ||
    (mission.userId !== user.id && !seat.seat && !paid && !openToWatchers(mission, seat))
  )
    return error(response, 404, "NOT_FOUND", "No such mission.");
  const owner = [...users.values()].find((row) => row.id === mission.userId);
  const shown = watchedMission(mission, seat);
  send(
    response,
    200,
    zGetMissionWatchViewResponse.parse({
      mission: shown,
      target: targets.items.find((row) => row.id === mission.targetId),
      observatory: observatories.items[0],
      ownerDisplayName: owner?.displayName ?? null,
      observerCount: shown.observerCount,
      myObserverSeat: seat.seat,
      myObserverPack:
        mission.userId === user.id ? null : (seat.pack?.observerPack ?? null),
    }),
  );
}

/** The refusals purchase and join share, in the platform's order; null when there is none. */
function seatRefusal(response, mission, seat, user) {
  if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
  if (mission.userId === user.id)
    return error(
      response,
      409,
      "CONFLICT",
      "The controller cannot observe their own session.",
    );
  if (!LIVE_STATES.includes(mission.state))
    return error(response, 409, "MISSION_NOT_ACTIVE", "Nothing to observe.");
  if (!openToWatchers(mission, seat))
    return error(
      response,
      403,
      "MISSION_NOT_OBSERVABLE",
      "The controller has not opened this session to observers.",
    );
  return null;
}

async function purchasePack(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const mission = watchable(id);
  const seat = mission && seatOf(request, id);
  if (seatRefusal(response, mission, seat, user)) return;
  // One pack per person per mission: asking again returns it, paid or still held.
  if (seat.pack) return send(response, 201, seat.pack);
  if ((mission.observerCount ?? 0) >= mission.observerCapacity)
    return error(
      response,
      409,
      "OBSERVER_CAPACITY_REACHED",
      `All ${mission.observerCapacity} observer seats are taken.`,
    );
  // ADR-060: an observer-seat prize settles the pack at once, at no charge.
  const voucherCode = (await json(request))?.voucherCode;
  if (voucherCode) {
    const prize = (cardPrizes.get(user.id) ?? []).find(
      (row) =>
        row.status === "ACTIVE" &&
        row.kind === "OBSERVER_SEAT" &&
        row.voucherCode === voucherCode,
    );
    if (!prize)
      return error(
        response,
        422,
        "VALIDATION_FAILED",
        "That voucher code cannot be used.",
      );
    seat.pack = zPurchaseObserverPackResponse.parse({
      observerPack: {
        id: randomUUID(),
        missionId: id,
        userId: user.id,
        status: "PAID",
        priceMinor: 0,
        currency: "GEL",
        paymentId: null,
        holdExpiresAt: null,
        refundedMinor: null,
        refundOwedMinor: null,
        createdAt: new Date().toISOString(),
      },
      paymentIntent: null,
    });
    Object.assign(prize, {
      status: "REDEEMED",
      voucherCode: null,
      redeemedObserverPackId: seat.pack.observerPack.id,
    });
    return send(response, 201, seat.pack);
  }
  const paymentId = randomUUID();
  const holdExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  seat.pack = zPurchaseObserverPackResponse.parse({
    observerPack: {
      id: randomUUID(),
      missionId: id,
      userId: user.id,
      status: "PENDING_PAYMENT",
      priceMinor: OBSERVER_PACK_PRICE_MINOR,
      currency: "GEL",
      paymentId,
      holdExpiresAt,
      refundedMinor: null,
      refundOwedMinor: null,
      createdAt: new Date().toISOString(),
    },
    paymentIntent: {
      paymentId,
      provider: "SANDBOX",
      status: "PENDING",
      redirectUrl: `${appOrigin}/api/payments/${paymentId}/sandbox-checkout`,
      expiresAt: holdExpiresAt,
    },
  });
  payments.set(paymentId, {
    session: cookiesOf(request)[sessionCookie],
    missionId: id,
    locale: user.locale,
    settling: cookiesOf(request).fake_watch === "settling",
  });
  send(response, 201, seat.pack);
}

/** The checkout's answer for an Observer Pack: the pack paid, or released. */
function settlePack(payment, result) {
  const seat = watchSeats.get(payment.session).get(payment.missionId);
  const paid = result === "PAID";
  seat.pack = zPurchaseObserverPackResponse.parse({
    observerPack: {
      ...seat.pack.observerPack,
      status: paid ? "PAID" : "CANCELLED",
      holdExpiresAt: null,
    },
    paymentIntent: { ...seat.pack.paymentIntent, status: paid ? "CAPTURED" : "FAILED" },
  });
  if (!paid) seat.pack = null;
  // `settling`: the provider's callback is late, so the next two joins still answer 402.
  seat.settlesAfter = paid && payment.settling ? 2 : 0;
}

function joinSeat(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  const mission = watchable(id);
  const seat = mission && seatOf(request, id);
  if (seatRefusal(response, mission, seat, user)) return;
  if (seat.pack?.observerPack.status !== "PAID" || seat.settlesAfter > 0) {
    if (seat.settlesAfter > 0) seat.settlesAfter -= 1;
    return error(
      response,
      402,
      "PAYMENT_REQUIRED",
      "An Observer Pack seat for this session has not been paid for.",
    );
  }
  if (!seat.seat) {
    if ((mission.observerCount ?? 0) >= mission.observerCapacity)
      return error(
        response,
        409,
        "OBSERVER_CAPACITY_REACHED",
        `All ${mission.observerCapacity} observer seats are taken.`,
      );
    seat.seat = zJoinMissionAsObserverResponse.parse({
      id: randomUUID(),
      missionId: id,
      userId: user.id,
      joinedAt: new Date().toISOString(),
      leftAt: null,
    });
  }
  send(response, 201, seat.seat);
}

/** Leaving frees the connection, never the seat; idempotent, as the platform's. */
function leaveSeat(request, response, id) {
  const user = sessionUser(request);
  if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
  if (!watchable(id)) return error(response, 404, "NOT_FOUND", "No such mission.");
  seatOf(request, id).seat = null;
  send(response, 204);
}

/** An observer's subscribe: admitted on an attached seat, with nothing to command. */
function subscribedObserver(socket, mission, user, request) {
  const seat = seatOf(request, mission.id);
  const scenario = cookiesOf(request).fake_watch ?? null;
  // The room's channel, as an observer hears it: the state, the telemetry, the stream.
  subscribed(socket, mission, {
    scenario: scenario === "offline" ? "offline" : null,
    userId: user.id,
    expiresAt: new Date(Date.now() + SESSION_MINUTES * 60_000).toISOString(),
  });
  if (scenario !== "closed") return;
  // Nino closes the session: every seat detached, and the channel hung up. A paid seat
  // is refunded for the time it loses, as ADR-036 does on the sandbox: half, here.
  const timer = setTimeout(() => {
    seat.seat = null;
    seat.closed = true;
    if (seat.pack?.observerPack.status === "PAID") {
      seat.pack = zPurchaseObserverPackResponse.parse({
        ...seat.pack,
        observerPack: {
          ...seat.pack.observerPack,
          refundedMinor: OBSERVER_PACK_PRICE_MINOR / 2,
        },
      });
    }
    socket.close();
  }, 1500);
  socket.on("close", () => clearTimeout(timer));
}

function onChannelMessage(socket, missionId, user, raw, request) {
  let parsed;
  try {
    parsed = zMissionClientMessage.safeParse(JSON.parse(raw));
  } catch {
    parsed = { success: false };
  }
  const refuse = (code, message) => {
    socket.sendJson(channelMessage({ type: "MISSION_ERROR", code, message }));
    socket.close();
  };
  if (!parsed.success) return refuse("BAD_REQUEST", "Message rejected.");
  if (parsed.data.type === "CLIENT_PING") return;

  // An observer states no session (ADR-007): the seat is the grant.
  if (parsed.data.sessionId === null) {
    const mission = watchable(missionId);
    const seat = mission && seatOf(request, missionId);
    if (
      !mission ||
      parsed.data.missionId !== missionId ||
      !seat.seat ||
      !openToWatchers(mission, seat)
    )
      return refuse("FORBIDDEN", "No live session for this mission is yours.");
    return subscribedObserver(socket, mission, user, request);
  }

  const session = liveSessions.get(parsed.data.sessionId);
  const booked = bookedOf(missionId, user);
  if (booked) {
    if (
      !session ||
      session.missionId !== missionId ||
      parsed.data.missionId !== missionId ||
      Date.parse(session.expiresAt) <= bookedClock(booked)
    )
      return refuse("FORBIDDEN", "No live session for this mission is yours.");
    return subscribedBooked(socket, booked);
  }
  const mission = missions.find((row) => row.id === missionId);
  // One refusal for every cause, as the realtime service words it.
  if (
    !mission ||
    !session ||
    session.scenario === "forbidden" ||
    parsed.data.missionId !== missionId ||
    session.missionId !== missionId ||
    session.userId !== user.id ||
    Date.parse(session.expiresAt) <= Date.now()
  ) {
    return refuse("FORBIDDEN", "No live session for this mission is yours.");
  }
  // Which test's room this is, when the test names one (see submitCommand).
  socket.room = cookiesOf(request).fake_room ?? null;
  subscribed(socket, mission, session);
}

// Just enough of RFC 6455 for the channel: text frames, ping, close. No dependency.
function acceptWebSocket(request, socket) {
  const accept = createHash("sha1")
    .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );

  const frame = (opcode, payload) => {
    const length = payload.length;
    const head =
      length < 126
        ? Buffer.from([0x80 | opcode, length])
        : Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff]);
    if (!socket.destroyed) socket.write(Buffer.concat([head, payload]));
  };
  socket.sendJson = (body) => frame(0x1, Buffer.from(JSON.stringify(body)));
  socket.close = () => {
    frame(0x8, Buffer.alloc(0));
    socket.end();
  };

  let buffered = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 2) {
      const opcode = buffered[0] & 0x0f;
      let length = buffered[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffered.length < 4) return;
        length = buffered.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        return socket.destroy();
      }
      if (buffered.length < offset + 4 + length) return;
      const mask = buffered.subarray(offset, offset + 4);
      const payload = Buffer.from(
        buffered
          .subarray(offset + 4, offset + 4 + length)
          .map((byte, index) => byte ^ mask[index % 4]),
      );
      buffered = buffered.subarray(offset + 4 + length);
      if (opcode === 0x1) socket.emit("text", payload.toString("utf8"));
      else if (opcode === 0x8) socket.close();
      else if (opcode === 0x9) frame(0xa, payload);
    }
  });
  socket.on("error", () => socket.destroy());
}

function upgrade(request, socket) {
  const match = new URL(request.url, "http://fake").pathname.match(
    /^\/ws\/mission\/([0-9a-f-]+)$/,
  );
  if (!match) return socket.destroy();
  // As the realtime service: Origin first, then the session cookie.
  if (request.headers.origin !== appOrigin) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    return socket.destroy();
  }
  const user = sessionUser(request);
  if (!user) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    return socket.destroy();
  }
  acceptWebSocket(request, socket);
  socket.on("text", (raw) => onChannelMessage(socket, match[1], user, raw, request));
}

// GET /stream/mission/{id}?t=…: MJPEG, one frame a second, until the grant lapses. Every
// refusal is the same 404, as the realtime service answers.
function serveStream(request, response, missionId) {
  const url = new URL(request.url, "http://fake");
  const grant = streamTokens.get(url.searchParams.get("t") ?? "");
  const user = sessionUser(request);
  if (
    !grant ||
    !user ||
    grant.missionId !== missionId ||
    grant.userId !== user.id ||
    grant.expiresAt.getTime() <= Date.now()
  ) {
    response.writeHead(404, { "cache-control": "no-store" });
    return response.end();
  }
  writeMjpeg(response, 1000, grant.expiresAt.getTime());
}

// MJPEG of the simulated frame, one every `everyMs`, until `untilMs`.
function writeMjpeg(response, everyMs, untilMs) {
  const boundary = `fake-${randomUUID()}`;
  response.writeHead(200, {
    "content-type": `multipart/x-mixed-replace; boundary=${boundary}`,
    "cache-control": "no-store, no-transform",
  });
  const write = () =>
    response.write(
      Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Type: image/jpeg\r\nContent-Length: ${simulatedJpeg.length}\r\n\r\n`,
        ),
        simulatedJpeg,
        Buffer.from("\r\n"),
      ]),
    );
  write();
  const every = setInterval(write, everyMs);
  const deadline = setTimeout(() => response.end(), untilMs - Date.now());
  response.on("close", () => {
    clearInterval(every);
    clearTimeout(deadline);
  });
}

async function patchTarget(request, response, id) {
  if (!operator(request, response)) return;
  const body = zAdminUpdateTargetRequest.safeParse(await json(request));
  if (!body.success) return error(response, 422, "VALIDATION_FAILED", "Malformed patch.");
  const target = targets.items.find((row) => row.id === id);
  if (!target) return error(response, 404, "NOT_FOUND", "No such target.");

  Object.assign(target, body.data);
  send(response, 200, zAdminUpdateTargetResponse.parse(target));
}

http
  .createServer(async (request, response) => {
    const path = new URL(request.url, "http://fake").pathname;
    if (path === "/health") return send(response, 200, { ok: true });
    // ADR-016 §3: every mutation carries this app's Origin, and a missing one is refused.
    if (request.method !== "GET" && request.headers.origin !== appOrigin) {
      return error(response, 403, "FORBIDDEN", "Cross-origin mutation refused.");
    }
    modeOf(request);
    const route = routes[`${request.method} ${path}`];
    if (route) return await route(request, response);

    const pick = path.match(/^\/card-draws\/([0-9a-f-]+)\/pick$/);
    if (pick && request.method === "POST")
      return await pickCard(request, response, pick[1]);
    const cancel = path.match(/^\/admin\/missions\/([0-9a-f-]+)\/cancel$/);
    if (cancel && request.method === "POST") {
      return await cancelMission(request, response, cancel[1]);
    }
    const slug = path.match(/^\/targets\/([a-z0-9-]+)$/);
    if (slug && request.method === "GET") {
      // Enabled only, as the platform answers.
      const found = targets.items.find((row) => row.slug === slug[1] && row.enabled);
      if (!found) return error(response, 404, "NOT_FOUND", "No such target.");
      return send(response, 200, zGetTargetResponse.parse(found));
    }
    const booked = path.match(/^\/__test\/booked(?:\/([0-9a-f-]+)\/(advance|health))?$/);
    if (booked && request.method === "POST") {
      const body = await json(request);
      if (!booked[1]) return send(response, 201, createBooked(body));
      const row = bookedOf(booked[1]);
      if (!row) return error(response, 404, "NOT_FOUND", "No such booked mission.");
      if (booked[2] === "advance") row.offsetMs += (body?.seconds ?? 0) * 1000;
      if (booked[2] === "health") row.imageHealth = body.imageHealth;
      bookedTick(row);
      bookedTelemetry(row);
      return send(response, 200, {
        ...row.mission,
        clock: new Date(bookedClock(row)).toISOString(),
      });
    }
    const missionTargetsPath = path.match(/^\/missions\/([0-9a-f-]+)\/targets$/);
    if (missionTargetsPath && request.method === "GET") {
      const user = sessionUser(request);
      if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
      const row = bookedOf(missionTargetsPath[1], user);
      const mission =
        row?.mission ??
        missions.find((m) => m.id === missionTargetsPath[1] && m.userId === user.id);
      if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
      if (!LIVE_STATES.includes(mission.state) && mission.state !== "PROCESSING")
        return error(response, 409, "MISSION_NOT_ACTIVE", "The mission is not live.");
      return send(
        response,
        200,
        row
          ? missionTargets(
              mission,
              bookedClock(row),
              mission.currentTargetId,
              retargetAllowedAt(row),
            )
          : missionTargets(mission, Date.now(), mission.targetId, null),
      );
    }
    const history = path.match(/^\/missions\/([0-9a-f-]+)\/events$/);
    if (history && request.method === "GET") {
      const user = sessionUser(request);
      if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
      if (bookedOf(history[1], user))
        return send(
          response,
          200,
          zListMissionEventsResponse.parse({
            items: [],
            page: { hasMore: false, nextCursor: null },
          }),
        );
      // Existence is private: somebody else's mission is the same 404 as none.
      const mission = missions.find(
        (row) => row.id === history[1] && row.userId === user.id,
      );
      if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
      const events = missionEvents[mission.id];
      const cursor = new URL(request.url, "http://fake").searchParams.get("cursor");
      const start = cursor ? events.findIndex((row) => row.id === cursor) + 1 : 0;
      const items = cursor && start === 0 ? [] : events.slice(start, start + PAGE_SIZE);
      const hasMore = start + PAGE_SIZE < events.length && items.length > 0;
      return send(
        response,
        200,
        zListMissionEventsResponse.parse({
          items,
          page: { hasMore, nextCursor: hasMore ? items.at(-1).id : null },
        }),
      );
    }
    const observation = path.match(/^\/missions\/([0-9a-f-]+)\/observation$/);
    if (observation && request.method === "PATCH")
      return await setObservation(request, response, observation[1]);
    const watch = path.match(/^\/missions\/([0-9a-f-]+)\/watch$/);
    if (watch && request.method === "GET")
      return getWatchView(request, response, watch[1]);
    const pack = path.match(/^\/missions\/([0-9a-f-]+)\/observer-pack$/);
    if (pack && request.method === "POST")
      return await purchasePack(request, response, pack[1]);
    const observers = path.match(/^\/missions\/([0-9a-f-]+)\/observers$/);
    if (observers && request.method === "POST")
      return joinSeat(request, response, observers[1]);
    if (observers && request.method === "DELETE")
      return leaveSeat(request, response, observers[1]);
    const command = path.match(/^\/missions\/([0-9a-f-]+)\/command$/);
    if (command && request.method === "POST")
      return await submitCommand(request, response, command[1]);
    const start = path.match(/^\/missions\/([0-9a-f-]+)\/start$/);
    if (start && request.method === "POST")
      return await startSession(request, response, start[1]);
    const broadcast = path.match(/^\/missions\/([0-9a-f-]+)\/broadcast$/);
    if (broadcast && request.method === "PATCH") {
      const user = sessionUser(request);
      if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
      // Somebody else's mission and none are the same 404.
      const mission = missions.find(
        (row) => row.id === broadcast[1] && row.userId === user.id,
      );
      if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
      const body = zSetMissionBroadcastBody.safeParse(await json(request));
      if (!body.success)
        return error(response, 422, "VALIDATION_FAILED", "Bad broadcast.");
      mission.broadcast = body.data.broadcast;
      return send(response, 200, zSetMissionBroadcastResponse.parse(mission));
    }
    // ADR-066: no session; refused when nothing is open, 503 at the cap.
    const spectate = path.match(/^\/stream\/mission\/([0-9a-f-]+)\/spectate$/);
    if (spectate && request.method === "GET") {
      const scenario = tonightOf(request);
      if (scenario === "full") {
        response.writeHead(503, { "cache-control": "no-store" });
        return response.end();
      }
      if (spectate[1] !== missionId || !["live", "live-real"].includes(scenario)) {
        response.writeHead(404, { "cache-control": "no-store" });
        return response.end();
      }
      return writeMjpeg(response, 4000, Date.now() + SESSION_MINUTES * 60_000);
    }
    const stream = path.match(/^\/stream\/mission\/([0-9a-f-]+)$/);
    if (stream && request.method === "GET")
      return serveStream(request, response, stream[1]);

    const checkout = path.match(/^\/payments\/([0-9a-f-]+)\/sandbox-checkout$/);
    if (checkout && ["GET", "POST"].includes(request.method))
      return await sandboxCheckout(request, response, checkout[1]);
    const reschedule = path.match(/^\/bookings\/([0-9a-f-]+)\/reschedule$/);
    if (reschedule && request.method === "POST")
      return await rescheduleBooking(request, response, reschedule[1]);
    const ownBooking = path.match(/^\/bookings\/([0-9a-f-]+)(?:\/(cancel|refund))?$/);
    if (ownBooking && !ownBooking[2] && request.method === "GET") {
      const user = sessionUser(request);
      if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
      // Somebody else's booking and no booking are the same 404.
      const row = bookingsOf(request, user).find(
        (candidate) => candidate.id === ownBooking[1],
      );
      if (!row) return error(response, 404, "NOT_FOUND", "No such booking.");
      // #194: the detail alone says what became of the confirmation. One seeded
      // booking's was sent; every other confirmed one stays queued, as on a
      // deployment with no email sender.
      const confirmationEmail =
        row.status !== "CONFIRMED"
          ? null
          : row.id === "51000000-0000-4000-8000-000000000002"
            ? { status: "SENT", sentAt: "2026-09-21T09:01:00.000Z" }
            : { status: "QUEUED", sentAt: null };
      return send(
        response,
        200,
        zGetBookingResponse.parse({ ...row, confirmationEmail }),
      );
    }
    if (ownBooking?.[2] && request.method === "POST")
      return await changeBooking(request, response, ownBooking[1], ownBooking[2]);

    // ADR-065: the owner publishes or takes back; a simulated capture is refused.
    const visibility = path.match(/^\/captures\/([0-9a-f-]+)$/);
    if (visibility && request.method === "PATCH") {
      const user = sessionUser(request);
      if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
      const row = captures.find(
        (c) => c.capture.id === visibility[1] && c.capture.userId === user.id,
      );
      if (!row) return error(response, 404, "NOT_FOUND", "No such capture.");
      const body = zSetCaptureVisibilityRequest.safeParse(await json(request));
      if (!body.success)
        return error(response, 422, "VALIDATION_FAILED", "Bad visibility.");
      if (body.data.visibility === "GALLERY" && row.capture.mode !== "REAL") {
        return error(
          response,
          409,
          "CONFLICT",
          "A simulated capture cannot be published.",
        );
      }
      row.capture = { ...row.capture, visibility: body.data.visibility };
      return send(response, 200, zGetCaptureResponse.parse(withThumbnail(row)));
    }
    // ADR-065: anyone, no session; private, simulated and unknown are one 404.
    const gallery = path.match(/^\/gallery\/([^/]+)$/);
    if (gallery && request.method === "GET") {
      const row = captures.find(
        (c) =>
          c.capture.id === gallery[1] &&
          c.capture.visibility === "GALLERY" &&
          c.capture.mode === "REAL" &&
          c.assets.includes("IMAGE"),
      );
      if (!row) return error(response, 404, "NOT_FOUND", "No such capture.");
      const { capture } = row;
      return send(
        response,
        200,
        zGetGalleryCaptureResponse.parse({
          id: capture.id,
          target: { slug: "saturn", nameEn: "Saturn", nameKa: "სატურნი", type: "PLANET" },
          place: { city: "", countryCode: "GE", timezone: "Asia/Tbilisi" },
          telescope: { apertureMm: 203, focalLengthMm: 2032 },
          capturedAt: capture.capturedAt,
          imagingProfile: capture.imagingProfile,
          exposureMilliseconds: capture.exposureMilliseconds,
          gain: capture.gain,
          framesStacked: capture.framesStacked,
          integrationSeconds: capture.integrationSeconds,
          widthPx: capture.widthPx,
          heightPx: capture.heightPx,
          imageUrl: signed(capture.id, "IMAGE"),
          imageExpiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
          mode: capture.mode,
        }),
      );
    }

    const owned = path.match(/^\/(captures|missions)\/([0-9a-f-]+)(\/download)?$/);
    if (owned && request.method === "GET") {
      const user = sessionUser(request);
      if (!user) return error(response, 401, "UNAUTHENTICATED", "No session.");
      const [, collection, id, download] = owned;
      if (collection === "missions" && !download) {
        const booked = bookedOf(id, user);
        if (booked)
          return send(
            response,
            200,
            zGetMissionResponse.parse({
              ...booked.mission,
              retargetAllowedAt: retargetAllowedAt(booked),
            }),
          );
        const mission = missions.find((row) => row.id === id && row.userId === user.id);
        if (!mission) return error(response, 404, "NOT_FOUND", "No such mission.");
        return send(response, 200, zGetMissionResponse.parse(mission));
      }
      // Somebody else's capture and no capture are the same 404.
      const row = captures.find(
        (c) => c.capture.id === id && c.capture.userId === user.id,
      );
      if (collection !== "captures" || !row)
        return error(response, 404, "NOT_FOUND", "No such capture.");
      if (!download)
        return send(response, 200, zGetCaptureResponse.parse(withThumbnail(row)));
      const kind = new URL(request.url, "http://fake").searchParams.get("kind");
      if (!["IMAGE", "THUMBNAIL", "FITS", "UNMARKED"].includes(kind))
        return error(
          response,
          422,
          "VALIDATION_FAILED",
          "A capture asset kind is required.",
        );
      if (!row.assets.includes(kind))
        return error(response, 404, "NOT_FOUND", "No such capture.");
      return send(
        response,
        200,
        zGetCaptureDownloadResponse.parse({
          kind,
          url: signed(id, kind),
          expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        }),
      );
    }
    const stored = path.match(/^\/storage\/([0-9a-f-]+)\/(thumbnail|image|fits)$/);
    if (stored && request.method === "GET") {
      if (stored[2] === "fits") {
        response.writeHead(200, {
          "content-type": "application/fits",
          "content-disposition": `attachment; filename="${stored[1]}.fits"`,
        });
        return response.end(
          "SIMPLE  =                    T / simulated, not a real frame",
        );
      }
      response.writeHead(200, { "content-type": "image/svg+xml" });
      return response.end(simulatedFrame());
    }
    const target = path.match(/^\/admin\/targets\/([0-9a-f-]+)$/);
    if (target && request.method === "PATCH") {
      return await patchTarget(request, response, target[1]);
    }
    error(response, 404, "NOT_FOUND", "Not implemented by the fake.");
  })
  .on("upgrade", upgrade)
  .listen(port, "127.0.0.1");
