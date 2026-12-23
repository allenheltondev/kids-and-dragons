/**
 * Cold offline launch for Camp Games (#814, epic #801). Pure core: no fetch,
 * no DOM, no storage globals — storage is a seeded string map (what
 * `localStorage` would hold), and every function reads or returns new
 * values, never mutating its inputs.
 *
 * The journey it proves: a family prepares the book once, online
 * (`prepareOfflineBook`), closes the app, and later opens it fresh with no
 * signal (`coldLaunchOffline`). The launch restores only what the seeded
 * strings hold — the selected crew's catalog, xp and camp layout, the queued
 * camp edits — and says honestly, per game, whether it can be played
 * (`needs-discoveries`, `needs-download`, `missing-artwork`) rather than
 * advertising a game that cannot run. Play itself (`offlineSessionReduce`)
 * never writes anywhere: the only write path is `queueOfflineCampEdit`, for
 * legitimate camp edits made outside play, and it refuses `gameplay:` kinds.
 * `verifyReconnect` re-reads storage after play and names any violation.
 *
 * Spoiler rule, as in camp-game-catalog.ts: another crew's entries never
 * appear, an unknown crew borrows nothing, and an entry whose art the
 * manifest lists as missing is restored with `art: null` — an honest gap,
 * never a blank or broken reference.
 */

export type Game = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export const OFFLINE_GAMES: Game[] = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];

export const OFFLINE_STORAGE_KEYS = {
  book: "camp-games:offline-book:v1",
  assets: "camp-games:offline-assets:v1",
  queuedCampEdits: "camp-games:queued-camp-edits:v1",
} as const;

export const OFFLINE_CHECKS: string[] = [
  "cold-offline-launch",
  "hide-and-seek",
  "who-am-i",
  "whats-missing",
  "concentration",
  "handoff",
  "habitat-matching",
  "sparse-book",
  "missing-artwork",
  "reconnect-no-game-writes",
  "journal-navigation",
  "crew-isolation",
];

export interface Entry {
  id: string;
  name: string;
  art: string | null;
}

export interface Catalog {
  creatures: Entry[];
  settings: Entry[];
  friends: Entry[];
  campPieces: Entry[];
  pictures?: Entry[];
  buddy: Entry | null;
}

/** The restored catalog: `pictures` is always present, possibly empty. */
export interface RestoredCatalog extends Catalog {
  pictures: Entry[];
}

export interface QueuedCampEdit {
  id: string;
  kind: string;
  payload?: unknown;
}

export interface SavedBook {
  householdId: string;
  selectedHeroId: string;
  selectedCrewId: string | null;
  crews: {
    crewId: string;
    heroId: string;
    xp: number;
    campLayout: Record<string, unknown>;
    catalog: Catalog;
  }[];
  queuedCampEdits: QueuedCampEdit[];
}

/** Seeded storage fixture: what `localStorage` would hold, as strings. */
export type OfflineStorage = Record<string, string>;

export interface AssetManifest {
  cachedAssets: string[];
  requiredAssets: Partial<Record<Game, string[]>>;
  missingArt?: string[];
}

export type GameReason = "ready" | "needs-discoveries" | "needs-download" | "missing-artwork";

export interface GameStatus {
  available: boolean;
  reason: GameReason;
  missing: string[];
}

export interface Session {
  screen: "camp" | "picker" | "playing";
  gameId: Game | null;
  finished: Game[];
  replays: Record<Game, number>;
  handoff: boolean;
  habitatMatched: boolean;
  available: Game[];
  heroId: string | null;
  crewId: string | null;
  message: string | null;
}

export type Action =
  | { type: "open-picker" }
  | { type: "start"; game: Game }
  | { type: "finish" }
  | { type: "replay" }
  | { type: "handoff" }
  | { type: "habitat-match" }
  | { type: "back" }
  | { type: "exit" };

export type LaunchStatus =
  | "restored"
  | "not-prepared"
  | "no-saved-book"
  | "household-changed"
  | "corrupt-storage";

export interface ColdLaunchResult {
  ok: boolean;
  status: LaunchStatus;
  heroId: string | null;
  crewId: string | null;
  catalog: RestoredCatalog;
  games: Record<Game, GameStatus>;
  xp: number;
  campLayout: Record<string, unknown>;
  queuedCampEdits: QueuedCampEdit[];
  session: Session;
}

/* ------------------------------------------------------------------ */
/* Small tolerant readers. Storage is untrusted: a hand-edited or      */
/* half-written value reads as empty or corrupt, never throws.         */
/* ------------------------------------------------------------------ */

type Unknown = Record<string, unknown>;

const isRecord = (value: unknown): value is Unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function tryParse(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function validEdits(value: unknown): QueuedCampEdit[] {
  if (!Array.isArray(value)) return [];
  const out: QueuedCampEdit[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const id = asString(item["id"]);
    const kind = asString(item["kind"]);
    if (id === null || kind === null) continue;
    out.push(
      item["payload"] === undefined
        ? { id, kind }
        : { id, kind, payload: item["payload"] },
    );
  }
  return out;
}

/** Deep compare, object-key-order-insensitive at every nesting level.
 *  Array order is content: a reordered array is a change. */
function deepEqualUnordered(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => deepEqualUnordered(v, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqualUnordered(a[k], b[k]),
    );
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Prepare (online, once).                                              */
/* ------------------------------------------------------------------ */

export function prepareOfflineBook(input: {
  book: SavedBook;
  cachedAssets: string[];
  requiredAssets: Partial<Record<Game, string[]>>;
  missingArt?: string[];
}): { storage: OfflineStorage; preparedFor: string } {
  const manifest: AssetManifest = {
    cachedAssets: input.cachedAssets,
    requiredAssets: input.requiredAssets,
    ...(input.missingArt !== undefined ? { missingArt: input.missingArt } : {}),
  };
  const storage: OfflineStorage = {
    [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(input.book),
    [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify(manifest),
    [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(
      Array.isArray(input.book.queuedCampEdits) ? input.book.queuedCampEdits : [],
    ),
  };
  return { storage, preparedFor: input.book.householdId };
}

/* ------------------------------------------------------------------ */
/* Cold launch (offline, fresh).                                        */
/* ------------------------------------------------------------------ */

interface ParsedCrew {
  crewId: string;
  heroId: string | null;
  xp: number;
  campLayout: Record<string, unknown>;
  catalog: unknown;
}

interface ParsedBook {
  householdId: string;
  selectedHeroId: string | null;
  selectedCrewId: string | null;
  crews: ParsedCrew[];
  queuedCampEdits: unknown;
}

interface ParsedManifest {
  cached: Set<string>;
  required: Partial<Record<Game, string[]>>;
  missingArt: Set<string>;
}

function parseBook(value: unknown): ParsedBook | null {
  if (!isRecord(value)) return null;
  if (typeof value["householdId"] !== "string") return null;
  if (!Array.isArray(value["crews"])) return null;
  const crews: ParsedCrew[] = [];
  for (const raw of value["crews"]) {
    if (!isRecord(raw)) continue;
    const crewId = asString(raw["crewId"]);
    if (crewId === null) continue;
    crews.push({
      crewId,
      heroId: asString(raw["heroId"]),
      xp: typeof raw["xp"] === "number" && Number.isFinite(raw["xp"]) ? raw["xp"] : 0,
      campLayout: isRecord(raw["campLayout"]) ? raw["campLayout"] : {},
      catalog: raw["catalog"],
    });
  }
  return {
    householdId: value["householdId"],
    selectedHeroId: asString(value["selectedHeroId"]),
    selectedCrewId: asString(value["selectedCrewId"]),
    crews,
    queuedCampEdits: value["queuedCampEdits"],
  };
}

function parseManifest(value: unknown): ParsedManifest | null {
  if (!isRecord(value)) return null;
  const required: Partial<Record<Game, string[]>> = {};
  const rawRequired = value["requiredAssets"];
  if (isRecord(rawRequired)) {
    for (const game of OFFLINE_GAMES) {
      const list = rawRequired[game];
      if (Array.isArray(list)) {
        required[game] = list.filter((a): a is string => typeof a === "string");
      }
    }
  }
  return {
    cached: new Set(asStringArray(value["cachedAssets"])),
    required,
    missingArt: new Set(asStringArray(value["missingArt"])),
  };
}

function emptyCatalog(): RestoredCatalog {
  return { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null };
}

function freshSession(available: Game[], heroId: string | null, crewId: string | null): Session {
  const replays = {} as Record<Game, number>;
  for (const game of OFFLINE_GAMES) replays[game] = 0;
  return {
    screen: "camp",
    gameId: null,
    finished: [],
    replays,
    handoff: false,
    habitatMatched: false,
    available: [...available],
    heroId,
    crewId,
    message: null,
  };
}

function unavailableGames(): Record<Game, GameStatus> {
  const out = {} as Record<Game, GameStatus>;
  for (const game of OFFLINE_GAMES) {
    out[game] = { available: false, reason: "needs-discoveries", missing: [] };
  }
  return out;
}

function failure(status: LaunchStatus): ColdLaunchResult {
  return {
    ok: false,
    status,
    heroId: null,
    crewId: null,
    catalog: emptyCatalog(),
    games: unavailableGames(),
    xp: 0,
    campLayout: {},
    queuedCampEdits: [],
    session: freshSession([], null, null),
  };
}

/** One bucket, deduped by id (first occurrence wins, order preserved),
 *  with missing artwork nulled honestly. */
function restoreEntries(raw: unknown, missingArt: Set<string>): Entry[] {
  const out: Entry[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = asString(item["id"]);
    const name = asString(item["name"]);
    if (id === null || name === null || seen.has(id)) continue;
    seen.add(id);
    const rawArt = item["art"];
    let art: string | null = typeof rawArt === "string" && rawArt.length > 0 ? rawArt : null;
    if (art !== null && missingArt.has(art)) art = null;
    out.push({ id, name, art });
  }
  return out;
}

function restoreCatalog(raw: unknown, missingArt: Set<string>): RestoredCatalog {
  const c = isRecord(raw) ? raw : {};
  const friends = restoreEntries(c["friends"], missingArt);
  let buddy: Entry | null = null;
  const rawBuddy = c["buddy"];
  if (isRecord(rawBuddy)) {
    const id = asString(rawBuddy["id"]);
    const name = asString(rawBuddy["name"]);
    // A buddy who is no longer one of the crew's friends is dropped, never
    // substituted; kept, it stays in `friends` as well.
    if (id !== null && name !== null && friends.some((f) => f.id === id)) {
      const rawArt = rawBuddy["art"];
      let art: string | null = typeof rawArt === "string" && rawArt.length > 0 ? rawArt : null;
      if (art !== null && missingArt.has(art)) art = null;
      buddy = { id, name, art };
    }
  }
  return {
    creatures: restoreEntries(c["creatures"], missingArt),
    settings: restoreEntries(c["settings"], missingArt),
    friends,
    campPieces: restoreEntries(c["campPieces"], missingArt),
    pictures: restoreEntries(c["pictures"], missingArt),
    buddy,
  };
}

function meetsMinima(catalog: RestoredCatalog, game: Game): boolean {
  switch (game) {
    case "hide-and-seek":
      return catalog.settings.length >= 1 && catalog.friends.length >= 1;
    case "who-am-i":
      return catalog.creatures.length >= 2;
    case "whats-missing":
      return catalog.campPieces.length >= 1;
    case "concentration": {
      const pool =
        catalog.pictures.length > 0
          ? catalog.pictures
          : [...catalog.creatures, ...catalog.friends];
      return new Set(pool.map((e) => e.id)).size >= 3;
    }
  }
}

function computeGames(catalog: RestoredCatalog, manifest: ParsedManifest): Record<Game, GameStatus> {
  const out = {} as Record<Game, GameStatus>;
  for (const game of OFFLINE_GAMES) {
    // Asset gaps are listed even when discoveries are the blocking reason.
    const required = manifest.required[game] ?? [];
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const asset of required) {
      if (seen.has(asset)) continue;
      if (!manifest.cached.has(asset) || manifest.missingArt.has(asset)) {
        seen.add(asset);
        missing.push(asset);
      }
    }
    if (!meetsMinima(catalog, game)) {
      out[game] = { available: false, reason: "needs-discoveries", missing };
    } else if (missing.length > 0) {
      out[game] = {
        available: false,
        reason: missing.some((a) => manifest.missingArt.has(a)) ? "missing-artwork" : "needs-download",
        missing,
      };
    } else {
      out[game] = { available: true, reason: "ready", missing: [] };
    }
  }
  return out;
}

/** The stored book, when the book key holds a readable one; else null. */
function readStoredBook(storage: OfflineStorage): ParsedBook | null {
  const raw = storage[OFFLINE_STORAGE_KEYS.book];
  if (raw === undefined) return null;
  const parsed = tryParse(raw);
  if (!parsed.ok) return null;
  return parseBook(parsed.value);
}

/**
 * The queued camp edits a storage holds: the queued-edits key when present
 * (it is the live queue — `queueOfflineCampEdit` writes only it), else the
 * book's own embedded copy, else none. `corrupt` means the key was present
 * but unreadable.
 */
function readQueuedEdits(
  storage: OfflineStorage,
  book: ParsedBook | null,
): { edits: QueuedCampEdit[]; corrupt: boolean } {
  const raw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
  if (raw !== undefined) {
    const parsed = tryParse(raw);
    if (!parsed.ok || !Array.isArray(parsed.value)) return { edits: [], corrupt: true };
    return { edits: validEdits(parsed.value), corrupt: false };
  }
  if (book) return { edits: validEdits(book.queuedCampEdits), corrupt: false };
  return { edits: [], corrupt: false };
}

export function coldLaunchOffline(
  storage: OfflineStorage,
  options: { heroId?: string; crewId?: string | null; householdId?: string } = {},
): ColdLaunchResult {
  try {
    // The assets key first: without it there is nothing prepared, even if a
    // book is present.
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    if (assetsRaw === undefined) return failure("not-prepared");
    const assetsParsed = tryParse(assetsRaw);
    if (!assetsParsed.ok) return failure("corrupt-storage");
    const manifest = parseManifest(assetsParsed.value);
    if (manifest === null) return failure("corrupt-storage");

    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    if (bookRaw === undefined) return failure("no-saved-book");
    const bookParsed = tryParse(bookRaw);
    if (!bookParsed.ok) return failure("corrupt-storage");
    const book = parseBook(bookParsed.value);
    if (book === null) return failure("corrupt-storage");

    const queued = readQueuedEdits(storage, book);
    if (queued.corrupt) return failure("corrupt-storage");

    if (options.householdId !== undefined && options.householdId !== book.householdId) {
      return failure("household-changed");
    }

    // The selection: the book's saved hero/crew, overridden by the options.
    const heroId = options.heroId !== undefined ? options.heroId : book.selectedHeroId;
    const crewId = options.crewId !== undefined ? options.crewId : book.selectedCrewId;

    // Only the selected crew lends anything. An unknown crew borrows
    // nothing — no other crew's entries appear anywhere in the result.
    const crew = book.crews.find((c) => c.crewId === crewId) ?? null;
    const catalog = crew ? restoreCatalog(crew.catalog, manifest.missingArt) : emptyCatalog();
    const games = computeGames(catalog, manifest);
    const available = OFFLINE_GAMES.filter((g) => games[g].available);

    return {
      ok: true,
      status: "restored",
      heroId,
      crewId,
      catalog,
      games,
      xp: crew ? crew.xp : 0,
      campLayout: crew ? crew.campLayout : {},
      queuedCampEdits: queued.edits,
      session: freshSession(available, heroId, crewId),
    };
  } catch {
    return failure("corrupt-storage");
  }
}

/* ------------------------------------------------------------------ */
/* Session journey. Pure: the input session is never mutated, and      */
/* nothing here writes of any kind.                                     */
/* ------------------------------------------------------------------ */

const NOT_READY_MESSAGE: Record<Game, string> = {
  "hide-and-seek": "Hide and Seek is not ready yet. Ask a grown-up to help get it ready, then come back to play!",
  "who-am-i": "Who Am I? is not ready yet. Ask a grown-up to help get it ready, then come back to play!",
  "whats-missing": "What's Missing? is not ready yet. Ask a grown-up to help get it ready, then come back to play!",
  concentration: "Creature Concentration is not ready yet. Ask a grown-up to help get it ready, then come back to play!",
};

export function offlineSessionReduce(session: Session, action: Action): Session {
  switch (action.type) {
    case "open-picker":
      if (session.screen === "playing") return session;
      return { ...session, screen: "picker", message: null };
    case "start": {
      if (session.screen === "playing") return session; // same or different game: no-op
      if (session.screen !== "picker") return session;
      if (!session.available.includes(action.game)) {
        // Refused honestly: a kid-friendly word that names no undiscovered
        // or other-crew content.
        return { ...session, screen: "picker", gameId: null, message: NOT_READY_MESSAGE[action.game] };
      }
      return { ...session, screen: "playing", gameId: action.game, message: null };
    }
    case "replay": {
      if (session.screen !== "playing" || session.gameId === null) return session;
      const game = session.gameId;
      return {
        ...session,
        replays: { ...session.replays, [game]: (session.replays[game] ?? 0) + 1 },
      };
    }
    case "finish": {
      if (session.screen !== "playing" || session.gameId === null) return session;
      const game = session.gameId;
      const finished = session.finished.includes(game)
        ? session.finished
        : [...session.finished, game];
      return { ...session, screen: "picker", gameId: null, finished, message: null };
    }
    case "handoff":
      if (session.screen !== "playing" || session.gameId !== "hide-and-seek") return session;
      return { ...session, handoff: true };
    case "habitat-match":
      if (session.screen !== "playing" || session.gameId !== "concentration") return session;
      return { ...session, habitatMatched: true };
    case "back":
      if (session.screen === "playing") {
        return { ...session, screen: "picker", gameId: null, message: null };
      }
      if (session.screen === "picker") {
        return { ...session, screen: "camp", gameId: null, message: null };
      }
      return session;
    case "exit":
      return { ...session, screen: "camp", gameId: null, message: null };
  }
}

/* ------------------------------------------------------------------ */
/* The only write path: legitimate camp edits made outside play.       */
/* ------------------------------------------------------------------ */

export function queueOfflineCampEdit(
  storage: OfflineStorage,
  edit: QueuedCampEdit,
): { storage: OfflineStorage; queued: boolean; reason?: "gameplay-write-refused" | "duplicate" } {
  // Gameplay never writes: an edit whose kind says it came from play is
  // refused outright, and the storage is left unchanged in content.
  if (typeof edit?.kind === "string" && edit.kind.startsWith("gameplay:")) {
    return { storage, queued: false, reason: "gameplay-write-refused" };
  }
  const current = readQueuedEdits(storage, readStoredBook(storage));
  const existing = current.corrupt ? [] : current.edits;
  if (existing.some((e) => e.id === edit.id)) {
    return { storage, queued: false, reason: "duplicate" };
  }
  const next: OfflineStorage = {
    ...storage,
    [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify([...existing, edit]),
  };
  return { storage: next, queued: true };
}

/* ------------------------------------------------------------------ */
/* Reconnect verification.                                              */
/* ------------------------------------------------------------------ */

export function verifyReconnect(
  before: ColdLaunchResult,
  storage: OfflineStorage,
): { ok: boolean; violations: string[]; queuedCampEdits: QueuedCampEdit[] } {
  const violations: string[] = [];
  try {
    const book = readStoredBook(storage);
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    let assetsOk = false;
    if (assetsRaw !== undefined) {
      const parsed = tryParse(assetsRaw);
      if (parsed.ok && parseManifest(parsed.value) !== null) assetsOk = true;
    }

    if (book === null || !assetsOk) violations.push("saved-book-lost");

    // The launched crew must still be there, with the same hero. Each
    // condition is checked independently; the crew-scoped checks need a
    // readable book and a crew that is actually found.
    let crew: ParsedCrew | null = null;
    if (book !== null && before.crewId !== null) {
      crew = book.crews.find((c) => c.crewId === before.crewId) ?? null;
      if (crew === null) {
        violations.push("crew-isolation");
      } else if (before.heroId !== null && crew.heroId !== before.heroId) {
        violations.push("crew-isolation");
      }
    }
    if (crew !== null) {
      if (crew.xp !== before.xp) violations.push("xp-changed");
      if (!deepEqualUnordered(crew.campLayout, before.campLayout)) {
        violations.push("camp-layout-changed");
      }
    }

    // Every edit the launch restored must still be queued; extra legitimate
    // edits are fine. Gameplay writes are never legitimate.
    const queued = readQueuedEdits(storage, book);
    const storedEdits = queued.corrupt ? [] : queued.edits;
    const storedIds = new Set(storedEdits.map((e) => e.id));
    if (before.queuedCampEdits.some((e) => !storedIds.has(e.id))) {
      violations.push("queued-camp-edits-lost");
    }
    if (storedEdits.some((e) => e.kind.startsWith("gameplay:"))) {
      violations.push("gameplay-writes-queued");
    }

    return { ok: violations.length === 0, violations, queuedCampEdits: storedEdits };
  } catch {
    return { ok: false, violations: ["saved-book-lost"], queuedCampEdits: [] };
  }
}

/* ------------------------------------------------------------------ */
/* Record honestly.                                                     */
/* ------------------------------------------------------------------ */

export function recordOfflineChecks(results: Record<string, "passed" | "failed" | "not-run">): {
  passed: string[];
  failed: string[];
  notRun: string[];
  complete: boolean;
} {
  const passed: string[] = [];
  const failed: string[] = [];
  const notRun: string[] = [];
  // Output order is the pinned OFFLINE_CHECKS order, whatever order the
  // input object's keys happen to be in. Absent checks are not-run, never
  // passed.
  for (const check of OFFLINE_CHECKS) {
    const result = results[check];
    if (result === "passed") passed.push(check);
    else if (result === "failed") failed.push(check);
    else notRun.push(check);
  }
  return { passed, failed, notRun, complete: passed.length === OFFLINE_CHECKS.length };
}
