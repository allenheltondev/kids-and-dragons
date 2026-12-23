/**
 * Offline preparation for Camp Games (#804, epic #801): the plan, the
 * readiness check and the download behind "a child can start a game they have
 * never launched before while offline".
 *
 * Everything here is pure and writes nothing. The caller — the book's online
 * preparation, where a fresh journal read already warms the art it draws
 * (screens/JournalScreen.tsx, screens/CampPane.tsx through sw/warm.ts) — holds
 * the cache state (`cachedUrls`, `sizes`, `budgetBytes` from the service
 * worker's files cache, sw/policy.ts) and the record of what was prepared
 * (`preparedFor`, the household the last preparation covered). Injected
 * `fetchUrl` is the seam to that cache: `prepareOfflineGames` never fetches
 * directly, so the service worker keeps every byte exactly as it keeps the
 * book's own art.
 *
 * What is required, and what is never required:
 *
 *   - the lazy code of the *available* games, first, in the order the ids are
 *     given — without its code a game cannot start at all, so code claims
 *     room before any picture;
 *   - then the eligible catalog art (#802): the creatures, settings, friends,
 *     camp pieces, shared pictures and buddy the household has actually met —
 *     never an undiscovered entry, and never campaign art (scene backdrops,
 *     biomes, enemies), so a preparation never downloads a campaign;
 *   - journal urls are never required: the book's own offline copy is the
 *     journal cache's job, and it survives storage pressure (below).
 *
 * Readiness is only advertised when playable: `planOfflinePrep`/`assessOfflineReadiness`
 * say ready only when every required url is cached, no other household's
 * preparation is on record, at least one game is available and the required set
 * fits the storage budget. An evicted image or an interrupted download leaves the
 * readiness `partial` with the exact missing list, never a blank screen: the
 * next online preparation fetches only what is still missing.
 *
 * Old or partial input is tolerated field by field, the way the #802 catalog
 * tolerates old saves: a missing pool reads as empty, a nonsense size as 0.
 */

/** One catalog entry, read only for its picture. Both the #802 `CampGameCatalog` and the picker's `GameCatalog` fit this shape. */
export interface OfflinePrepCatalogEntry {
  id: string;
  name: string;
  art: string | null;
}

/** The eligible catalog (#802 shape), read pool by pool; every pool is optional. */
export interface OfflinePrepCatalog {
  creatures?: readonly OfflinePrepCatalogEntry[];
  settings?: readonly OfflinePrepCatalogEntry[];
  friends?: readonly OfflinePrepCatalogEntry[];
  campPieces?: readonly OfflinePrepCatalogEntry[];
  pictures?: readonly OfflinePrepCatalogEntry[];
  buddy?: OfflinePrepCatalogEntry | null;
}

export interface OfflinePrepInput {
  /** The spoiler-safe catalog the games would draw from (#802 shape). */
  catalog: OfflinePrepCatalog;
  /** Games the catalog can feed right now; only their code is required. */
  availableGameIds: readonly string[];
  /** game id → the lazy code urls (chunks) that game needs. */
  gameCode: Partial<Record<string, readonly string[]>>;
  /** What the cache already holds (the service worker's saved files). */
  cachedUrls?: readonly string[];
  /** url → bytes, where the cache knows them; unknown sizes count as 0. */
  sizes?: Readonly<Record<string, number>>;
  /** The storage limit the required set must fit in (the files budget). */
  budgetBytes?: number;
  /** The household this book belongs to now. */
  householdId: string;
  /** The household the last preparation covered; a different one invalidates it. */
  preparedFor?: string | null;
  /** The journal's own urls: never required for games, never evicted. */
  journalUrls?: readonly string[];
}

export type OfflinePrepReason = "ready" | "needs-download" | "over-budget" | "household-changed" | "no-games";

export interface OfflinePrepPlan {
  /** True only when every required url is cached and nothing else blocks play. */
  ready: boolean;
  /** Deterministic per household + required set (see `offlinePrepFingerprint`). */
  fingerprint: string;
  /** Every required url, in priority order: code first, then catalog art. */
  requiredUrls: string[];
  /** Required urls not cached that fit the budget — what a preparation downloads. */
  toFetch: string[];
  /** Required urls not cached that no longer fit the budget; never ready while non-empty. */
  missingAfterBudget: string[];
  /** Cached urls that are neither required nor journal: what storage pressure may evict. */
  evictCandidates: string[];
  /** Bytes the whole required set takes (unknown sizes count as 0). */
  totalBytes: number;
  reason: OfflinePrepReason;
}

export type OfflineReadinessReason = OfflinePrepReason | "partial";

export interface OfflineReadiness {
  ready: boolean;
  /** The exact required urls not cached, in required order. */
  missing: string[];
  reason: OfflineReadinessReason;
}

export type OfflinePrepareReason = OfflinePrepReason | "interrupted";

export interface OfflinePrepareResult {
  ready: boolean;
  /** Urls this run fetched successfully, in fetch order. */
  fetched: string[];
  /** Required urls still not cached after this run. */
  missing: string[];
  reason: OfflinePrepareReason;
  fingerprint: string;
}

export interface OfflinePrepareOptions {
  /**
   * Fetch one url into the cache (through the service worker, e.g. sw/warm.ts).
   * Resolves once the url is cached; rejects — or resolves `false` / `{ ok: false }` —
   * when the download fails. An interruption must never throw out of the preparation.
   */
  fetchUrl: (url: string) => Promise<unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asList = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const asUrl = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/** The catalog pools that feed the games, in the order their art is required. */
const ART_POOLS = ["creatures", "settings", "friends", "campPieces", "pictures"] as const;

/** The available game ids, deduped, in the order given; anything else reads as none. */
function availableGames(input: OfflinePrepInput): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of asList(input.availableGameIds)) {
    const game = asUrl(id);
    if (game === null || seen.has(game)) continue;
    seen.add(game);
    out.push(game);
  }
  return out;
}

function stringSet(value: unknown): Set<string> {
  const out = new Set<string>();
  for (const item of asList(value)) {
    const url = asUrl(item);
    if (url !== null) out.add(url);
  }
  return out;
}

/**
 * Every url a game needs offline, in priority order: the deduped lazy code of
 * the available games first (in the order the ids are given), then the
 * eligible catalog art — creatures, settings, friends, camp pieces, the shared
 * pictures, the buddy. Journal urls are never required (filtered out even when
 * one coincides with a catalog picture), code of unavailable games is never
 * included, and nothing but code and catalog art is ever a source, so campaign
 * art is never required.
 */
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  const journal = stringSet(input.journalUrls);
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (url: string | null): void => {
    if (url === null || seen.has(url) || journal.has(url)) return;
    seen.add(url);
    out.push(url);
  };

  const code = isRecord(input.gameCode) ? input.gameCode : {};
  for (const id of availableGames(input)) {
    for (const url of asList(code[id])) add(asUrl(url));
  }

  const catalog = isRecord(input.catalog) ? input.catalog : {};
  for (const pool of ART_POOLS) {
    for (const entry of asList(catalog[pool])) add(asUrl(isRecord(entry) ? entry["art"] : null));
  }
  // The buddy is one entry in the #802 shape; a list of them is read too.
  const buddy = catalog["buddy"];
  if (Array.isArray(buddy)) {
    for (const entry of buddy) add(asUrl(isRecord(entry) ? entry["art"] : null));
  } else {
    add(asUrl(isRecord(buddy) ? buddy["art"] : null));
  }
  return out;
}

/** One 32-bit FNV-1a pass, as eight hex chars. */
function fnv1a(text: string, basis: number): string {
  let hash = basis >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * The preparation's fingerprint: deterministic per household and required set.
 * The same household with the same required urls always produces the same
 * fingerprint, whatever order the urls were listed in (the set is sorted
 * before hashing), and a different household or a different set produces a
 * different one. Recorded next to `preparedFor`, it is how a book reset or a
 * household change is noticed.
 */
export function offlinePrepFingerprint(householdId: string, requiredUrls: readonly string[]): string {
  const key = `${householdId}\n${[...requiredUrls].sort().join("\n")}`;
  return fnv1a(key, 0x811c9dc5) + fnv1a(key, 0x9e3779b9);
}

/** The storage limit in force, or null when none was given (or it is nonsense). */
function budgetOf(input: OfflinePrepInput): number | null {
  return typeof input.budgetBytes === "number" && Number.isFinite(input.budgetBytes) ? input.budgetBytes : null;
}

/**
 * The preparation plan: what a game needs offline, what is already cached,
 * what a preparation would still download and what the storage budget leaves
 * out. Ready only when every required url is cached — and only when no other
 * household's preparation is on record, at least one game is available and the
 * required set fits the budget; over budget it is never ready, with the
 * code prioritized (it claims room first, being first in the required order)
 * and the remainder listed in `missingAfterBudget`.
 *
 * Reason precedence: `household-changed` (a `preparedFor` that names another
 * household invalidates the whole preparation, whatever the cache holds), then
 * `no-games` (nothing playable to prepare), then `over-budget`, then `ready`
 * (nothing left to fetch), else `needs-download`. The other fields are always
 * computed from the current input, so a `household-changed` or `no-games` plan
 * still reports what the current household would need.
 */
export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const fingerprint = offlinePrepFingerprint(input.householdId, requiredUrls);
  const cached = stringSet(input.cachedUrls);
  const journal = stringSet(input.journalUrls);
  const sizes = isRecord(input.sizes) ? input.sizes : {};
  const sizeOf = (url: string): number => {
    const size = sizes[url];
    return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0;
  };
  const totalBytes = requiredUrls.reduce((sum, url) => sum + sizeOf(url), 0);
  const budget = budgetOf(input);
  const overBudget = budget !== null && totalBytes > budget;

  // Walk the required urls in priority order with a running total. Every
  // required url consumes budget — cached ones too, since the whole set must
  // reside in the cache at once — and the total only grows, so what fits is a
  // prefix of the priority order: code claims room before any art, and art is
  // never fetched while code is left out. What no longer fits is the remainder
  // the budget leaves missing.
  const toFetch: string[] = [];
  const missingAfterBudget: string[] = [];
  let running = 0;
  for (const url of requiredUrls) {
    const size = sizeOf(url);
    const fits = budget === null || running + size <= budget;
    running += size;
    if (cached.has(url)) continue;
    if (fits) toFetch.push(url);
    else missingAfterBudget.push(url);
  }

  // What storage pressure may evict: cached, but neither required nor journal
  // — the journal survives, and so does everything a game needs.
  const required = new Set(requiredUrls);
  const evictCandidates: string[] = [];
  for (const url of cached) {
    if (!required.has(url) && !journal.has(url)) evictCandidates.push(url);
  }

  // Absent (undefined or null) means no preparation is on record — not a
  // change. Anything else that does not name this household invalidates the
  // recorded preparation, whatever the cache holds.
  const preparedFor = input.preparedFor;
  const householdChanged = preparedFor !== undefined && preparedFor !== null && preparedFor !== input.householdId;
  let reason: OfflinePrepReason;
  if (householdChanged) reason = "household-changed";
  else if (availableGames(input).length === 0) reason = "no-games";
  else if (overBudget) reason = "over-budget";
  else if (toFetch.length === 0) reason = "ready";
  else reason = "needs-download";

  return {
    ready: reason === "ready",
    fingerprint,
    requiredUrls,
    toFetch,
    missingAfterBudget,
    evictCandidates,
    totalBytes,
    reason,
  };
}

/**
 * Whether the games are playable offline right now: ready only when every
 * required url is cached (and the plan's own blockers — household, games,
 * budget — are absent). `partial` names the in-between state an evicted image
 * or an interrupted preparation leaves: some required urls cached, some not,
 * with the exact missing list — never advertised as ready, never a blank
 * screen, and recoverable by the next online preparation.
 */
export function assessOfflineReadiness(input: OfflinePrepInput): OfflineReadiness {
  const plan = planOfflinePrep(input);
  const cached = stringSet(input.cachedUrls);
  const missing = plan.requiredUrls.filter((url) => !cached.has(url));
  switch (plan.reason) {
    case "household-changed":
    case "no-games":
    case "over-budget":
      return { ready: false, missing, reason: plan.reason };
    default: {
      if (missing.length === 0) return { ready: true, missing: [], reason: "ready" };
      const held = plan.requiredUrls.length - missing.length;
      return held > 0
        ? { ready: false, missing, reason: "partial" }
        : { ready: false, missing, reason: "needs-download" };
    }
  }
}

/** Whether a resolved fetch means the url did not download. */
function fetchFailed(result: unknown): boolean {
  if (result === false) return true;
  return isRecord(result) && result["ok"] === false;
}

/**
 * Run an online preparation: fetch only the missing required urls, in priority
 * order (code first), through the injected `fetchUrl` — the service worker
 * keeps them exactly as it keeps the book's art. Never throws: an interrupted
 * download (a rejected fetch, a `false` or `{ ok: false }` answer) stops the
 * run and is reported as `reason: "interrupted"` with what was fetched and
 * what is still missing, so the next online preparation resumes with only the
 * missing urls. Ready only when the full required set is cached and nothing
 * blocks play: the plan's blockers — another household's record, no available
 * games, a set over budget — keep the result not ready even when every byte
 * arrived, so readiness is never advertised against a stale record. A run that
 * fetched what this household needs is completed by the caller recording
 * `preparedFor` = `householdId` with the returned fingerprint.
 */
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  { fetchUrl }: OfflinePrepareOptions,
): Promise<OfflinePrepareResult> {
  const plan = planOfflinePrep(input);
  const cached = stringSet(input.cachedUrls);
  const fetched: string[] = [];
  let interrupted = false;
  for (const url of plan.toFetch) {
    try {
      const result = await fetchUrl(url);
      if (fetchFailed(result)) throw new Error(`offline prep: ${url} did not download`);
      fetched.push(url);
      cached.add(url);
    } catch {
      // An interrupted download ends the run here; what already landed stays
      // cached, and the next preparation fetches only what is still missing.
      interrupted = true;
      break;
    }
  }

  const missing = plan.requiredUrls.filter((url) => !cached.has(url));
  // Ready only when playable: the full set cached, no interrupted download,
  // and none of the plan's blockers (another household's record, no available
  // games, over budget) — those reasons already say why it is not ready.
  const ready =
    !interrupted && missing.length === 0 && (plan.reason === "ready" || plan.reason === "needs-download");
  const reason: OfflinePrepareReason = interrupted ? "interrupted" : ready ? "ready" : plan.reason;
  return { ready, fetched, missing, reason, fingerprint: plan.fingerprint };
}
