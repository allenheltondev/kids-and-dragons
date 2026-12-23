/**
 * Offline preparation for Camp Games (#804, epic #801).
 *
 * Pure planning over the installed app's existing caches: which lazy game
 * code and which catalog art a child needs to start a game offline, which of
 * it is not cached yet, and whether the set fits the existing storage budget.
 * Nothing here touches a cache or the network; `prepareOfflineGames` calls
 * the injected `fetchUrl` (the page/service worker caches what it fetches).
 *
 * Only the art the games draw is required (creatures, settings, friends, camp
 * pieces, pictures, buddy), never a whole campaign. Journal urls are never
 * required and never evictable, so the ordinary journal survives storage
 * pressure. Code for a game that is not available is never required.
 */

import type { CampGameId } from "./game-picker";

export interface OfflineCatalogEntry { id: string; name?: string; art: string | null }
export interface OfflineCatalog {
  creatures?: OfflineCatalogEntry[];
  settings?: OfflineCatalogEntry[];
  friends?: OfflineCatalogEntry[];
  campPieces?: OfflineCatalogEntry[];
  pictures?: OfflineCatalogEntry[];
  buddy?: OfflineCatalogEntry | null;
}

export interface OfflinePrepInput {
  catalog: OfflineCatalog;
  availableGameIds: readonly string[];
  /** Lazy code chunk urls per game. */
  gameCode: Partial<Record<CampGameId | string, string[]>>;
  /** Urls already in the cache. */
  cachedUrls?: readonly string[];
  /** Byte size per url; an unknown size counts as 0. */
  sizes?: Record<string, number>;
  /** Storage budget for the required set; absent means no limit. */
  budgetBytes?: number;
  householdId: string;
  /** The household the cache was last prepared for. */
  preparedFor?: string | null;
  /** Journal urls: never required, never evicted. */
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
  reason: OfflinePrepReason;
  /** Some but not all required urls are cached (an evicted image or interrupted prep). */
  partial: boolean;
}

export interface OfflinePrepResult {
  ready: boolean;
  fetched: string[];
  missing: string[];
  reason: OfflinePrepReason | "interrupted";
  fingerprint: string;
}

/** Lazy code for available games first, then eligible catalog art; deduped, journal urls removed. */
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  const journal = new Set(input.journalUrls ?? []);
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (url: unknown) => {
    if (typeof url !== "string" || url.length === 0 || seen.has(url) || journal.has(url)) return;
    seen.add(url);
    out.push(url);
  };
  for (const id of input.availableGameIds) for (const url of input.gameCode[id] ?? []) add(url);
  const c = input.catalog ?? {};
  const art = [c.creatures, c.settings, c.friends, c.campPieces, c.pictures, c.buddy ? [c.buddy] : []];
  for (const list of art) for (const entry of list ?? []) add(entry?.art);
  return out;
}

/** FNV-1a, so the same household and required set always give the same string. */
function fingerprintOf(householdId: string, urls: readonly string[]): string {
  let h = 0x811c9dc5;
  const text = `${householdId}\n${[...urls].sort().join("\n")}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const cached = new Set(input.cachedUrls ?? []);
  const sizes = input.sizes ?? {};
  const sizeOf = (url: string) => Math.max(0, sizes[url] ?? 0);
  const budget = input.budgetBytes;

  // Walk code first, then art; a url that would push the set past the budget is not fetched.
  const toFetch: string[] = [];
  const missingAfterBudget: string[] = [];
  let used = 0;
  for (const url of requiredUrls) {
    const size = sizeOf(url);
    if (budget !== undefined && used + size > budget && !cached.has(url)) {
      missingAfterBudget.push(url);
      continue;
    }
    used += size;
    if (!cached.has(url)) toFetch.push(url);
  }

  const required = new Set(requiredUrls);
  const journal = new Set(input.journalUrls ?? []);
  const evictCandidates = [...new Set(input.cachedUrls ?? [])].filter((u) => !required.has(u) && !journal.has(u));
  const totalBytes = requiredUrls.reduce((sum, url) => sum + sizeOf(url), 0);

  const changed = input.preparedFor !== undefined && input.preparedFor !== null && input.preparedFor !== input.householdId;
  let reason: OfflinePrepReason;
  if (requiredUrls.length === 0 || input.availableGameIds.length === 0) reason = "no-games";
  else if (changed) reason = "household-changed";
  else if (missingAfterBudget.length > 0) reason = "over-budget";
  else if (toFetch.length > 0) reason = "needs-download";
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

/** Whether a child can start the available games offline now; `missing` names the exact urls that are not cached. */
export function assessOfflineReadiness(input: OfflinePrepInput): OfflineReadiness {
  const plan = planOfflinePrep(input);
  const cached = new Set(input.cachedUrls ?? []);
  const missing = plan.requiredUrls.filter((u) => !cached.has(u));
  return {
    ready: plan.ready,
    missing,
    reason: plan.reason,
    partial: missing.length > 0 && missing.length < plan.requiredUrls.length,
  };
}

/**
 * Fetches only the missing urls, one at a time. An interruption (a throw or a
 * non-ok response) stops the run and is reported, never thrown; the urls
 * fetched so far stay fetched. `ready` only once every required url is cached.
 */
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  deps: { fetchUrl: (url: string) => Promise<unknown> },
): Promise<OfflinePrepResult> {
  const plan = planOfflinePrep(input);
  const fetched: string[] = [];
  let interrupted = false;
  for (const url of plan.toFetch) {
    try {
      const res = await deps.fetchUrl(url);
      if (typeof res === "object" && res !== null && (res as { ok?: unknown }).ok === false) throw new Error("not ok");
      fetched.push(url);
    } catch {
      interrupted = true;
      break;
    }
  }
  const have = new Set([...(input.cachedUrls ?? []), ...fetched]);
  const missing = plan.requiredUrls.filter((u) => !have.has(u));
  const ready = missing.length === 0 && plan.requiredUrls.length > 0;
  let reason: OfflinePrepResult["reason"];
  if (ready) reason = "ready";
  else if (interrupted) reason = "interrupted";
  else reason = plan.reason === "ready" || plan.reason === "household-changed" ? "needs-download" : plan.reason;
  if (plan.requiredUrls.length === 0) reason = "no-games";
  return { ready, fetched, missing, reason, fingerprint: plan.fingerprint };
}
