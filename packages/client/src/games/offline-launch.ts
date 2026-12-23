/**
 * Cold offline launch for Camp Games (#814, epic #801). Pure core: no fetch,
 * no DOM, no storage globals — storage is passed in as a seeded string map
 * (what `localStorage` would hold). Preparation happens online once; the
 * cold launch restores purely from those strings, and play never writes.
 *
 * The honesty rules, pinned by the issue:
 * - A failure status never leaks book content: empty catalog, no buddy, no
 *   game available, xp 0, empty camp layout, no queued edits.
 * - A sparse book still restores (the journal opens); per-game availability
 *   carries the honesty, and a game is never advertised as playable when it
 *   is not.
 * - Crew isolation: the restored catalog, xp and camp layout come only from
 *   the selected crew. Another crew's entries appear nowhere.
 * - Play writes nothing. `queueOfflineCampEdit` is the only write path, and
 *   it refuses anything whose kind starts with "gameplay:".
 */

export type Game = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export const OFFLINE_GAMES: Game[] = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];

export const OFFLINE_STORAGE_KEYS = {
  book: "camp-games:offline-book:v1",
  assets: "camp-games:offline-assets:v1",
  queuedCampEdits: "camp-games:queued-camp-edits:v1",
} as const;

export const OFFLINE_CHECKS = [
  "cold-offline-launch", "hide-and-seek", "who-am-i",
  "whats-missing", "concentration", "handoff", "habitat-matching",
  "sparse-book", "missing-artwork", "reconnect-no-game-writes",
  "journal-navigation", "crew-isolation",
] as const;

export interface Entry { id: string; name: string; art: string | null }

export interface Catalog {
  creatures: Entry[];
  settings: Entry[];
  friends: Entry[];
  campPieces: Entry[];
  pictures?: Entry[];
  buddy: Entry | null;
}

export interface QueuedCampEdit { id: string; kind: string; payload?: unknown }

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

/** Seeded storage fixture: exactly what `localStorage` would hold. */
export type OfflineStorage = Record<string, string>;

/** The asset manifest stored as JSON under the assets key. */
export interface AssetManifest {
  cachedAssets: string[];
  requiredAssets: Partial<Record<Game, string[]>>;
  missingArt?: string[];
}

export type GameAvailabilityReason = "ready" | "needs-discoveries" | "needs-download" | "missing-artwork";

export interface GameAvailability {
  available: boolean;
  reason: GameAvailabilityReason;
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
  catalog: Catalog;
  games: Record<Game, GameAvailability>;
  xp: number;
  campLayout: Record<string, unknown>;
  queuedCampEdits: QueuedCampEdit[];
  session: Session;
}

type Unknown = Record<string, unknown>;

const isRecord = (value: unknown): value is Unknown =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseJson(raw: string | undefined): { ok: true; value: unknown } | { ok: false } {
  if (raw === undefined) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

/** Deep compare where object key order never matters but array order does. */
function deepEqualUnordered(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    return a.every((value, i) => deepEqualUnordered(value, b[i]));
  }
  if (typeof a === "object") {
    const aObj = a as Unknown;
    const bObj = b as Unknown;
    const aKeys = Object.keys(aObj);
    const bKeys = Object.keys(bObj);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => key in bObj && deepEqualUnordered(aObj[key], bObj[key]));
  }
  return false;
}

function emptyCatalog(): Catalog {
  return { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null };
}

function emptyGames(): Record<Game, GameAvailability> {
  return {
    "hide-and-seek": { available: false, reason: "needs-discoveries", missing: [] },
    "who-am-i": { available: false, reason: "needs-discoveries", missing: [] },
    "whats-missing": { available: false, reason: "needs-discoveries", missing: [] },
    "concentration": { available: false, reason: "needs-discoveries", missing: [] },
  };
}

function freshReplays(): Record<Game, number> {
  return { "hide-and-seek": 0, "who-am-i": 0, "whats-missing": 0, "concentration": 0 };
}

function freshSession(available: Game[], heroId: string | null, crewId: string | null): Session {
  return {
    screen: "camp",
    gameId: null,
    finished: [],
    replays: freshReplays(),
    handoff: false,
    habitatMatched: false,
    available: [...available],
    heroId,
    crewId,
    message: null,
  };
}

function failureResult(status: LaunchStatus): ColdLaunchResult {
  return {
    ok: false,
    status,
    heroId: null,
    crewId: null,
    catalog: emptyCatalog(),
    games: emptyGames(),
    xp: 0,
    campLayout: {},
    queuedCampEdits: [],
    session: freshSession([], null, null),
  };
}

/** Dedupe entries by id, first occurrence wins, order preserved. */
function dedupeEntries(entries: unknown): Entry[] {
  if (!Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const out: Entry[] = [];
  for (const raw of entries) {
    if (!isRecord(raw)) continue;
    const id = typeof raw["id"] === "string" ? raw["id"] : null;
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: typeof raw["name"] === "string" ? raw["name"] : "",
      art: typeof raw["art"] === "string" ? raw["art"] : null,
    });
  }
  return out;
}

/** Apply the manifest's missingArt honestly: art becomes null, never a broken reference. */
function applyMissingArt(entries: Entry[], missingArt: Set<string>): Entry[] {
  return entries.map((entry) =>
    entry.art !== null && missingArt.has(entry.art) ? { ...entry, art: null } : entry,
  );
}

function readQueuedEdits(raw: unknown): QueuedCampEdit[] {
  if (!Array.isArray(raw)) return [];
  const out: QueuedCampEdit[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item["id"] === "string" ? item["id"] : null;
    const kind = typeof item["kind"] === "string" ? item["kind"] : null;
    if (id === null || kind === null) continue;
    out.push({ id, kind, ...(item["payload"] !== undefined ? { payload: item["payload"] } : {}) });
  }
  return out;
}

/**
 * Prepare the book for offline play (online, once). Serializes the book, the
 * asset manifest and the book's queued camp edits under exactly the three
 * pinned keys. No game needs to have been opened: preparation is book +
 * manifest only. The input is never mutated.
 */
export function prepareOfflineBook(input: {
  book: SavedBook;
  cachedAssets: string[];
  requiredAssets: Partial<Record<Game, string[]>>;
  missingArt?: string[];
}): { storage: OfflineStorage; preparedFor: string } {
  const manifest: AssetManifest = {
    cachedAssets: [...input.cachedAssets],
    requiredAssets: { ...input.requiredAssets },
    ...(input.missingArt ? { missingArt: [...input.missingArt] } : {}),
  };
  const storage: OfflineStorage = {
    [OFFLINE_STORAGE_KEYS.book]: JSON.stringify(input.book),
    [OFFLINE_STORAGE_KEYS.assets]: JSON.stringify(manifest),
    [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(input.book.queuedCampEdits ?? []),
  };
  return { storage, preparedFor: input.book.householdId };
}

/** Per-game minima over the restored catalog. Below minima: needs-discoveries. */
function meetsMinima(catalog: Catalog, game: Game): boolean {
  switch (game) {
    case "hide-and-seek":
      return catalog.settings.length >= 1 && catalog.friends.length >= 1;
    case "who-am-i":
      return catalog.creatures.length >= 2;
    case "whats-missing":
      return catalog.campPieces.length >= 1;
    case "concentration": {
      const pool = catalog.pictures && catalog.pictures.length > 0
        ? catalog.pictures
        : [...catalog.creatures, ...catalog.friends];
      return new Set(pool.map((entry) => entry.id)).size >= 3;
    }
  }
}

function availabilityFor(
  catalog: Catalog,
  manifest: AssetManifest,
): Record<Game, GameAvailability> {
  const cached = new Set(manifest.cachedAssets ?? []);
  const missingArt = new Set(manifest.missingArt ?? []);
  const out = {} as Record<Game, GameAvailability>;
  for (const game of OFFLINE_GAMES) {
    const required = manifest.requiredAssets?.[game] ?? [];
    // Asset gaps are always listed, even when discoveries already block the game.
    const seen = new Set<string>();
    const missing: string[] = [];
    for (const asset of required) {
      if (seen.has(asset)) continue;
      seen.add(asset);
      if (!cached.has(asset) || missingArt.has(asset)) missing.push(asset);
    }
    if (!meetsMinima(catalog, game)) {
      out[game] = { available: false, reason: "needs-discoveries", missing };
      continue;
    }
    if (missing.length > 0) {
      const anyMissingArt = missing.some((asset) => missingArt.has(asset));
      out[game] = {
        available: false,
        reason: anyMissingArt ? "missing-artwork" : "needs-download",
        missing,
      };
      continue;
    }
    out[game] = { available: true, reason: "ready", missing: [] };
  }
  return out;
}

/**
 * Cold launch, offline and fresh: restore purely from the seeded storage
 * strings. Never throws; every failure leaks nothing from the book.
 */
export function coldLaunchOffline(
  storage: OfflineStorage,
  options: { heroId?: string; crewId?: string | null; householdId?: string } = {},
): ColdLaunchResult {
  try {
    // Assets key missing means the book was never prepared, even if a book is present.
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    if (assetsRaw === undefined) return failureResult("not-prepared");
    const assetsParsed = parseJson(assetsRaw);
    if (!assetsParsed.ok || !isRecord(assetsParsed.value)) return failureResult("corrupt-storage");
    const manifest = assetsParsed.value as unknown as AssetManifest;

    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    if (bookRaw === undefined) return failureResult("no-saved-book");
    const bookParsed = parseJson(bookRaw);
    if (!bookParsed.ok || !isRecord(bookParsed.value)) return failureResult("corrupt-storage");
    const book = bookParsed.value as unknown as SavedBook;

    // Queued edits: unparseable JSON under any pinned key is corrupt storage.
    const editsRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    let queuedCampEdits: QueuedCampEdit[] = [];
    if (editsRaw !== undefined) {
      const editsParsed = parseJson(editsRaw);
      if (!editsParsed.ok) return failureResult("corrupt-storage");
      queuedCampEdits = readQueuedEdits(editsParsed.value);
    }

    if (options.householdId !== undefined && options.householdId !== book.householdId) {
      return failureResult("household-changed");
    }

    const heroId = options.heroId ?? book.selectedHeroId ?? null;
    const crewId = options.crewId !== undefined ? options.crewId : (book.selectedCrewId ?? null);

    const crews = Array.isArray(book.crews) ? book.crews : [];
    const crew = crews.find((c) => isRecord(c) && c["crewId"] === crewId);

    const missingArt = new Set(
      Array.isArray(manifest.missingArt) ? manifest.missingArt.filter((a): a is string => typeof a === "string") : [],
    );

    let catalog: Catalog = emptyCatalog();
    let xp = 0;
    let campLayout: Record<string, unknown> = {};

    if (crew && isRecord(crew)) {
      const rawCatalog: Unknown = isRecord(crew["catalog"]) ? crew["catalog"] : {};
      const creatures = applyMissingArt(dedupeEntries(rawCatalog["creatures"]), missingArt);
      const settings = applyMissingArt(dedupeEntries(rawCatalog["settings"]), missingArt);
      const friends = applyMissingArt(dedupeEntries(rawCatalog["friends"]), missingArt);
      const campPieces = applyMissingArt(dedupeEntries(rawCatalog["campPieces"]), missingArt);
      const pictures = applyMissingArt(dedupeEntries(rawCatalog["pictures"]), missingArt);

      // Buddy survives only while its id is still among the crew's friends.
      const rawBuddy = isRecord(rawCatalog["buddy"]) ? rawCatalog["buddy"] : null;
      let buddy: Entry | null = null;
      if (rawBuddy) {
        const buddyId = typeof rawBuddy["id"] === "string" ? rawBuddy["id"] : null;
        if (buddyId !== null && friends.some((f) => f.id === buddyId)) {
          const restored = applyMissingArt(
            [{ id: buddyId, name: typeof rawBuddy["name"] === "string" ? rawBuddy["name"] : "", art: typeof rawBuddy["art"] === "string" ? rawBuddy["art"] : null }],
            missingArt,
          )[0]!;
          buddy = restored;
        }
      }

      catalog = { creatures, settings, friends, campPieces, pictures, buddy };
      xp = typeof crew["xp"] === "number" ? crew["xp"] : 0;
      campLayout = isRecord(crew["campLayout"]) ? (crew["campLayout"] as Record<string, unknown>) : {};
    }
    // Unknown crew borrows nothing: empty catalog, buddy null, xp 0 — but the
    // launch still restores and echoes the requested hero/crew.

    const games = availabilityFor(catalog, manifest);
    const available = OFFLINE_GAMES.filter((game) => games[game].available);

    return {
      ok: true,
      status: "restored",
      heroId,
      crewId,
      catalog,
      games,
      xp,
      campLayout,
      queuedCampEdits,
      session: freshSession(available, heroId, crewId),
    };
  } catch {
    return failureResult("corrupt-storage");
  }
}

/** Kid-friendly refusal messages: never name undiscovered or other-crew content. */
const UNAVAILABLE_MESSAGE =
  "This game is not ready yet. Keep exploring on your adventures, then come back to play!";

/**
 * The session journey, pure: the input session is never mutated and nothing
 * is written anywhere. The session never carries catalog or answer content.
 */
export function offlineSessionReduce(session: Session, action: Action): Session {
  switch (action.type) {
    case "open-picker":
      return session.screen === "camp" ? { ...session, screen: "picker" } : session;
    case "start": {
      if (session.screen === "playing") return session; // same or different game: no-op
      if (session.screen !== "picker") return session;
      if (!session.available.includes(action.game)) {
        return { ...session, message: UNAVAILABLE_MESSAGE };
      }
      return { ...session, screen: "playing", gameId: action.game, message: null };
    }
    case "replay": {
      if (session.screen !== "playing" || session.gameId === null) return session;
      const game = session.gameId;
      return { ...session, replays: { ...session.replays, [game]: (session.replays[game] ?? 0) + 1 } };
    }
    case "finish": {
      if (session.screen !== "playing" || session.gameId === null) return session;
      const game = session.gameId;
      const finished = session.finished.includes(game) ? session.finished : [...session.finished, game];
      return { ...session, screen: "picker", gameId: null, finished };
    }
    case "handoff":
      return session.screen === "playing" && session.gameId === "hide-and-seek"
        ? { ...session, handoff: true }
        : session;
    case "habitat-match":
      return session.screen === "playing" && session.gameId === "concentration"
        ? { ...session, habitatMatched: true }
        : session;
    case "back": {
      if (session.screen === "playing") return { ...session, screen: "picker", gameId: null };
      if (session.screen === "picker") return { ...session, screen: "camp" };
      return session;
    }
    case "exit":
      return { ...session, screen: "camp", gameId: null };
  }
}

/**
 * The only write path, and only for legitimate camp edits made outside play.
 * Returns a new storage; the original is never mutated. Gameplay writes are
 * refused; re-queueing the same edit id is idempotent.
 */
export function queueOfflineCampEdit(
  storage: OfflineStorage,
  edit: QueuedCampEdit,
): { storage: OfflineStorage; queued: boolean; reason?: "gameplay-write-refused" | "duplicate" } {
  if (typeof edit?.kind === "string" && edit.kind.startsWith("gameplay:")) {
    return { storage, queued: false, reason: "gameplay-write-refused" };
  }
  const raw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
  let existing: QueuedCampEdit[] = [];
  if (raw !== undefined) {
    const parsed = parseJson(raw);
    if (parsed.ok) existing = readQueuedEdits(parsed.value);
  }
  if (existing.some((e) => e.id === edit.id)) {
    return { storage, queued: false, reason: "duplicate" };
  }
  const next = [...existing, edit];
  return {
    storage: { ...storage, [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify(next) },
    queued: true,
  };
}

/**
 * Reconnect verification: re-read storage after play and compare against the
 * launch result. Never throws. `ok` iff there are no violations.
 */
export function verifyReconnect(
  before: ColdLaunchResult,
  storage: OfflineStorage,
): { ok: boolean; violations: string[]; queuedCampEdits: QueuedCampEdit[] } {
  const violations: string[] = [];
  try {
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    const assetsParsed = parseJson(assetsRaw);
    const bookParsed = parseJson(bookRaw);
    const bookOk = bookRaw !== undefined && bookParsed.ok && isRecord(bookParsed.value);
    const assetsOk = assetsRaw !== undefined && assetsParsed.ok && isRecord(assetsParsed.value);

    if (!bookOk || !assetsOk) {
      violations.push("saved-book-lost");
    } else {
      const book = bookParsed.value as Unknown;
      const crews = Array.isArray(book["crews"]) ? book["crews"] : [];
      const crew = crews.find(
        (c) => isRecord(c) && c["crewId"] === before.crewId,
      );
      if (!crew || !isRecord(crew)) {
        violations.push("crew-isolation");
      } else {
        if (crew["heroId"] !== before.heroId) violations.push("crew-isolation");
        const xp = typeof crew["xp"] === "number" ? crew["xp"] : 0;
        if (xp !== before.xp) violations.push("xp-changed");
        const layout = isRecord(crew["campLayout"]) ? crew["campLayout"] : {};
        if (!deepEqualUnordered(layout, before.campLayout)) violations.push("camp-layout-changed");
      }
    }

    // Queued camp edits, read independently of the book.
    const editsRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    let storedEdits: QueuedCampEdit[] = [];
    if (editsRaw !== undefined) {
      const editsParsed = parseJson(editsRaw);
      if (editsParsed.ok) storedEdits = readQueuedEdits(editsParsed.value);
    }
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

/**
 * Record which checks actually ran. Absent checks are not-run, never passed;
 * output order is pinned to OFFLINE_CHECKS regardless of input key order.
 * Browser and phone checks not actually run must be recorded not-run — this
 * core does not run them.
 */
export function recordOfflineChecks(
  results: Record<string, "passed" | "failed" | "not-run">,
): { passed: string[]; failed: string[]; notRun: string[]; complete: boolean } {
  const passed: string[] = [];
  const failed: string[] = [];
  const notRun: string[] = [];
  for (const check of OFFLINE_CHECKS) {
    const status = results[check];
    if (status === "passed") passed.push(check);
    else if (status === "failed") failed.push(check);
    else notRun.push(check);
  }
  return { passed, failed, notRun, complete: passed.length === OFFLINE_CHECKS.length };
}
