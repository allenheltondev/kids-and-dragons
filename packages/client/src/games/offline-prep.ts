/** Offline preparation for Camp Games (#804). Pure planner + injected fetcher.
 * Only eligible catalog art and declared lazy game code are ever required;
 * never whole campaigns, never journal/book urls. */
import type { CampGameId, GameCatalog } from "./game-picker";
export interface OfflinePrepInput {
  catalog: GameCatalog;
  availableGameIds: CampGameId[];
  gameCode: Partial<Record<CampGameId, string[]>>;
  cachedUrls?: string[];
  sizes?: Record<string, number>;
  budgetBytes?: number;
  householdId: string;
  preparedFor?: string | null;
  journalUrls?: string[];
}
export interface OfflinePrepPlan {
  ready: boolean; fingerprint: string; requiredUrls: string[]; toFetch: string[];
  missingAfterBudget: string[]; evictCandidates: string[]; totalBytes: number;
  reason: "ready" | "needs-download" | "over-budget" | "household-changed" | "no-games";
}
function fingerprint(householdId: string, urls: string[]): string {
  let h = 5381; const s = householdId + "|" + [...urls].sort().join("|");
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return "games-" + h.toString(16);
}
export function requiredOfflineUrls(input: OfflinePrepInput): string[] {
  const urls: string[] = []; const seen = new Set<string>();
  const add = (u: string | null | undefined) => { if (u && !seen.has(u)) { seen.add(u); urls.push(u); } };
  for (const id of input.availableGameIds) for (const u of input.gameCode[id] ?? []) add(u); // code first
  const c = input.catalog ?? {};
  for (const pool of [c.creatures, c.settings, c.friends, c.campPieces, c.pictures])
    for (const entry of pool ?? []) add(entry.art);
  add(c.buddy?.art);
  return urls.filter((u) => !(input.journalUrls ?? []).includes(u));
}
export function planOfflinePrep(input: OfflinePrepInput): OfflinePrepPlan {
  const requiredUrls = requiredOfflineUrls(input);
  const fp = fingerprint(input.householdId, requiredUrls);
  const cached = new Set(input.cachedUrls ?? []);
  const size = (u: string) => input.sizes?.[u] ?? 0;
  const totalBytes = requiredUrls.reduce((n, u) => n + size(u), 0);
  const journal = new Set(input.journalUrls ?? []);
  const evictCandidates = (input.cachedUrls ?? []).filter((u) => !requiredUrls.includes(u) && !journal.has(u));
  if (input.availableGameIds.length === 0)
    return { ready: false, fingerprint: fp, requiredUrls, toFetch: [], missingAfterBudget: [], evictCandidates, totalBytes, reason: "no-games" };
  if (input.preparedFor != null && input.preparedFor !== input.householdId)
    return { ready: false, fingerprint: fp, requiredUrls, toFetch: requiredUrls.filter((u) => !cached.has(u)), missingAfterBudget: [], evictCandidates, totalBytes, reason: "household-changed" };
  const missing = requiredUrls.filter((u) => !cached.has(u));
  if (input.budgetBytes != null && totalBytes > input.budgetBytes) {
    let spent = requiredUrls.filter((u) => cached.has(u)).reduce((n, u) => n + size(u), 0);
    const toFetch: string[] = []; const missingAfterBudget: string[] = [];
    for (const u of missing) {
      if (spent + size(u) <= input.budgetBytes) { toFetch.push(u); spent += size(u); }
      else missingAfterBudget.push(u);
    }
    return { ready: false, fingerprint: fp, requiredUrls, toFetch, missingAfterBudget, evictCandidates, totalBytes, reason: "over-budget" };
  }
  return { ready: missing.length === 0, fingerprint: fp, requiredUrls, toFetch: missing,
    missingAfterBudget: [], evictCandidates, totalBytes, reason: missing.length === 0 ? "ready" : "needs-download" };
}
export function assessOfflineReadiness(input: OfflinePrepInput): { ready: boolean; missing: string[]; reason: OfflinePrepPlan["reason"] | "partial" } {
  const plan = planOfflinePrep(input);
  const cached = new Set(input.cachedUrls ?? []);
  const missing = plan.requiredUrls.filter((u) => !cached.has(u));
  if (plan.reason === "household-changed" || plan.reason === "no-games") return { ready: false, missing, reason: plan.reason };
  if (missing.length === 0) return { ready: true, missing: [], reason: "ready" };
  // Some required urls cached but not all: partial cache loss / interrupted prep.
  const someCached = plan.requiredUrls.some((u) => cached.has(u));
  return { ready: false, missing, reason: someCached ? "partial" : "needs-download" };
}
export async function prepareOfflineGames(
  input: OfflinePrepInput,
  deps: { fetchUrl: (url: string) => Promise<void> },
): Promise<{ ready: boolean; fetched: string[]; missing: string[]; reason: string; fingerprint: string }> {
  const plan = planOfflinePrep(input);
  if (plan.reason === "over-budget" || plan.reason === "no-games")
    return { ready: false, fetched: [], missing: plan.missingAfterBudget.length ? plan.missingAfterBudget : plan.toFetch, reason: plan.reason, fingerprint: plan.fingerprint };
  const fetched: string[] = [];
  for (const url of plan.toFetch) {
    try { await deps.fetchUrl(url); fetched.push(url); }
    catch {
      const missing = plan.toFetch.filter((u) => !fetched.includes(u));
      return { ready: false, fetched, missing, reason: "interrupted", fingerprint: plan.fingerprint };
    }
  }
  const cachedNow = [...(input.cachedUrls ?? []), ...fetched];
  const check = assessOfflineReadiness({ ...input, cachedUrls: cachedNow, preparedFor: input.householdId });
  return { ready: check.ready, fetched, missing: check.missing, reason: check.reason, fingerprint: plan.fingerprint };
}
