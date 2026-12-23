/**
 * Camp Games offline preparation (#804, epic #801; depends on #802, #803).
 *
 * While the book is prepared online, this names what a child needs to start a
 * game never launched before with no signal: each available game's lazy code
 * and the artwork the catalog (#802) can deal. It is pure planning; the
 * service worker's caches do the keeping (sw/warm.ts `warm` fetches through
 * the worker, which saves fingerprinted files under its existing budgets,
 * sw/policy.ts `SW_FILES_BUDGET_BYTES`).
 *
 * Rules:
 *   - Required: lazy code of available games first (deduped), then the art of
 *     the catalog's creatures, settings, friends, camp pieces, pictures and
 *     buddy. Characters' art, items, unavailable games' code and campaign art
 *     are never required: a whole campaign is never downloaded.
 *   - Journal urls are never required and never evictable, so the ordinary
 *     book opens under storage pressure.
 *   - Ready only when every required url is cached, and only for the
 *     household it was prepared for.
 *   - Preparing never throws on an interruption; it reports what is missing.
 */

import type { CampGameCatalog, CampGameEntry } from "./camp-game-catalog";

export type OfflinePrepReason = "ready" | "needs-download" | "over-budget" | "household-changed" | "no-games";

export interface OfflinePrepInput {
  catalog: Partial<CampGameCatalog> | null | undefined;
  availableGameIds: readonly string[];
  gameCode: Partial<Record<string, string[]>>;
  cachedUrls?: Iterable<string>;
  /** Bytes per url; a url with no size counts as 0. */
  sizes?: Readonly<Record<string, number>>;
  /** Most bytes the required set may take, cached ones included. Missing: unlimited. */
  budgetBytes?: number;
  householdId: string;
  /** The household the cached set was last prepared for. */
  preparedFor?: string | null;
  journalUrls?: Iterable<string>;
}

export interface OfflinePrepPlan {
  ready: boolean;
  fingerprint: string;
  requiredUrls: string[];
  toFetch: string[];
  missingAfterBudget: string[];
  evictCandidates: string[];
  /** Bytes of `toFetch`. */
  totalBytes: number;
  reason: OfflinePrepReason;
}

export interface OfflineReadiness {
  ready: boolean;
  missing: string[];
  /** Some but not all required urls are cached: an evicted image or an interrupted preparation. */
  partial: boolean;
  reason: OfflinePrepReason;
}

export interface PrepareResult {
  ready: boolean;
  fetched: string[];
  missing: string[];
  reason: OfflinePrepReason | "interrupted";
  fingerprint: string;
}

const entryArt = (entry: CampGameEntry | null | undefined): string | null =>
  entry && typeof entry.art === "string" && entry.art.length > 0 ? entry.art : null;

/** The urls the games need offline, code first, deduped, journal urls left out. */
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  const journal = new Set(input.journalUrls ?? []);
  const out = new Set<string>();
  const add = (url: string | null | undefined): void => {
    if (typeof url === "string" && url.length > 0 && !journal.has(url)) out.add(url);
  };
  for (const id of input.availableGameIds) for (const url of input.gameCode[id] ?? []) add(url);
  if (input.availableGameIds.length === 0) return [];
  const catalog = input.catalog ?? {};
  const groups: (readonly (CampGameEntry | null | undefined)[])[] = [
    catalog.creatures ?? [],
    catalog.settings ?? [],
    catalog.friends ?? [],
    catalog.campPieces ?? [],
    catalog.pictures ?? [],
    [catalog.buddy],
  ];
  for (const group of groups) for (const entry of group) add(entryArt(entry));
  return [...out];
}

/** Deterministic for a household and its required set (order does not matter). */
function fingerprintOf(householdId: string, required: readonly string[]): string {
  const text = [householdId, ...[...required].sort()].join("\n");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const required = new Set(requiredUrls);
  const cached = new Set(input.cachedUrls ?? []);
  const journal = new Set(input.journalUrls ?? []);
  const sizes = input.sizes ?? {};
  const size = (url: string): number => Math.max(0, sizes[url] ?? 0);
  const budget = input.budgetBytes;

  let used = requiredUrls.filter((u) => cached.has(u)).reduce((sum, u) => sum + size(u), 0);
  const toFetch: string[] = [];
  const missingAfterBudget: string[] = [];
  let totalBytes = 0;
  let over = false;
  for (const url of requiredUrls) {
    if (cached.has(url)) continue;
    // Strict order: once something does not fit, nothing after it is taken, so code is never
    // displaced by a picture.
    if (!over && (budget === undefined || used + size(url) <= budget)) {
      toFetch.push(url);
      used += size(url);
      totalBytes += size(url);
    } else {
      over = true;
      missingAfterBudget.push(url);
    }
  }
  const evictCandidates = [...cached].filter((url) => !required.has(url) && !journal.has(url));

  const stale = input.preparedFor !== undefined && input.preparedFor !== null && input.preparedFor !== input.householdId;
  const complete = requiredUrls.length > 0 && requiredUrls.every((u) => cached.has(u));
  let reason: OfflinePrepReason;
  if (requiredUrls.length === 0) reason = "no-games";
  else if (stale) reason = "household-changed";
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

/** What the picker may advertise: ready only when every required url is cached. */
export function assessOfflineReadiness(input: OfflinePrepInput): OfflineReadiness {
  const plan = planOfflinePrep(input);
  const cached = new Set(input.cachedUrls ?? []);
  const missing = plan.requiredUrls.filter((u) => !cached.has(u));
  return {
    ready: plan.ready,
    missing,
    partial: missing.length > 0 && missing.length < plan.requiredUrls.length,
    reason: plan.reason,
  };
}

/**
 * Fetch only what is missing, through `fetchUrl` (which should go through the
 * service worker so it keeps the file). A failed fetch, a refusal (`false` or
 * a response that is not ok) or a throw stops the run as "interrupted"; what
 * did arrive stays counted, so the next run fetches only the rest.
 */
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  { fetchUrl }: { fetchUrl: (url: string) => Promise<unknown> },
): Promise<PrepareResult> {
  const plan = planOfflinePrep(input);
  const cached = new Set(input.cachedUrls ?? []);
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
      cached.add(url);
    } catch {
      interrupted = true;
      break;
    }
  }
  const after = planOfflinePrep({ ...input, cachedUrls: cached });
  const missing = after.requiredUrls.filter((u) => !cached.has(u));
  return {
    ready: after.ready,
    fetched,
    missing,
    reason: interrupted ? "interrupted" : after.reason,
    fingerprint: plan.fingerprint,
  };
}
