import "server-only";

import type { StarName } from "@darkview/contracts";
import { zListMyStarNamesResponse } from "@darkview/contracts/zod";

import { PlatformError, platformRequest } from "@/lib/platform/client";

export type StarsResult =
  { kind: "ok"; items: StarName[] } | { kind: "signed-out" } | { kind: "unreachable" };

/** ADR-114: the signed-in buyer's named stars, newest first. */
export async function readMyStars(): Promise<StarsResult> {
  try {
    const list = zListMyStarNamesResponse.parse(await platformRequest<unknown>("/stars"));
    return { kind: "ok", items: list.items };
  } catch (error) {
    if (error instanceof PlatformError && error.status === 401)
      return { kind: "signed-out" };
    return { kind: "unreachable" };
  }
}
