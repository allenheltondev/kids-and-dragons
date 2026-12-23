/** Cold offline launch for Camp Games (#814). Pure core: no fetch, no DOM, no storage globals.
 * Storage is a seeded string map, like localStorage contents. */
export const OFFLINE_GAMES = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"] as const;
export type Game = (typeof OFFLINE_GAMES)[number];
export const OFFLINE_STORAGE_KEYS = {
  book: "camp-games:offline-book:v1",
  assets: "camp-games:offline-assets:v1",
  queuedCampEdits: "camp-games:queued-camp-edits:v1",
} as const;
export const OFFLINE_CHECKS = [
  "cold-offline-launch", "hide-and-seek", "who-am-i", "whats-missing", "concentration", "handoff",
  "habitat-matching", "sparse-book", "missing-artwork", "reconnect-no-game-writes",
  "journal-navigation", "crew-isolation",
] as const;

export interface Entry { id: string; name: string; art: string | null }
export interface Catalog {
  creatures: Entry[]; settings: Entry[]; friends: Entry[]; campPieces: Entry[];
  pictures?: Entry[]; buddy: Entry | null;
}
export interface QueuedCampEdit { id: string; kind: string; payload?: unknown }
export interface SavedCrew {
  crewId: string; heroId: string; xp: number; campLayout: Record<string, unknown>; catalog: Catalog;
}
export interface SavedBook {
  householdId: string; selectedHeroId: string; selectedCrewId: string | null;
  crews: SavedCrew[]; queuedCampEdits: QueuedCampEdit[];
}
export type OfflineStorage = Record<string, string>;
export type RequiredAssets = Partial<Record<Game, string[]>>;
export interface AssetManifest { cachedAssets: string[]; requiredAssets: RequiredAssets; missingArt?: string[] }
export type Reason = "ready" | "needs-discoveries" | "needs-download" | "missing-artwork";
export interface GameState { available: boolean; reason: Reason; missing: string[] }
export interface Session {
  screen: "camp" | "picker" | "playing"; gameId: Game | null; finished: Game[];
  replays: Record<Game, number>; handoff: boolean; habitatMatched: boolean; available: Game[];
  heroId: string | null; crewId: string | null; message: string | null;
}
export type Action =
  | { type: "open-picker" } | { type: "start"; game: Game } | { type: "finish" } | { type: "replay" }
  | { type: "handoff" } | { type: "habitat-match" } | { type: "back" } | { type: "exit" };
export type LaunchStatus = "restored" | "not-prepared" | "no-saved-book" | "household-changed" | "corrupt-storage";
export interface ColdLaunchResult {
  ok: boolean; status: LaunchStatus; heroId: string | null; crewId: string | null;
  catalog: Required<Omit<Catalog, "buddy">> & { buddy: Entry | null };
  games: Record<Game, GameState>; xp: number; campLayout: Record<string, unknown>;
  queuedCampEdits: QueuedCampEdit[]; session: Session;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function prepareOfflineBook(input: {
  book: SavedBook; cachedAssets: string[]; requiredAssets: RequiredAssets; missingArt?: string[];
}): { storage: OfflineStorage; preparedFor: string } {
  const manifest: AssetManifest = {
    cachedAssets: [...input.cachedAssets], requiredAssets: clone(input.requiredAssets),
    ...(input.missingArt ? { missingArt: [...input.missingArt] } : {}),
  };
  return {
    storage: {
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(input.book),
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify(manifest),
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(input.book.queuedCampEdits ?? []),
    },
    preparedFor: input.book.householdId,
  };
}

const emptyCatalog = (): ColdLaunchResult["catalog"] =>
  ({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });

const freshReplays = (): Record<Game, number> =>
  ({ "hide-and-seek": 0, "who-am-i": 0, "whats-missing": 0, concentration: 0 });

function freshSession(available: Game[], heroId: string | null, crewId: string | null): Session {
  return { screen: "camp", gameId: null, finished: [], replays: freshReplays(), handoff: false,
    habitatMatched: false, available, heroId, crewId, message: null };
}

function unavailableGames(reason: Reason = "needs-discoveries"): Record<Game, GameState> {
  const g = {} as Record<Game, GameState>;
  for (const id of OFFLINE_GAMES) g[id] = { available: false, reason, missing: [] };
  return g;
}

function failure(status: LaunchStatus, heroId: string | null = null, crewId: string | null = null): ColdLaunchResult {
  return { ok: false, status, heroId, crewId, catalog: emptyCatalog(), games: unavailableGames(), xp: 0,
    campLayout: {}, queuedCampEdits: [], session: freshSession([], heroId, crewId) };
}

function parse(s: string | undefined): { ok: true; value: unknown } | { ok: false } {
  if (s === undefined) return { ok: false };
  try { return { ok: true, value: JSON.parse(s) }; } catch { return { ok: false }; }
}

function dedupe(list: unknown, missingArt: Set<string>): Entry[] {
  const seen = new Set<string>(); const out: Entry[] = [];
  if (!Array.isArray(list)) return out;
  for (const e of list) {
    if (!isObj(e) || typeof e.id !== "string" || seen.has(e.id)) continue;
    seen.add(e.id);
    const art = typeof e.art === "string" && !missingArt.has(e.art) ? e.art : null;
    out.push({ id: e.id, name: typeof e.name === "string" ? e.name : "", art });
  }
  return out;
}

function storedEdits(v: unknown): QueuedCampEdit[] {
  if (!Array.isArray(v)) return [];
  return v.filter((e): e is QueuedCampEdit => isObj(e) && typeof e.id === "string" && typeof e.kind === "string");
}

export function coldLaunchOffline(
  storage: OfflineStorage,
  options: { heroId?: string; crewId?: string | null; householdId?: string } = {},
): ColdLaunchResult {
  try {
    const assetsRaw = storage?.[OFFLINE_STORAGE_KEYS.assets];
    if (assetsRaw === undefined) return failure("not-prepared");
    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    if (bookRaw === undefined) return failure("no-saved-book");
    const a = parse(assetsRaw), b = parse(bookRaw);
    const qRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    const q = qRaw === undefined ? { ok: true as const, value: [] } : parse(qRaw);
    if (!a.ok || !b.ok || !q.ok || !isObj(a.value) || !isObj(b.value)) return failure("corrupt-storage");
    const manifest = a.value as unknown as Partial<AssetManifest>;
    const book = b.value as unknown as SavedBook;
    if (typeof book.householdId !== "string" || !Array.isArray(book.crews)) return failure("corrupt-storage");
    if (options.householdId !== undefined && options.householdId !== book.householdId) return failure("household-changed");

    const heroId = options.heroId ?? book.selectedHeroId ?? null;
    const crewId = options.crewId !== undefined ? options.crewId : (book.selectedCrewId ?? null);
    const crew = book.crews.find((c) => isObj(c) && c.crewId === crewId && (c.heroId === heroId || options.heroId === undefined))
      ?? book.crews.find((c) => isObj(c) && c.crewId === crewId);
    const missingArt = new Set(Array.isArray(manifest.missingArt) ? manifest.missingArt : []);
    const cached = new Set(Array.isArray(manifest.cachedAssets) ? manifest.cachedAssets : []);
    const required = isObj(manifest.requiredAssets) ? manifest.requiredAssets : {};

    const catalog = emptyCatalog();
    let xp = 0; let campLayout: Record<string, unknown> = {};
    if (crew && crewId !== null && isObj(crew.catalog)) {
      const c = crew.catalog;
      catalog.creatures = dedupe(c.creatures, missingArt);
      catalog.settings = dedupe(c.settings, missingArt);
      catalog.friends = dedupe(c.friends, missingArt);
      catalog.campPieces = dedupe(c.campPieces, missingArt);
      catalog.pictures = dedupe(c.pictures, missingArt);
      const buddy = c.buddy;
      if (isObj(buddy)) catalog.buddy = catalog.friends.find((f) => f.id === buddy.id) ?? null;
      xp = typeof crew.xp === "number" ? crew.xp : 0;
      campLayout = isObj(crew.campLayout) ? clone(crew.campLayout) : {};
    }

    const pool = new Map<string, Entry>();
    const pics = catalog.pictures.length ? catalog.pictures : [...catalog.creatures, ...catalog.friends];
    for (const e of pics) pool.set(e.id, e);
    const enough: Record<Game, boolean> = {
      "hide-and-seek": catalog.settings.length >= 1 && catalog.friends.length >= 1,
      "who-am-i": catalog.creatures.length >= 2,
      "whats-missing": catalog.campPieces.length >= 1,
      concentration: pool.size >= 3,
    };
    const games = {} as Record<Game, GameState>;
    for (const id of OFFLINE_GAMES) {
      const missing: string[] = [];
      for (const asset of Array.isArray(required[id]) ? (required[id] as string[]) : []) {
        if ((!cached.has(asset) || missingArt.has(asset)) && !missing.includes(asset)) missing.push(asset);
      }
      if (!enough[id]) games[id] = { available: false, reason: "needs-discoveries", missing };
      else if (missing.length) {
        games[id] = { available: false, reason: missing.some((m) => missingArt.has(m)) ? "missing-artwork" : "needs-download", missing };
      } else games[id] = { available: true, reason: "ready", missing: [] };
    }
    const available = OFFLINE_GAMES.filter((g) => games[g].available);
    return {
      ok: true, status: "restored", heroId, crewId, catalog, games, xp, campLayout,
      queuedCampEdits: storedEdits(q.value), session: freshSession([...available], heroId, crewId),
    };
  } catch {
    return failure("corrupt-storage");
  }
}

export function offlineSessionReduce(session: Session, action: Action): Session {
  const s: Session = { ...session, finished: [...session.finished], replays: { ...session.replays }, available: [...session.available] };
  switch (action.type) {
    case "open-picker":
      if (s.screen === "camp") { s.screen = "picker"; s.message = null; }
      return s;
    case "start":
      if (s.screen !== "picker") return s;
      if (s.available.includes(action.game)) { s.screen = "playing"; s.gameId = action.game; s.message = null; }
      else s.message = "That game isn't ready yet. Pick another one to play!";
      return s;
    case "replay":
      if (s.screen === "playing" && s.gameId) s.replays[s.gameId] += 1;
      return s;
    case "finish":
      if (s.screen === "playing" && s.gameId) {
        if (!s.finished.includes(s.gameId)) s.finished.push(s.gameId);
        s.screen = "picker"; s.gameId = null;
      }
      return s;
    case "handoff":
      if (s.screen === "playing" && s.gameId === "hide-and-seek") s.handoff = true;
      return s;
    case "habitat-match":
      if (s.screen === "playing" && s.gameId === "concentration") s.habitatMatched = true;
      return s;
    case "back":
      if (s.screen === "playing") { s.screen = "picker"; s.gameId = null; }
      else if (s.screen === "picker") { s.screen = "camp"; }
      return s;
    case "exit":
      s.screen = "camp"; s.gameId = null;
      return s;
    default:
      return s;
  }
}

export function queueOfflineCampEdit(storage: OfflineStorage, edit: QueuedCampEdit)
  : { storage: OfflineStorage; queued: boolean; reason?: "gameplay-write-refused" | "duplicate" } {
  const copy = { ...storage };
  if (typeof edit.kind === "string" && edit.kind.startsWith("gameplay:")) {
    return { storage: copy, queued: false, reason: "gameplay-write-refused" };
  }
  const raw = parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]);
  const edits = raw.ok ? storedEdits(raw.value) : [];
  if (edits.some((e) => e.id === edit.id)) return { storage: copy, queued: false, reason: "duplicate" };
  copy[OFFLINE_STORAGE_KEYS.queuedCampEdits] = JSON.stringify([...edits, clone(edit)]);
  return { storage: copy, queued: true };
}

/** Deep equality that ignores object key order; array order counts. */
function sameContent(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameContent(v, b[i]));
  }
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameContent(a[k], b[k]));
  }
  return Object.is(a, b);
}

export function verifyReconnect(before: ColdLaunchResult, storage: OfflineStorage)
  : { ok: boolean; violations: string[]; queuedCampEdits: QueuedCampEdit[] } {
  const violations: string[] = [];
  let edits: QueuedCampEdit[] = [];
  try {
    const q = parse(storage?.[OFFLINE_STORAGE_KEYS.queuedCampEdits]);
    if (q.ok) edits = storedEdits(q.value);
    const book = parse(storage?.[OFFLINE_STORAGE_KEYS.book]);
    const assets = parse(storage?.[OFFLINE_STORAGE_KEYS.assets]);
    if (!book.ok || !assets.ok || !isObj(book.value) || !Array.isArray((book.value as { crews?: unknown }).crews)) {
      violations.push("saved-book-lost");
    } else {
      const crew = ((book.value as unknown as SavedBook).crews).find((c) => isObj(c) && c.crewId === before.crewId);
      if (!crew || (before.heroId !== null && crew.heroId !== before.heroId)) violations.push("crew-isolation");
      else {
        if (crew.xp !== before.xp) violations.push("xp-changed");
        if (!sameContent(crew.campLayout ?? {}, before.campLayout)) violations.push("camp-layout-changed");
      }
    }
    if (before.queuedCampEdits.some((e) => !edits.some((s) => s.id === e.id))) violations.push("queued-camp-edits-lost");
    if (edits.some((e) => e.kind.startsWith("gameplay:"))) violations.push("gameplay-writes-queued");
  } catch {
    if (!violations.includes("saved-book-lost")) violations.push("saved-book-lost");
  }
  return { ok: violations.length === 0, violations, queuedCampEdits: edits };
}

export function recordOfflineChecks(results: Record<string, "passed" | "failed" | "not-run">)
  : { passed: string[]; failed: string[]; notRun: string[]; complete: boolean } {
  const passed: string[] = [], failed: string[] = [], notRun: string[] = [];
  for (const c of OFFLINE_CHECKS) {
    const r = results?.[c];
    if (r === "passed") passed.push(c); else if (r === "failed") failed.push(c); else notRun.push(c);
  }
  return { passed, failed, notRun, complete: passed.length === OFFLINE_CHECKS.length };
}
