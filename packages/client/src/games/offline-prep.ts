/**
 * Offline preparation for Camp Games (#804, epic #801).
 *
 * Extends the installed app's existing caches (sw/policy.ts, sw/warm.ts) so a
 * child can start a game they have never launched before while offline. The
 * plan reuses the same storage limits and the same fingerprinted file cache
 * the adventure book already warms; nothing here downloads a campaign.
 *
 * Four pure exports, so the whole decision can be tested without a worker:
 *
 *   - `requiredOfflineUrls(input)`: what a playable offline game set needs —
 *     the lazy code of every available game first, then the eligible catalog
 *     art (creatures, settings, friends, camp pieces, pictures, buddy).
 *     Journal urls and an unavailable game's code or campaign art are never
 *     required.
 *   - `planOfflinePrep(input)`: the preparation plan — what to fetch, what
 *     would not fit the budget, what may be evicted to make room, and why.
 *   - `assessOfflineReadiness(input)`: whether the games are playable offline
 *     right now, with the exact missing urls. `partial` means some but not
 *     all required urls are cached (an evicted image, an interrupted prep).
 *   - `prepareOfflineGames(input, { fetchUrl })`: fetches only the missing
 *     urls through the injected fetcher (the page's `warm`, so the worker
 *     keeps them). Never throws on interruption; reports what it got.
 *
 * Readiness is only advertised when the full required set is cached: a game
 * that would blank-screen on a missing picture is not ready. A prep recorded
 * for a different household (`preparedFor` ≠ `householdId`) is not ready —
 * the book was reset or the phone changed households, and the old fingerprint
 * names another family's pictures.
 *
 * Nothing here writes to a cache itself: fetching goes through the injected
 * `fetchUrl`, and the service worker keeps what passes through it, exactly as
 * it keeps the book's art (sw/warm.ts).
 */

import type { CampGameCatalog } from "./camp-game-catalog";

/** The input every function here reads. */
export interface OfflinePrepInput {
  /** The spoiler-safe catalog (#802): eligibility comes from the saved book alone. */
  catalog: CampGameCatalog;
  /** Games that can be played with this catalog (finished and fed by it). */
  availableGameIds: readonly string[];
  /** Lazy code urls per game id: what starting that game imports. */
  gameCode: Partial<Record<string, readonly string[]>>;
  /** Urls already in the phone's caches. Missing: nothing is cached. */
  cachedUrls?: readonly string[];
  /** Byte size per url, for the budget. Missing size counts as zero. */
  sizes?: Readonly<Record<string, number>>;
  /** The most the required set may take. Missing: no budget limit. */
  budgetBytes?: number;
  /** The household this phone plays in now. */
  householdId: string;
  /** The household the last preparation was recorded for, when one was. */
  preparedFor?: string | null;
  /** The adventure book's own urls: kept under storage pressure, never evicted for games. */
  journalUrls?: readonly string[];
}

/** Why a plan or a readiness assessment says what it says. */
export type OfflinePrepReason =
  | "ready"
  | "needs-download"
  | "over-budget"
  | "household-changed"
  | "no-games"
  | "partial"
  | "interrupted";

/** The preparation plan: what to fetch, what fits, what may go. */
export interface OfflinePrepPlan {
  /** True only when every required url is already cached. */
  ready: boolean;
  /** Deterministic per household + required set: the same inputs, the same fingerprint. */
  fingerprint: string;
  /** Every required url, code first then art, deduped. */
  requiredUrls: string[];
  /** Required urls not yet cached, in required order. */
  toFetch: string[];
  /** Required urls that would not fit the budget (code first is kept; the rest land here). */
  missingAfterBudget: string[];
  /** Cached urls that are neither required nor the journal's: safe to evict for room. */
  evictCandidates: string[];
  /** Bytes the required set takes, from `sizes`. */
  totalBytes: number;
  reason: OfflinePrepReason;
}

/** Whether the games are playable offline right now. */
export interface OfflineReadiness {
  ready: boolean;
  /** The exact required urls not cached. */
  missing: string[];
  reason: OfflinePrepReason;
}

/** What one preparation run reports. */
export interface OfflinePrepResult {
  ready: boolean;
  /** Urls this run fetched successfully. */
  fetched: string[];
  /** Required urls still not cached after the run. */
  missing: string[];
  reason: OfflinePrepReason;
  fingerprint: string;
}

/** The catalog pools whose art a game may show, in required order. */
const ART_POOLS = ["creatures", "settings", "friends", "campPieces", "pictures"] as const;

/**
 * Every url a playable offline game set needs, deduped, code first:
 * the lazy code of each available game (a game that cannot be played needs
 * nothing), then the art of the catalog's eligible entries. Journal urls are
 * never required (the book warms its own), and so is no unavailable game's
 * code or campaign art (downloading a campaign is out of scope, #801).
 */
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  // No available games: nothing to play, so nothing to prepare. The art is
  // only required FOR a game that would show it.
  if (input.availableGameIds.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (url: string | null | undefined): void => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push(url);
  };
  for (const gameId of input.availableGameIds) {
    for (const url of input.gameCode[gameId] ?? []) add(url);
  }
  const catalog = input.catalog;
  for (const pool of ART_POOLS) {
    for (const entry of catalog[pool] ?? []) add(entry.art);
  }
  if (catalog.buddy) add(catalog.buddy.art);
  return out;
}

/** A small stable hash, the same FNV-1a the world code uses for ids. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * The fingerprint of a household's required set: deterministic per
 * household + urls, so a prep recorded under it is recognised again and a
 * changed set (a new find, a new game) is not.
 */
export function offlinePrepFingerprint(householdId: string, requiredUrls: readonly string[]): string {
  return hash(`${householdId}|${requiredUrls.join("|")}`).toString(36);
}

/** The plan for preparing the games offline, without fetching anything. */
export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const fingerprint = offlinePrepFingerprint(input.householdId, requiredUrls);
  const cached = new Set(input.cachedUrls ?? []);
  const journal = new Set(input.journalUrls ?? []);
  const sizes = input.sizes ?? {};
  const budget = input.budgetBytes;

  const totalBytes = requiredUrls.reduce((sum, url) => sum + (sizes[url] ?? 0), 0);
  const toFetch = requiredUrls.filter((url) => !cached.has(url));

  // Over budget: the code is kept first (a game without its code cannot
  // start at all), then art in required order; the remainder is named, and
  // the plan is never ready.
  let missingAfterBudget: string[] = [];
  if (budget !== undefined && totalBytes > budget) {
    let room = budget;
    const kept = new Set<string>();
    for (const url of requiredUrls) {
      const size = sizes[url] ?? 0;
      if (size <= room) {
        room -= size;
        kept.add(url);
      }
    }
    missingAfterBudget = requiredUrls.filter((url) => !kept.has(url));
  }

  // What may be evicted for room: cached, but neither required nor the
  // journal's. The book survives storage pressure (#801).
  const required = new Set(requiredUrls);
  const evictCandidates = [...cached].filter((url) => !required.has(url) && !journal.has(url));

  let reason: OfflinePrepReason;
  let ready = false;
  if (input.availableGameIds.length === 0) {
    reason = "no-games";
  } else if (input.preparedFor != null && input.preparedFor !== input.householdId) {
    reason = "household-changed";
  } else if (missingAfterBudget.length > 0) {
    reason = "over-budget";
  } else if (toFetch.length === 0) {
    reason = "ready";
    ready = true;
  } else {
    reason = "needs-download";
  }

  return { ready, fingerprint, requiredUrls, toFetch, missingAfterBudget, evictCandidates, totalBytes, reason };
}

/**
 * Whether the games are playable offline right now. Ready only when every
 * required url is cached; `partial` when some but not all are (an evicted
 * image, an interrupted prep) — the missing list is exact either way, so the
 * caller can say what to fetch when the signal returns, and never advertises
 * a game that would blank-screen.
 */
export function assessOfflineReadiness(input: OfflinePrepInput): OfflineReadiness {
  const plan = planOfflinePrep(input);
  if (plan.reason === "no-games" || plan.reason === "household-changed" || plan.reason === "over-budget") {
    return { ready: false, missing: plan.toFetch, reason: plan.reason };
  }
  const missing = plan.toFetch;
  if (missing.length === 0) return { ready: true, missing: [], reason: "ready" };
  const cachedCount = plan.requiredUrls.length - missing.length;
  return {
    ready: false,
    missing,
    reason: cachedCount > 0 ? "partial" : "needs-download",
  };
}

/**
 * Fetch the missing urls through the injected fetcher — the page's `warm`,
 * so the service worker keeps them in the same fingerprinted cache the book
 * uses. Only urls not already cached are fetched; an unavailable game's code
 * and campaign art are never touched. Interruption (a failed fetch, a lost
 * signal) never throws: the run reports what it got and what is still
 * missing, and a later run carries on from there. Ready only after the full
 * required set is cached.
 */
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  { fetchUrl }: { fetchUrl: (url: string) => Promise<unknown> },
): Promise<OfflinePrepResult> {
  const plan = planOfflinePrep(input);
  const fingerprint = plan.fingerprint;

  if (plan.reason === "no-games" || plan.reason === "household-changed" || plan.reason === "over-budget") {
    return { ready: false, fetched: [], missing: plan.toFetch, reason: plan.reason, fingerprint };
  }

  const cached = new Set(input.cachedUrls ?? []);
  const fetched: string[] = [];
  let interrupted = false;
  for (const url of plan.toFetch) {
    try {
      await fetchUrl(url);
      cached.add(url);
      fetched.push(url);
    } catch {
      interrupted = true;
      break;
    }
  }

  const missing = plan.requiredUrls.filter((url) => !cached.has(url));
  if (missing.length === 0) {
    return { ready: true, fetched, missing: [], reason: "ready", fingerprint };
  }
  return {
    ready: false,
    fetched,
    missing,
    reason: interrupted ? "interrupted" : "needs-download",
    fingerprint,
  };
}
