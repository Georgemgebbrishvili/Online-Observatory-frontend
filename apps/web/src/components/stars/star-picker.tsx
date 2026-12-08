"use client";

import {
  zListTakenStarsResponse,
  zPurchaseStarNameResponse,
} from "@darkview/contracts/zod";
import { useEffect, useMemo, useState } from "react";

import { formatPrice } from "@/components/booking/booking-night";
import { Button, ButtonLink } from "@/components/ui/button";
import { checkoutTarget } from "@/features/booking/checkout";
import {
  BRIGHT_MAG,
  codePattern,
  decodePool,
  formatCoords,
  starPriceMinor,
  type Pool,
  type PoolFile,
  type PoolStar,
} from "@/features/stars/pool";
import type { Locale } from "@/i18n/config";
import { constellationKa } from "@/i18n/resources/night-sky";
import { starsCopy } from "@/i18n/resources/stars";
import {
  ApiRequestError,
  apiRequest,
  navigateWithFreshSession,
} from "@/lib/platform/browser";

import { StarSky, type ConstellationFigure } from "./star-sky";

type Loaded = { pool: Pool; figures: ConstellationFigure[] };
type Phase = "idle" | "buying" | "redirecting";
type Refusal = "taken" | "notConfigured" | "invalid" | "failed";

const REMEMBERED = "stars:last";

export function StarPicker({ locale, signedIn }: { locale: Locale; signedIn: boolean }) {
  const copy = starsCopy[locale];
  const [loaded, setLoaded] = useState<Loaded | "failed" | null>(null);
  const [taken, setTaken] = useState<Map<string, string> | null>(null);
  const [takenFailed, setTakenFailed] = useState(false);
  const [con, setCon] = useState("Ori");
  const [selected, setSelected] = useState<PoolStar | null>(null);
  const [search, setSearch] = useState("");
  const [searchMiss, setSearchMiss] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      fetch("/sky/data/star-pool.json").then((r) => r.json() as Promise<PoolFile>),
      fetch("/sky/data/constellations.json").then(
        (r) => r.json() as Promise<ConstellationFigure[]>,
      ),
    ])
      .then(([file, figures]) => {
        if (!live) return;
        const pool = decodePool(file);
        setLoaded({ pool, figures });
        const wanted =
          new URLSearchParams(window.location.search).get("star") ??
          window.location.hash.slice(1) ??
          "";
        let first = pool.byCode.get(wanted.toUpperCase());
        if (!first) {
          try {
            first = pool.byCode.get(window.sessionStorage.getItem(REMEMBERED) ?? "");
          } catch {
            first = undefined;
          }
        }
        if (first) {
          setCon(first.con);
          setSelected(first);
        }
      })
      .catch(() => live && setLoaded("failed"));
    apiRequest("/stars/taken", { schema: zListTakenStarsResponse })
      .then(
        (list) =>
          live &&
          setTaken(new Map(list.items.map((item) => [item.starCode, item.starName]))),
      )
      .catch(() => live && setTakenFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const takenCodes = useMemo(() => new Set(taken?.keys() ?? []), [taken]);
  const pool = loaded && loaded !== "failed" ? loaded.pool : null;
  const conName = (id: string) =>
    locale === "ka"
      ? (constellationKa[id] ?? pool?.names[id] ?? id)
      : (pool?.names[id] ?? id);
  const free = useMemo(
    () =>
      (pool?.byCon.get(con) ?? [])
        .filter((star) => !takenCodes.has(star.code))
        .sort((a, b) => a.mag - b.mag)
        .slice(0, 40),
    [pool, con, takenCodes],
  );

  function choose(star: PoolStar) {
    setSelected(star);
    setCon(star.con);
    setRefusal(null);
    try {
      window.sessionStorage.setItem(REMEMBERED, star.code);
    } catch {
      // Without storage the choice is simply not remembered.
    }
    window.history.replaceState(null, "", `#${star.code}`);
  }

  function find(event: React.FormEvent) {
    event.preventDefault();
    const code = search.trim().toUpperCase();
    const star = codePattern.test(code) ? pool?.byCode.get(code) : undefined;
    setSearchMiss(!star);
    if (star) choose(star);
  }

  function anyFree() {
    const list = (pool?.byCon.get(con) ?? []).filter(
      (star) => !takenCodes.has(star.code),
    );
    if (list.length) choose(list[Math.floor(Math.random() * list.length)]);
  }

  async function buy(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || phase !== "idle") return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => {
      const value = String(form.get(name) ?? "").trim();
      return value ? value : undefined;
    };
    setPhase("buying");
    setRefusal(null);
    try {
      const { starName, paymentIntent } = await apiRequest("/stars", {
        method: "POST",
        body: {
          starCode: selected.code,
          starName: text("starName") ?? "",
          dedicatedTo: text("dedicatedTo"),
          message: text("message"),
          occasionDate: text("occasionDate"),
          locale,
        },
        schema: zPurchaseStarNameResponse,
      });
      setPhase("redirecting");
      const checkout = paymentIntent.redirectUrl
        ? checkoutTarget(paymentIntent.redirectUrl, window.location.origin)
        : null;
      navigateWithFreshSession(checkout ?? `/${locale}/stars/${starName.id}`);
    } catch (error) {
      setPhase("idle");
      if (error instanceof ApiRequestError && error.status === 401) {
        navigateWithFreshSession(`/${locale}/sign-in`);
        return;
      }
      const status = error instanceof ApiRequestError ? error.status : 0;
      if (status === 409) {
        setTaken((current) => new Map(current ?? []).set(selected.code, ""));
      }
      setRefusal(
        status === 409
          ? "taken"
          : status === 503
            ? "notConfigured"
            : status === 422
              ? "invalid"
              : "failed",
      );
    }
  }

  if (loaded === "failed")
    return (
      <p className="stars-note" role="alert">
        {copy.sky.failed}
      </p>
    );

  const takenName = selected ? taken?.get(selected.code) : undefined;
  const isTaken = selected ? takenCodes.has(selected.code) : false;

  return (
    <div className="stars-picker">
      <div className="stars-stage">
        {pool && loaded ? (
          <StarSky
            con={con}
            figures={loaded.figures}
            label={copy.sky.label(conName(con))}
            onPick={choose}
            pool={pool}
            selected={selected}
            taken={takenCodes}
          />
        ) : (
          <p className="stars-note" aria-live="polite">
            {copy.sky.loading}
          </p>
        )}
        <p className="stars-hint">{copy.sky.hint}</p>
      </div>

      <div className="stars-side">
        <div className="stars-controls">
          <label className="stars-field">
            <span>{copy.sky.constellation}</span>
            <select
              className="input"
              value={con}
              onChange={(event) => setCon(event.target.value)}
              disabled={!pool}
            >
              {pool &&
                [...pool.byCon.keys()]
                  .sort((a, b) => conName(a).localeCompare(conName(b), locale))
                  .map((id) => (
                    <option key={id} value={id}>
                      {conName(id)}
                    </option>
                  ))}
            </select>
          </label>
          <label className="stars-field">
            <span>{copy.sky.list}</span>
            <select
              className="input"
              value={selected && selected.con === con ? selected.code : ""}
              onChange={(event) => {
                const star = pool?.byCode.get(event.target.value);
                if (star) choose(star);
              }}
              disabled={!pool}
            >
              <option value="" disabled>
                —
              </option>
              {free.map((star) => (
                <option key={star.code} value={star.code}>
                  {star.code} · {star.mag.toFixed(1)}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" variant="secondary" onClick={anyFree} disabled={!pool}>
            {copy.sky.random}
          </Button>
          <form className="stars-search" onSubmit={find} role="search">
            <label className="stars-field">
              <span>{copy.sky.search}</span>
              <input
                className="input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={copy.sky.searchHint}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            {searchMiss && <p className="stars-note">{copy.sky.notFound}</p>}
          </form>
          {takenFailed && <p className="stars-note">{copy.sky.takenUnknown}</p>}
        </div>

        <section
          className="stars-chosen plate"
          aria-live="polite"
          aria-label={copy.form.legend}
        >
          {!selected ? (
            <p className="stars-note">{copy.star.none}</p>
          ) : (
            <>
              <dl className="stars-facts">
                <div>
                  <dt>{copy.star.code}</dt>
                  <dd className="data" data-star-code="">
                    {selected.code}
                  </dd>
                </div>
                <div>
                  <dt>{copy.star.constellation}</dt>
                  <dd>{conName(selected.con)}</dd>
                </div>
                <div>
                  <dt>{copy.star.magnitude}</dt>
                  <dd>
                    {copy.star.magnitudeValue(selected.mag)}
                    {selected.mag < BRIGHT_MAG ? ` · ${copy.star.eye}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>{copy.star.coords}</dt>
                  <dd className="data">{formatCoords(selected.ra, selected.dec)}</dd>
                </div>
                {!isTaken && (
                  <div>
                    <dt>{copy.star.price}</dt>
                    <dd className="stars-price" data-star-price="">
                      {formatPrice(starPriceMinor(selected.mag), "GEL", locale)}
                    </dd>
                  </div>
                )}
              </dl>
              {refusal && (
                <p className="stars-note" role="alert">
                  {copy.refused[refusal]}
                </p>
              )}
              {isTaken ? (
                <p className="stars-note" data-star-taken="">
                  {copy.star.taken}
                  {takenName ? ` ${copy.star.takenAs(takenName)}` : ""}
                </p>
              ) : !signedIn ? (
                <ButtonLink href={`/${locale}/sign-in`} size="large">
                  {copy.form.signIn}
                </ButtonLink>
              ) : (
                <form className="stars-form" onSubmit={buy}>
                  <label className="stars-field">
                    <span>{copy.form.name}</span>
                    <input className="input" name="starName" required maxLength={80} />
                    <small>{copy.form.nameHint}</small>
                  </label>
                  <label className="stars-field">
                    <span>{copy.form.dedicated}</span>
                    <input className="input" name="dedicatedTo" maxLength={120} />
                  </label>
                  <label className="stars-field">
                    <span>{copy.form.message}</span>
                    <textarea
                      className="textarea"
                      name="message"
                      maxLength={400}
                      rows={3}
                    />
                    <small>{copy.form.messageHint}</small>
                  </label>
                  <label className="stars-field">
                    <span>{copy.form.date}</span>
                    <input className="input" name="occasionDate" type="date" />
                  </label>
                  <Button type="submit" size="large" disabled={phase !== "idle"}>
                    {phase === "buying"
                      ? copy.form.buying
                      : phase === "redirecting"
                        ? copy.form.redirecting
                        : copy.form.buy}
                  </Button>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
