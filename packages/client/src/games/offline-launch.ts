// Offline cold-launch core for Camp Games (#814). Pure: no fetch, no DOM, no storage globals.
// Storage is a seeded string map, like localStorage contents.

export type Game = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";
export const OFFLINE_GAMES: readonly Game[] = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];
export const OFFLINE_STORAGE_KEYS = {
  book: "camp-games:offline-book:v1",
  assets: "camp-games:offline-assets:v1",
  queuedCampEdits: "camp-games:queued-camp-edits:v1",
} as const;
export const OFFLINE_CHECKS = ["cold-offline-launch", "hide-and-seek", "who-am-i", "whats-missing", "concentration",
  "handoff", "habitat-matching", "sparse-book", "missing-artwork", "reconnect-no-game-writes",
  "journal-navigation", "crew-isolation"] as const;

export interface Entry { id: string; name: string; art: string | null }
export interface Catalog { creatures: Entry[]; settings: Entry[]; friends: Entry[]; campPieces: Entry[]; pictures?: Entry[]; buddy: Entry | null }
export interface QueuedCampEdit { id: string; kind: string; payload?: unknown }
export interface SavedCrew { crewId: string; heroId: string; xp: number; campLayout: Record<string, unknown>; catalog: Catalog }
export interface SavedBook {
  householdId: string; selectedHeroId: string; selectedCrewId: string | null;
  crews: SavedCrew[]; queuedCampEdits: QueuedCampEdit[];
}
export type OfflineStorage = Record<string, string>;
export interface AssetManifest { cachedAssets: string[]; requiredAssets: Partial<Record<Game, string[]>>; missingArt?: string[] }

export type LaunchStatus = "restored" | "not-prepared" | "no-saved-book" | "household-changed" | "corrupt-storage";
export type GameReason = "ready" | "needs-discoveries" | "needs-download" | "missing-artwork";
export interface GameAvailability { available: boolean; reason: GameReason; missing: string[] }
export interface Session {
  screen: "camp" | "picker" | "playing"; gameId: Game | null; finished: Game[];
  replays: Record<Game, number>; handoff: boolean; habitatMatched: boolean; available: Game[];
  heroId: string | null; crewId: string | null; message: string | null;
}
export interface ColdLaunchResult {
  ok: boolean; status: LaunchStatus; heroId: string | null; crewId: string | null;
  catalog: Catalog & { pictures: Entry[] }; games: Record<Game, GameAvailability>;
  xp: number; campLayout: Record<string, unknown>; queuedCampEdits: QueuedCampEdit[]; session: Session;
}
export type Action = { type: "open-picker" } | { type: "start"; game: Game } | { type: "finish" } | { type: "replay" }
  | { type: "handoff" } | { type: "habitat-match" } | { type: "back" } | { type: "exit" };

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function prepareOfflineBook(input: { book: SavedBook; cachedAssets: string[]; requiredAssets: Partial<Record<Game, string[]>>; missingArt?: string[] }): { storage: OfflineStorage; preparedFor: string } {
  const manifest: AssetManifest = { cachedAssets: input.cachedAssets, requiredAssets: input.requiredAssets };
  if (input.missingArt) manifest.missingArt = input.missingArt;
  return {
    storage: {
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(input.book),
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify(manifest),
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(input.book.queuedCampEdits ?? []),
    },
    preparedFor: input.book.householdId,
  };
}

const emptyCatalog = (): ColdLaunchResult["catalog"] => ({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });
const noGames = (reason: GameReason = "needs-discoveries"): Record<Game, GameAvailability> => ({
  "hide-and-seek": { available: false, reason, missing: [] }, "who-am-i": { available: false, reason, missing: [] },
  "whats-missing": { available: false, reason, missing: [] }, concentration: { available: false, reason, missing: [] },
});
const zeroReplays = (): Record<Game, number> => ({ "hide-and-seek": 0, "who-am-i": 0, "whats-missing": 0, concentration: 0 });
const freshSession = (available: Game[], heroId: string | null, crewId: string | null): Session => ({
  screen: "camp", gameId: null, finished: [], replays: zeroReplays(), handoff: false, habitatMatched: false,
  available, heroId, crewId, message: null,
});

function failure(status: LaunchStatus): ColdLaunchResult {
  return { ok: false, status, heroId: null, crewId: null, catalog: emptyCatalog(), games: noGames(), xp: 0, campLayout: {},
    queuedCampEdits: [], session: freshSession([], null, null) };
}

function parse(s: string | undefined): { ok: true; value: unknown } | { ok: false } {
  if (s === undefined) return { ok: false };
  try { return { ok: true, value: JSON.parse(s) }; } catch { return { ok: false }; }
}

function dedupe(list: unknown, missingArt: Set<string>): Entry[] {
  const seen = new Set<string>();
  const out: Entry[] = [];
  if (!Array.isArray(list)) return out;
  for (const e of list) {
    if (!isObj(e) || typeof e.id !== "string" || seen.has(e.id)) continue;
    seen.add(e.id);
    const art = typeof e.art === "string" && !missingArt.has(e.art) ? e.art : null;
    out.push({ id: e.id, name: typeof e.name === "string" ? e.name : "", art });
  }
  return out;
}

function findCrew(book: SavedBook, crewId: string | null, heroId: string | null): SavedCrew | undefined {
  const crews = Array.isArray(book.crews) ? book.crews : [];
  if (crewId !== null) return crews.find((c) => c.crewId === crewId);
  return crews.find((c) => c.heroId === heroId && heroId !== null);
}

function availability(catalog: ColdLaunchResult["catalog"], manifest: AssetManifest): Record<Game, GameAvailability> {
  const pool = new Set((catalog.pictures.length ? catalog.pictures : [...catalog.creatures, ...catalog.friends]).map((e) => e.id));
  const meets: Record<Game, boolean> = {
    "hide-and-seek": catalog.settings.length >= 1 && catalog.friends.length >= 1,
    "who-am-i": catalog.creatures.length >= 2,
    "whats-missing": catalog.campPieces.length >= 1,
    concentration: pool.size >= 3,
  };
  const cached = new Set(manifest.cachedAssets ?? []);
  const missingArt = new Set(manifest.missingArt ?? []);
  const out = noGames();
  for (const g of OFFLINE_GAMES) {
    const missing = [...new Set((manifest.requiredAssets?.[g] ?? []).filter((a) => !cached.has(a) || missingArt.has(a)))];
    if (!meets[g]) out[g] = { available: false, reason: "needs-discoveries", missing };
    else if (missing.length) out[g] = { available: false, reason: missing.some((a) => missingArt.has(a)) ? "missing-artwork" : "needs-download", missing };
    else out[g] = { available: true, reason: "ready", missing: [] };
  }
  return out;
}

export function coldLaunchOffline(storage: OfflineStorage, options: { heroId?: string; crewId?: string | null; householdId?: string } = {}): ColdLaunchResult {
  try {
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    if (assetsRaw === undefined) return failure("not-prepared");
    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    if (bookRaw === undefined) return failure("no-saved-book");
    const assets = parse(assetsRaw), book = parse(bookRaw);
    const queuedRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    const queued = queuedRaw === undefined ? { ok: true as const, value: [] } : parse(queuedRaw);
    if (!assets.ok || !book.ok || !queued.ok || !isObj(assets.value) || !isObj(book.value) || !Array.isArray(queued.value)) return failure("corrupt-storage");
    const saved = book.value as unknown as SavedBook;
    const manifest = assets.value as unknown as AssetManifest;
    if (options.householdId !== undefined && options.householdId !== saved.householdId) return failure("household-changed");

    const heroId = options.heroId ?? saved.selectedHeroId ?? null;
    const crewId = options.crewId !== undefined ? options.crewId : (saved.selectedCrewId ?? null);
    const crew = findCrew(saved, crewId, heroId);
    const missingArt = new Set(manifest.missingArt ?? []);
    const catalog = emptyCatalog();
    let xp = 0;
    let campLayout: Record<string, unknown> = {};
    if (crew && isObj(crew.catalog)) {
      const c = crew.catalog;
      catalog.creatures = dedupe(c.creatures, missingArt);
      catalog.settings = dedupe(c.settings, missingArt);
      catalog.friends = dedupe(c.friends, missingArt);
      catalog.campPieces = dedupe(c.campPieces, missingArt);
      catalog.pictures = dedupe(c.pictures, missingArt);
      catalog.buddy = c.buddy ? (catalog.friends.find((f) => f.id === (c.buddy as Entry).id) ?? null) : null;
      xp = typeof crew.xp === "number" ? crew.xp : 0;
      campLayout = isObj(crew.campLayout) ? clone(crew.campLayout) : {};
    }
    const games = availability(catalog, manifest);
    const available = OFFLINE_GAMES.filter((g) => games[g].available);
    return { ok: true, status: "restored", heroId, crewId, catalog, games, xp, campLayout,
      queuedCampEdits: clone(queued.value as QueuedCampEdit[]), session: freshSession(available, heroId, crewId) };
  } catch {
    return failure("corrupt-storage");
  }
}

export function offlineSessionReduce(session: Session, action: Action): Session {
  const s: Session = { ...session, finished: [...session.finished], replays: { ...session.replays }, available: [...session.available] };
  switch (action.type) {
    case "open-picker":
      return s.screen === "camp" ? { ...s, screen: "picker", message: null } : s;
    case "start":
      if (s.screen !== "picker") return s;
      if (!s.available.includes(action.game)) return { ...s, message: "That game isn't ready yet. Pick another one to play!" };
      return { ...s, screen: "playing", gameId: action.game, message: null };
    case "replay":
      if (s.screen !== "playing" || !s.gameId) return s;
      s.replays[s.gameId] += 1;
      return s;
    case "finish":
      if (s.screen !== "playing" || !s.gameId) return s;
      if (!s.finished.includes(s.gameId)) s.finished.push(s.gameId);
      return { ...s, screen: "picker", gameId: null };
    case "handoff":
      return s.screen === "playing" && s.gameId === "hide-and-seek" ? { ...s, handoff: true } : s;
    case "habitat-match":
      return s.screen === "playing" && s.gameId === "concentration" ? { ...s, habitatMatched: true } : s;
    case "back":
      if (s.screen === "playing") return { ...s, screen: "picker", gameId: null };
      if (s.screen === "picker") return { ...s, screen: "camp" };
      return s;
    case "exit":
      return { ...s, screen: "camp", gameId: null };
    default:
      return s;
  }
}

export function queueOfflineCampEdit(storage: OfflineStorage, edit: QueuedCampEdit): { storage: OfflineStorage; queued: boolean; reason?: "gameplay-write-refused" | "duplicate" } {
  const copy = { ...storage };
  if (typeof edit.kind === "string" && edit.kind.startsWith("gameplay:")) return { storage: copy, queued: false, reason: "gameplay-write-refused" };
  const raw = parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]);
  const existing: QueuedCampEdit[] = raw.ok && Array.isArray(raw.value) ? (raw.value as QueuedCampEdit[]) : [];
  if (existing.some((e) => e.id === edit.id)) return { storage: copy, queued: false, reason: "duplicate" };
  copy[OFFLINE_STORAGE_KEYS.queuedCampEdits] = JSON.stringify([...existing, clone(edit)]);
  return { storage: copy, queued: true };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return Object.is(a, b);
}

export function verifyReconnect(before: ColdLaunchResult, storage: OfflineStorage): { ok: boolean; violations: string[]; queuedCampEdits: QueuedCampEdit[] } {
  const violations: string[] = [];
  let edits: QueuedCampEdit[] = [];
  try {
    const book = parse(storage[OFFLINE_STORAGE_KEYS.book]);
    const assets = parse(storage[OFFLINE_STORAGE_KEYS.assets]);
    const queuedRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    const queued = queuedRaw === undefined ? { ok: true as const, value: [] } : parse(queuedRaw);
    if (queued.ok && Array.isArray(queued.value)) edits = queued.value as QueuedCampEdit[];
    if (!book.ok || !assets.ok || !isObj(book.value) || !isObj(assets.value) || !queued.ok || !Array.isArray(queued.value)) {
      violations.push("saved-book-lost");
    } else {
      const crew = findCrew(book.value as unknown as SavedBook, before.crewId, before.heroId);
      if (!crew || crew.heroId !== before.heroId) violations.push("crew-isolation");
      else {
        if (crew.xp !== before.xp) violations.push("xp-changed");
        if (!deepEqual(crew.campLayout ?? {}, before.campLayout)) violations.push("camp-layout-changed");
      }
      const ids = new Set(edits.map((e) => e?.id));
      if (before.queuedCampEdits.some((e) => !ids.has(e.id))) violations.push("queued-camp-edits-lost");
      if (edits.some((e) => typeof e?.kind === "string" && e.kind.startsWith("gameplay:"))) violations.push("gameplay-writes-queued");
    }
  } catch {
    if (!violations.includes("saved-book-lost")) violations.push("saved-book-lost");
  }
  return { ok: violations.length === 0, violations, queuedCampEdits: edits };
}

export function recordOfflineChecks(results: Record<string, "passed" | "failed" | "not-run">): { passed: string[]; failed: string[]; notRun: string[]; complete: boolean } {
  const passed: string[] = [], failed: string[] = [], notRun: string[] = [];
  for (const c of OFFLINE_CHECKS) {
    const r = Object.prototype.hasOwnProperty.call(results, c) ? results[c] : "not-run";
    (r === "passed" ? passed : r === "failed" ? failed : notRun).push(c);
  }
  return { passed, failed, notRun, complete: passed.length === OFFLINE_CHECKS.length };
}
