/**
 * Camp Games offline preparation (#804, epic #801).
 *
 * Pure planning over what online book preparation should keep so a child can
 * start a game they have never launched while offline: each available game's
 * lazy code, then the art the spoiler-safe catalog (#802) lets a game draw.
 * Nothing here reads a cache or the network on its own: the caller says what
 * is cached (`cachedUrls`) and supplies `fetchUrl`; the service worker keeps
 * whatever passes through it (sw/warm.ts), under its existing image limit and
 * files budget. Journal urls are never required and never offered for
 * eviction, so the book itself still opens under storage pressure. Campaign
 * art and the code of games the household cannot play yet are never fetched.
 */

import type { CampGameId } from "./game-picker";

export interface OfflineCatalogEntry {
  id?: string;
  art?: string | null;
}

/** The parts of the #802 catalog that can be required offline. */
export interface OfflineCatalog {
  creatures?: readonly OfflineCatalogEntry[];
  settings?: readonly OfflineCatalogEntry[];
  friends?: readonly OfflineCatalogEntry[];
  campPieces?: readonly OfflineCatalogEntry[];
  pictures?: readonly OfflineCatalogEntry[];
  buddy?: OfflineCatalogEntry | null;
}

export interface OfflinePrepInput {
  catalog: OfflineCatalog;
  availableGameIds: readonly string[];
  /** Lazy code urls per game; only available games' code is required. */
  gameCode: Partial<Record<CampGameId | string, readonly string[]>>;
  /** Urls known to be in the cache now. */
  cachedUrls?: readonly string[];
  /** Bytes per url; an unknown size counts as 0. */
  sizes?: Readonly<Record<string, number>>;
  /** Most bytes the required set may take; absent means no limit. */
  budgetBytes?: number;
  householdId: string;
  /** The household the cache was last prepared for. */
  preparedFor?: string | null;
  /** Urls the journal needs offline: never required, never evicted. */
  journalUrls?: readonly string[];
}

export type OfflinePrepReason = "ready" | "needs-download" | "over-budget" | "household-changed" | "no-games";

export interface OfflinePrepPlan {
  ready: boolean;
  fingerprint: string;
  requiredUrls: string[];
  toFetch: string[];
  missingAfterBudget: string[];
  evictCandidates: string[];
  totalBytes: number;
  reason: OfflinePrepReason;
}

export interface OfflineReadiness {
  ready: boolean;
  missing: string[];
  /** Some, not all, of the required urls are cached (an evicted image, an interrupted download). */
  partial: boolean;
  reason: OfflinePrepReason;
}

export type FetchOfflineUrl = (url: string) => Promise<unknown>;

export interface OfflinePrepResult {
  ready: boolean;
  fetched: string[];
  missing: string[];
  reason: OfflinePrepReason | "interrupted";
  fingerprint: string;
}

const isUrl = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Deduped lazy code for available games first, then eligible catalog art. */
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  const journal = new Set(input.journalUrls ?? []);
  const out = new Set<string>();
  const add = (url: unknown): void => {
    if (isUrl(url) && !journal.has(url)) out.add(url);
  };
  for (const id of input.availableGameIds) for (const url of input.gameCode[id] ?? []) add(url);
  const c = input.catalog ?? {};
  for (const list of [c.creatures, c.settings, c.friends, c.campPieces, c.pictures]) {
    for (const entry of list ?? []) add(entry?.art);
  }
  add(c.buddy?.art);
  return [...out];
}

/** FNV-1a over the household and the sorted required set: same inputs, same text. */
function fingerprintOf(householdId: string, required: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (const char of [householdId, ...[...required].sort()].join("\n")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const cached = new Set(input.cachedUrls ?? []);
  const required = new Set(requiredUrls);
  const journal = new Set(input.journalUrls ?? []);
  const size = (url: string): number => {
    const n = input.sizes?.[url];
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
  };
  const totalBytes = requiredUrls.reduce((sum, url) => sum + size(url), 0);

  // In priority order (code first); a url that does not fit the budget waits.
  const budget = input.budgetBytes;
  let used = 0;
  const toFetch: string[] = [];
  const missingAfterBudget: string[] = [];
  for (const url of requiredUrls) {
    const bytes = size(url);
    const fits = budget === undefined || used + bytes <= budget;
    if (fits) used += bytes;
    if (cached.has(url)) continue;
    (fits ? toFetch : missingAfterBudget).push(url);
  }

  const evictCandidates = [...cached].filter((url) => !required.has(url) && !journal.has(url)).sort();
  const complete = toFetch.length === 0 && missingAfterBudget.length === 0;
  const changed = isUrl(input.preparedFor) && input.preparedFor !== input.householdId;

  let reason: OfflinePrepReason;
  if (requiredUrls.length === 0) reason = "no-games";
  else if (changed) reason = "household-changed";
  else if (missingAfterBudget.length > 0) reason = "over-budget";
  else if (!complete) reason = "needs-download";
  else reason = "ready";

  return {
    ready: reason === "ready",
    fingerprint: fingerprintOf(input.householdId, requiredUrls),
    requiredUrls,
    toFetch,
    missingAfterBudget,
    evictCandidates,
    totalBytes,
    reason,
  };
}

/** Whether the games are playable offline now; `missing` is exactly what is not cached. */
export function assessOfflineReadiness(input: OfflinePrepInput): OfflineReadiness {
  const plan = planOfflinePrep(input);
  const cached = new Set(input.cachedUrls ?? []);
  const missing = plan.requiredUrls.filter((url) => !cached.has(url));
  return {
    ready: plan.ready,
    missing,
    partial: missing.length > 0 && missing.length < plan.requiredUrls.length,
    reason: plan.reason,
  };
}

/**
 * Fetch only what is missing, in priority order. A failed fetch (rejected, or
 * `false` / a not-ok response) stops the run and is reported, never thrown.
 * Ready only once the whole required set is cached.
 */
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  { fetchUrl }: { fetchUrl: FetchOfflineUrl },
): Promise<OfflinePrepResult> {
  const plan = planOfflinePrep(input);
  const fetched: string[] = [];
  let interrupted = false;
  for (const url of plan.toFetch) {
    try {
      const answer = await fetchUrl(url);
      if (answer === false || (typeof answer === "object" && answer !== null && (answer as { ok?: unknown }).ok === false)) {
        interrupted = true;
        break;
      }
      fetched.push(url);
    } catch {
      interrupted = true;
      break;
    }
  }
  const got = new Set(fetched);
  const missing = [...plan.toFetch.filter((url) => !got.has(url)), ...plan.missingAfterBudget];
  const done = new Set(fetched);
  const stillMissing = plan.requiredUrls.filter((url) => missing.includes(url) && !done.has(url));
  let reason: OfflinePrepResult["reason"];
  if (interrupted) reason = "interrupted";
  else if (plan.requiredUrls.length === 0) reason = "no-games";
  else if (plan.missingAfterBudget.length > 0) reason = "over-budget";
  else reason = "ready";
  return {
    ready: reason === "ready",
    fetched,
    missing: stillMissing,
    reason,
    fingerprint: plan.fingerprint,
  };
}
