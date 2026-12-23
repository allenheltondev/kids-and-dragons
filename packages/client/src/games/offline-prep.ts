/**
 * Offline preparation for Camp Games (#804, epic #801; catalog #802, shell #803).
 *
 * A child can start a game she has never launched before while offline, once
 * the book has been opened with a signal. This module is the pure planning
 * half of that: given the spoiler-safe catalog, which games are available,
 * the lazy code each game loads, and what the phone's cache already holds, it
 * says what must be kept, what is missing, and whether the games are playable
 * offline right now. The fetching half (`prepareOfflineGames`) takes the
 * fetch as an injected seam, so the service-worker wiring stays outside this
 * file and an interrupted download is a result, never a thrown error.
 *
 * The rules, from the issue's interface contract:
 *
 *   - Required urls are the deduped lazy code of the *available* games
 *     first, then the eligible catalog art (creatures, settings, friends,
 *     camp pieces, pictures, buddy). Journal urls, code of games that are
 *     not available, and campaign art are never required: a phone never
 *     downloads an entire campaign for a game.
 *   - A plan is ready only when every required url is already cached. Over
 *     budget, code is prioritized and the remainder is named in
 *     `missingAfterBudget`; an over-budget plan is never ready.
 *   - `evictCandidates` are the cached urls that are neither required nor
 *     journal urls: the journal survives storage pressure, so its urls are
 *     never offered up to make room.
 *   - A cache prepared for a different household (`preparedFor` ≠
 *     `householdId`) is not ready: `household-changed`. This respects the
 *     existing book reset and household changes — a new household's book
 *     prepares its own games rather than trusting another household's cache.
 *   - Readiness adds `partial` when some but not all required urls are
 *     cached — an evicted image or an interrupted preparation — with the
 *     exact missing list, so the picker can offer a recovery online instead
 *     of a blank screen.
 *   - The fingerprint is deterministic per household and required set, so a
 *     prepared marker can be compared across loads without re-deriving it.
 *
 * Nothing here writes to the cache or the network: planning is pure, and
 * `prepareOfflineGames` fetches only through the caller's `fetchUrl`.
 */

/** One catalog entry, as far as offline preparation reads it: its picture. */
export interface OfflinePrepCatalogEntry {
  id?: string;
  name?: string;
  art?: string | null;
}

/**
 * The catalog pools offline preparation draws art from, in the #802 shape
 * (`CampGameCatalog`) or the #803 picker's subset (`GameCatalog`): every
 * pool is optional, and a missing pool names nothing.
 */
export interface OfflinePrepCatalog {
  creatures?: OfflinePrepCatalogEntry[];
  settings?: OfflinePrepCatalogEntry[];
  friends?: OfflinePrepCatalogEntry[];
  campPieces?: OfflinePrepCatalogEntry[];
  pictures?: OfflinePrepCatalogEntry[];
  buddy?: OfflinePrepCatalogEntry | null;
}

/** What every function here reads. */
export interface OfflinePrepInput {
  /** The spoiler-safe catalog (#802 shape): only what the household has met, owned or carries. */
  catalog: OfflinePrepCatalog;
  /** Games that can be played with this catalog; only their code is required. */
  availableGameIds: string[];
  /** gameId → the urls of the lazy code chunks the game loads. */
  gameCode: Partial<Record<string, string[]>>;
  /** Urls the phone's cache already holds. */
  cachedUrls?: string[];
  /** url → bytes, where known; unknown sizes count as 0 for the budget. */
  sizes?: Record<string, number>;
  /** The storage limit to prepare within (the existing files budget, `swBudgetFor`). */
  budgetBytes?: number;
  /** The household the book belongs to now. */
  householdId: string;
  /** The household the cache was last prepared for, when one is recorded. */
  preparedFor?: string;
  /** The journal's own urls: never required, never eviction candidates. */
  journalUrls?: string[];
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

/** The plan for one book preparation. */
export interface OfflinePrepPlan {
  ready: boolean;
  fingerprint: string;
  requiredUrls: string[];
  /** Required urls not yet cached, in priority order (code first, then art). */
  toFetch: string[];
  /** Required urls that do not fit the budget; empty unless over budget. */
  missingAfterBudget: string[];
  /** Cached urls that are neither required nor journal urls. */
  evictCandidates: string[];
  /** Bytes the whole required set takes, from `sizes` (unknown: 0). */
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

/** How one preparation run ended. */
export interface OfflinePrepResult {
  ready: boolean;
  /** Urls this run fetched successfully. */
  fetched: string[];
  /** Required urls still not cached after the run. */
  missing: string[];
  reason: OfflinePrepReason;
  fingerprint: string;
}

/** The fetch seam `prepareOfflineGames` uses: resolves on success, rejects (or resolves `false`) on failure. */
export type OfflineFetchUrl = (url: string) => Promise<unknown>;

/** The catalog pools that carry eligible art, in the order their art is listed. */
const ART_POOLS = ["creatures", "settings", "friends", "campPieces", "pictures"] as const;

function artOf(entry: OfflinePrepCatalogEntry | null | undefined): string | null {
  const art = entry?.art;
  return typeof art === "string" && art.length > 0 ? art : null;
}

/**
 * The urls a game session needs offline, in priority order: the deduped lazy
 * code of the available games first (in `availableGameIds` order), then the
 * eligible catalog art. Journal urls, unavailable games' code and campaign
 * art are never required.
 */
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  const add = (url: string | null): void => {
    if (url === null || seen.has(url)) return;
    seen.add(url);
    urls.push(url);
  };
  for (const gameId of input.availableGameIds) {
    for (const url of input.gameCode[gameId] ?? []) add(url);
  }
  const catalog = input.catalog ?? {};
  for (const pool of ART_POOLS) {
    for (const entry of catalog[pool] ?? []) add(artOf(entry));
  }
  add(artOf(catalog.buddy));
  return urls;
}

/**
 * A deterministic fingerprint of the household and its required set: the same
 * household with the same required urls always gets the same fingerprint,
 * whatever order the urls were listed in, and a different household or set
 * gets a different one. FNV-1a over the sorted urls, so the fingerprint names
 * the set rather than its listing order.
 */
export function offlinePrepFingerprint(householdId: string, requiredUrls: readonly string[]): string {
  const source = `${householdId}\n${[...requiredUrls].sort().join("\n")}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i += 1) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function sizeOf(sizes: Record<string, number> | undefined, url: string): number {
  const bytes = sizes?.[url];
  return typeof bytes === "number" && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
}

/**
 * The plan for preparing the games offline during an online book read.
 *
 * Reasons, in the order they are decided: `no-games` (nothing available to
 * prepare), `household-changed` (the cache was prepared for another
 * household), `over-budget` (the required set does not fit the storage
 * limit — code is prioritized and the remainder named in
 * `missingAfterBudget`, and the plan is never ready), `ready` (every
 * required url is already cached) and `needs-download` (some are missing and
 * they fit).
 */
export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const fingerprint = offlinePrepFingerprint(input.householdId, requiredUrls);
  const cached = new Set(input.cachedUrls ?? []);
  const journal = new Set(input.journalUrls ?? []);
  const required = new Set(requiredUrls);
  const evictCandidates = (input.cachedUrls ?? []).filter((url) => !required.has(url) && !journal.has(url));
  const totalBytes = requiredUrls.reduce((sum, url) => sum + sizeOf(input.sizes, url), 0);

  const base = { fingerprint, requiredUrls, evictCandidates, totalBytes };

  if (input.availableGameIds.length === 0) {
    return { ...base, ready: false, toFetch: [], missingAfterBudget: [], reason: "no-games" };
  }
  if (input.preparedFor !== undefined && input.preparedFor !== input.householdId) {
    return { ...base, ready: false, toFetch: [], missingAfterBudget: [], reason: "household-changed" };
  }

  // Over budget: walk the required urls in priority order (code first) and
  // keep what fits; the remainder is named, and the plan is never ready.
  if (input.budgetBytes !== undefined && totalBytes > input.budgetBytes) {
    let spent = 0;
    const fits: string[] = [];
    const missingAfterBudget: string[] = [];
    for (const url of requiredUrls) {
      const bytes = sizeOf(input.sizes, url);
      if (spent + bytes <= input.budgetBytes) {
        spent += bytes;
        fits.push(url);
      } else {
        missingAfterBudget.push(url);
      }
    }
    return {
      ...base,
      ready: false,
      toFetch: fits.filter((url) => !cached.has(url)),
      missingAfterBudget,
      reason: "over-budget",
    };
  }

  const toFetch = requiredUrls.filter((url) => !cached.has(url));
  if (toFetch.length === 0) {
    return { ...base, ready: true, toFetch: [], missingAfterBudget: [], reason: "ready" };
  }
  return { ...base, ready: false, toFetch, missingAfterBudget: [], reason: "needs-download" };
}

/**
 * Whether the available games are playable offline right now — the answer the
 * picker advertises. Ready only when every required url is cached; `partial`
 * when some but not all are (an evicted image or an interrupted preparation),
 * with the exact missing list so a recovery online can fetch just those.
 */
export function assessOfflineReadiness(input: OfflinePrepInput): OfflineReadiness {
  const requiredUrls = requiredOfflineUrls(input);
  const cached = new Set(input.cachedUrls ?? []);
  const missing = requiredUrls.filter((url) => !cached.has(url));

  if (input.availableGameIds.length === 0) {
    return { ready: false, missing, reason: "no-games" };
  }
  if (input.preparedFor !== undefined && input.preparedFor !== input.householdId) {
    return { ready: false, missing, reason: "household-changed" };
  }
  if (missing.length === 0) {
    return { ready: true, missing: [], reason: "ready" };
  }
  const cachedCount = requiredUrls.length - missing.length;
  return {
    ready: false,
    missing,
    reason: cachedCount > 0 ? "partial" : "needs-download",
  };
}

/**
 * Fetch the missing required urls through the caller's `fetchUrl`, in
 * priority order (code first), and report what happened. Only missing urls
 * are fetched; an url the cache already holds is never downloaded twice.
 *
 * Never throws: an interrupted download (a rejected fetch, or one that
 * answers `false`) stops the run and returns `reason: "interrupted"` with
 * what was fetched and what is still missing, so the caller can offer a
 * recovery online instead of a blank screen. Ready only after the full
 * required set is cached. When the plan cannot proceed at all (`no-games`,
 * `household-changed`), nothing is fetched and that reason is returned; over
 * budget, only what fits is fetched and the rest stays missing.
 */
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  { fetchUrl }: { fetchUrl: OfflineFetchUrl },
): Promise<OfflinePrepResult> {
  const plan = planOfflinePrep(input);
  const cached = new Set(input.cachedUrls ?? []);

  if (plan.reason === "no-games" || plan.reason === "household-changed") {
    return {
      ready: false,
      fetched: [],
      missing: plan.requiredUrls.filter((url) => !cached.has(url)),
      reason: plan.reason,
      fingerprint: plan.fingerprint,
    };
  }

  const fetched: string[] = [];
  for (const url of plan.toFetch) {
    try {
      const result = await fetchUrl(url);
      if (result === false) throw new Error(`fetch refused: ${url}`);
      fetched.push(url);
      cached.add(url);
    } catch {
      return {
        ready: false,
        fetched,
        missing: plan.requiredUrls.filter((u) => !cached.has(u)),
        reason: "interrupted",
        fingerprint: plan.fingerprint,
      };
    }
  }

  const missing = plan.requiredUrls.filter((url) => !cached.has(url));
  const ready = missing.length === 0;
  return {
    ready,
    fetched,
    missing,
    reason: ready ? "ready" : plan.reason === "over-budget" ? "over-budget" : "interrupted",
    fingerprint: plan.fingerprint,
  };
}
