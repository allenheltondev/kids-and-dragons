/** Cold offline launch for Camp Games (#814). Pure: no fetch, no DOM, no storage globals.
 * Storage is a seeded string map (the contents of localStorage). */
export type Game = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";
export const OFFLINE_GAMES: Game[] = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];
export const OFFLINE_STORAGE_KEYS = {
  book: "camp-games:offline-book:v1",
  assets: "camp-games:offline-assets:v1",
  queuedCampEdits: "camp-games:queued-camp-edits:v1",
} as const;
export const OFFLINE_CHECKS = ["cold-offline-launch", "hide-and-seek", "who-am-i",
  "whats-missing", "concentration", "handoff", "habitat-matching",
  "sparse-book", "missing-artwork", "reconnect-no-game-writes",
  "journal-navigation", "crew-isolation"] as const;

export interface Entry { id: string; name: string; art: string | null }
export interface Catalog { creatures: Entry[]; settings: Entry[]; friends: Entry[]; campPieces: Entry[]; pictures?: Entry[]; buddy: Entry | null }
export interface QueuedCampEdit { id: string; kind: string; payload?: unknown }
export interface SavedCrew { crewId: string; heroId: string; xp: number; campLayout: Record<string, unknown>; catalog: Catalog }
export interface SavedBook { householdId: string; selectedHeroId: string; selectedCrewId: string | null; crews: SavedCrew[]; queuedCampEdits: QueuedCampEdit[] }
export type OfflineStorage = Record<string, string>;
export interface AssetManifest { cachedAssets: string[]; requiredAssets: Partial<Record<Game, string[]>>; missingArt?: string[] }
export type Reason = "ready" | "needs-discoveries" | "needs-download" | "missing-artwork";
export type GameState = { available: boolean; reason: Reason; missing: string[] };
export type LaunchStatus = "restored" | "not-prepared" | "no-saved-book" | "household-changed" | "corrupt-storage";
export interface Session {
  screen: "camp" | "picker" | "playing"; gameId: Game | null; finished: Game[]; replays: Record<Game, number>;
  handoff: boolean; habitatMatched: boolean; available: Game[]; heroId: string | null; crewId: string | null; message: string | null;
}
export type Action = { type: "open-picker" } | { type: "start"; game: Game } | { type: "finish" } | { type: "replay" }
  | { type: "handoff" } | { type: "habitat-match" } | { type: "back" } | { type: "exit" };
export interface ColdLaunchResult {
  ok: boolean; status: LaunchStatus; heroId: string | null; crewId: string | null; catalog: Catalog & { pictures: Entry[] };
  games: Record<Game, GameState>; xp: number; campLayout: Record<string, unknown>; queuedCampEdits: QueuedCampEdit[]; session: Session;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const emptyCatalog = (): ColdLaunchResult["catalog"] => ({ creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null });
const zeroReplays = (): Record<Game, number> => ({ "hide-and-seek": 0, "who-am-i": 0, "whats-missing": 0, concentration: 0 });
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function prepareOfflineBook(input: { book: SavedBook; cachedAssets: string[]; requiredAssets: Partial<Record<Game, string[]>>; missingArt?: string[] }): { storage: OfflineStorage; preparedFor: string } {
  const manifest: AssetManifest = { cachedAssets: [...input.cachedAssets], requiredAssets: clone(input.requiredAssets) };
  if (input.missingArt) manifest.missingArt = [...input.missingArt];
  return {
    storage: {
      [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(input.book),
      [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify(manifest),
      [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(input.book.queuedCampEdits ?? []),
    },
    preparedFor: input.book.householdId,
  };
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

function failure(status: LaunchStatus): ColdLaunchResult {
  return { ok: false, status, heroId: null, crewId: null, catalog: emptyCatalog(), games: evaluate(emptyCatalog(), { cachedAssets: [], requiredAssets: {} }, true), xp: 0, campLayout: {}, queuedCampEdits: [],
    session: freshSession([], null, null) };
}

function evaluate(c: Catalog & { pictures: Entry[] }, m: AssetManifest, forceNone = false): Record<Game, GameState> {
  const cached = new Set(m.cachedAssets); const bad = new Set(m.missingArt ?? []);
  const pool = c.pictures.length ? c.pictures : [...c.creatures, ...c.friends];
  const enough: Record<Game, boolean> = {
    "hide-and-seek": c.settings.length >= 1 && c.friends.length >= 1,
    "who-am-i": c.creatures.length >= 2,
    "whats-missing": c.campPieces.length >= 1,
    concentration: new Set(pool.map((e) => e.id)).size >= 3,
  };
  const out = {} as Record<Game, GameState>;
  for (const g of OFFLINE_GAMES) {
    const req = [...new Set(m.requiredAssets[g] ?? [])];
    const missing = req.filter((a) => !cached.has(a) || bad.has(a));
    if (forceNone || !enough[g]) out[g] = { available: false, reason: "needs-discoveries", missing };
    else if (missing.length) out[g] = { available: false, reason: missing.some((a) => bad.has(a)) ? "missing-artwork" : "needs-download", missing };
    else out[g] = { available: true, reason: "ready", missing: [] };
  }
  return out;
}

function freshSession(available: Game[], heroId: string | null, crewId: string | null): Session {
  return { screen: "camp", gameId: null, finished: [], replays: zeroReplays(), handoff: false, habitatMatched: false, available, heroId, crewId, message: null };
}

function parse(s: string | undefined): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(s as string) }; } catch { return { ok: false }; }
}

export function coldLaunchOffline(storage: OfflineStorage, options?: { heroId?: string; crewId?: string | null; householdId?: string }): ColdLaunchResult {
  try {
    const s = storage ?? {};
    const K = OFFLINE_STORAGE_KEYS;
    if (!(K.assets in s)) return failure("not-prepared");
    if (!(K.book in s)) return failure("no-saved-book");
    const a = parse(s[K.assets]); const b = parse(s[K.book]);
    const q = K.queuedCampEdits in s ? parse(s[K.queuedCampEdits]) : { ok: true as const, value: [] };
    if (!a.ok || !b.ok || !q.ok || !isObj(a.value) || !isObj(b.value)) return failure("corrupt-storage");
    const book = b.value as unknown as SavedBook;
    if (options?.householdId !== undefined && options.householdId !== book.householdId) return failure("household-changed");
    const manifest: AssetManifest = {
      cachedAssets: Array.isArray(a.value.cachedAssets) ? (a.value.cachedAssets as string[]) : [],
      requiredAssets: isObj(a.value.requiredAssets) ? (a.value.requiredAssets as AssetManifest["requiredAssets"]) : {},
      missingArt: Array.isArray(a.value.missingArt) ? (a.value.missingArt as string[]) : [],
    };
    const heroId = options?.heroId ?? book.selectedHeroId ?? null;
    const crewId = options && "crewId" in options ? options.crewId ?? null : book.selectedCrewId ?? null;
    const crews = Array.isArray(book.crews) ? book.crews : [];
    const crew = crews.find((c) => c && c.crewId === crewId);
    const bad = new Set(manifest.missingArt);
    let catalog = emptyCatalog(); let xp = 0; let campLayout: Record<string, unknown> = {};
    if (crew && isObj(crew.catalog)) {
      const cc = crew.catalog;
      const friends = dedupe(cc.friends, bad);
      const bud = cc.buddy && isObj(cc.buddy) ? friends.find((f) => f.id === (cc.buddy as Entry).id) ?? null : null;
      catalog = { creatures: dedupe(cc.creatures, bad), settings: dedupe(cc.settings, bad), friends, campPieces: dedupe(cc.campPieces, bad),
        pictures: dedupe(cc.pictures, bad), buddy: bud ? { ...bud } : null };
    }
    if (crew) { xp = typeof crew.xp === "number" ? crew.xp : 0; campLayout = isObj(crew.campLayout) ? clone(crew.campLayout) : {}; }
    const games = evaluate(catalog, manifest);
    const available = OFFLINE_GAMES.filter((g) => games[g].available);
    return { ok: true, status: "restored", heroId, crewId, catalog, games, xp, campLayout,
      queuedCampEdits: Array.isArray(q.value) ? clone(q.value as QueuedCampEdit[]) : [], session: freshSession(available, heroId, crewId) };
  } catch {
    return failure("corrupt-storage");
  }
}

export function offlineSessionReduce(session: Session, action: Action): Session {
  const s: Session = { ...session, finished: [...session.finished], replays: { ...session.replays }, available: [...session.available] };
  switch (action.type) {
    case "open-picker": if (s.screen === "camp") { s.screen = "picker"; s.message = null; } return s;
    case "start":
      if (s.screen !== "picker") return s;
      if (s.available.includes(action.game)) { s.screen = "playing"; s.gameId = action.game; s.message = null; }
      else s.message = "That game isn't ready yet. Pick another one to play!";
      return s;
    case "replay": if (s.screen === "playing" && s.gameId) s.replays[s.gameId] += 1; return s;
    case "finish":
      if (s.screen === "playing" && s.gameId) { if (!s.finished.includes(s.gameId)) s.finished.push(s.gameId); s.screen = "picker"; s.gameId = null; }
      return s;
    case "handoff": if (s.screen === "playing" && s.gameId === "hide-and-seek") s.handoff = true; return s;
    case "habitat-match": if (s.screen === "playing" && s.gameId === "concentration") s.habitatMatched = true; return s;
    case "back":
      if (s.screen === "playing") { s.screen = "picker"; s.gameId = null; } else if (s.screen === "picker") { s.screen = "camp"; s.message = null; }
      return s;
    case "exit": s.screen = "camp"; s.gameId = null; s.message = null; return s;
    default: return s;
  }
}

export function queueOfflineCampEdit(storage: OfflineStorage, edit: QueuedCampEdit): { storage: OfflineStorage; queued: boolean; reason?: "gameplay-write-refused" | "duplicate" } {
  const next: OfflineStorage = { ...storage };
  if (typeof edit.kind === "string" && edit.kind.startsWith("gameplay:")) return { storage: next, queued: false, reason: "gameplay-write-refused" };
  const p = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits] === undefined ? { ok: true as const, value: [] } : parse(storage[OFFLINE_STORAGE_KEYS.queuedCampEdits]);
  const list = p.ok && Array.isArray(p.value) ? (p.value as QueuedCampEdit[]) : [];
  if (list.some((e) => e.id === edit.id)) return { storage: next, queued: false, reason: "duplicate" };
  next[OFFLINE_STORAGE_KEYS.queuedCampEdits] = JSON.stringify([...list, clone(edit)]);
  return { storage: next, queued: true };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a); const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

export function verifyReconnect(before: ColdLaunchResult, storage: OfflineStorage): { ok: boolean; violations: string[]; queuedCampEdits: QueuedCampEdit[] } {
  const v: string[] = []; let edits: QueuedCampEdit[] = [];
  try {
    const K = OFFLINE_STORAGE_KEYS; const s = storage ?? {};
    const b = parse(s[K.book]); const a = parse(s[K.assets]);
    const q = K.queuedCampEdits in s ? parse(s[K.queuedCampEdits]) : { ok: true as const, value: [] };
    if (q.ok && Array.isArray(q.value)) edits = clone(q.value as QueuedCampEdit[]);
    if (!b.ok || !a.ok || !isObj(b.value) || !isObj(a.value)) v.push("saved-book-lost");
    else {
      const crews = Array.isArray((b.value as { crews?: unknown }).crews) ? (b.value as unknown as SavedBook).crews : [];
      const crew = crews.find((c) => c && c.crewId === before.crewId);
      if (!crew || crew.heroId !== (before.heroId ?? crew.heroId) ) v.push("crew-isolation");
      else {
        if (crew.xp !== before.xp) v.push("xp-changed");
        if (!deepEqual(crew.campLayout ?? {}, before.campLayout)) v.push("camp-layout-changed");
      }
    }
    if (before.queuedCampEdits.some((e) => !edits.some((x) => x.id === e.id))) v.push("queued-camp-edits-lost");
    if (edits.some((e) => typeof e.kind === "string" && e.kind.startsWith("gameplay:"))) v.push("gameplay-writes-queued");
  } catch { if (!v.includes("saved-book-lost")) v.push("saved-book-lost"); }
  return { ok: v.length === 0, violations: v, queuedCampEdits: edits };
}

export function recordOfflineChecks(results: Record<string, "passed" | "failed" | "not-run">): { passed: string[]; failed: string[]; notRun: string[]; complete: boolean } {
  const passed: string[] = []; const failed: string[] = []; const notRun: string[] = [];
  for (const c of OFFLINE_CHECKS) {
    const r = results?.[c];
    if (r === "passed") passed.push(c); else if (r === "failed") failed.push(c); else notRun.push(c);
  }
  return { passed, failed, notRun, complete: passed.length === OFFLINE_CHECKS.length };
}
