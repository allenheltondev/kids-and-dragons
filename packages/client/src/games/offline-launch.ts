/**
 * Cold offline launch for Camp Games (#814, epic #801). Pure core: no fetch,
 * no DOM, no storage globals. Storage arrives as a seeded string map (what
 * `localStorage` would hold), and every function reads or returns new maps
 * without mutating its inputs.
 *
 * The promise this keeps: a family prepares the book once, online, then
 * closes the app and plays on a trip with no signal. Preparation is book +
 * asset manifest only — no game has to have been opened. A cold launch
 * restores purely from those strings, never advertises a game that cannot
 * be played, and never writes gameplay state anywhere. The only write path
 * is `queueOfflineCampEdit`, for legitimate camp edits made outside play.
 */

export type Game = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export const OFFLINE_GAMES: Game[] = ["hide-and-seek", "who-am-i", "whats-missing", "concentration"];

export const OFFLINE_STORAGE_KEYS = {
  book: "camp-games:offline-book:v1",
  assets: "camp-games:offline-assets:v1",
  queuedCampEdits: "camp-games:queued-camp-edits:v1",
} as const;

export const OFFLINE_CHECKS = [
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
] as const;

export type OfflineCheck = (typeof OFFLINE_CHECKS)[number];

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

export interface QueuedCampEdit {
  id: string;
  kind: string;
  payload?: unknown;
}

export interface SavedCrew {
  crewId: string;
  heroId: string;
  xp: number;
  campLayout: Record<string, unknown>;
  catalog: Catalog;
}

export interface SavedBook {
  householdId: string;
  selectedHeroId: string;
  selectedCrewId: string | null;
  crews: SavedCrew[];
  queuedCampEdits: QueuedCampEdit[];
}

export type OfflineStorage = Record<string, string>;

export interface AssetManifest {
  cachedAssets: string[];
  requiredAssets: Partial<Record<Game, string[]>>;
  missingArt?: string[];
}

export type LaunchStatus =
  | "restored"
  | "not-prepared"
  | "no-saved-book"
  | "household-changed"
  | "corrupt-storage";

export type AvailabilityReason = "ready" | "needs-discoveries" | "needs-download" | "missing-artwork";

export interface GameAvailability {
  available: boolean;
  reason: AvailabilityReason;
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

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const asString = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

function emptyCatalog(): Catalog {
  return { creatures: [], settings: [], friends: [], campPieces: [], pictures: [], buddy: null };
}

function emptyGames(): Record<Game, GameAvailability> {
  const out = {} as Record<Game, GameAvailability>;
  for (const game of OFFLINE_GAMES) {
    out[game] = { available: false, reason: "needs-discoveries", missing: [] };
  }
  return out;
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

function failedLaunch(status: LaunchStatus): ColdLaunchResult {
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
  const out: Entry[] = [];
  const seen = new Set<string>();
  for (const raw of asArray(entries)) {
    if (!isRecord(raw)) continue;
    const id = asString(raw["id"]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: asString(raw["name"]) ?? id,
      art: typeof raw["art"] === "string" ? (raw["art"] as string) : null,
    });
  }
  return out;
}

/** Restore one catalog bucket, nulling art the manifest lists as missing. */
function restoreBucket(entries: unknown, missingArt: Set<string>): Entry[] {
  return dedupeEntries(entries).map((entry) =>
    entry.art !== null && missingArt.has(entry.art) ? { ...entry, art: null } : entry,
  );
}

function restoreCatalog(raw: unknown, missingArt: Set<string>): Catalog {
  const source = isRecord(raw) ? raw : {};
  const friends = restoreBucket(source["friends"], missingArt);
  // Buddy survives only while its id is still among the crew's friends;
  // it stays in friends when kept (we take the friend entry itself).
  let buddy: Entry | null = null;
  const rawBuddy = source["buddy"];
  if (isRecord(rawBuddy)) {
    const buddyId = asString(rawBuddy["id"]);
    if (buddyId !== null) buddy = friends.find((f) => f.id === buddyId) ?? null;
  }
  return {
    creatures: restoreBucket(source["creatures"], missingArt),
    settings: restoreBucket(source["settings"], missingArt),
    friends,
    campPieces: restoreBucket(source["campPieces"], missingArt),
    pictures: restoreBucket(source["pictures"], missingArt),
    buddy,
  };
}

function parseJson(raw: string | undefined): { ok: true; value: unknown } | { ok: false } {
  if (raw === undefined) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function restoreQueuedEdits(raw: unknown): QueuedCampEdit[] {
  const out: QueuedCampEdit[] = [];
  for (const item of asArray(raw)) {
    if (!isRecord(item)) continue;
    const id = asString(item["id"]);
    const kind = asString(item["kind"]);
    if (!id || !kind) continue;
    out.push({ id, kind, ...(item["payload"] !== undefined ? { payload: item["payload"] } : {}) });
  }
  return out;
}

/**
 * Prepare the book for offline play, once, online. Serializes the book, the
 * asset manifest and the book's queued camp edits under the three pinned
 * keys. No game needs to have been opened: this is book + manifest only.
 * The input is never mutated.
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

/** Distinct picture ids for concentration: `pictures` when non-empty, else creatures+friends. */
function concentrationPool(catalog: Catalog): Entry[] {
  const pictures = catalog.pictures ?? [];
  if (pictures.length > 0) return pictures;
  return [...catalog.creatures, ...catalog.friends];
}

function distinctPictureIds(entries: Entry[]): Set<string> {
  const ids = new Set<string>();
  for (const entry of entries) ids.add(entry.id);
  return ids;
}

/** Minima over the restored catalog; below them the game is not playable. */
function meetsDiscoveries(catalog: Catalog, game: Game): boolean {
  switch (game) {
    case "hide-and-seek":
      return catalog.settings.length >= 1 && catalog.friends.length >= 1;
    case "who-am-i":
      return catalog.creatures.length >= 2;
    case "whats-missing":
      return catalog.campPieces.length >= 1;
    case "concentration":
      return distinctPictureIds(concentrationPool(catalog)).size >= 3;
  }
}

function availabilityFor(
  catalog: Catalog,
  manifest: AssetManifest,
): Record<Game, GameAvailability> {
  const cached = new Set(manifest.cachedAssets);
  const missingArt = new Set(manifest.missingArt ?? []);
  const out = {} as Record<Game, GameAvailability>;
  for (const game of OFFLINE_GAMES) {
    const required = manifest.requiredAssets[game] ?? [];
    // Asset gaps, in required order, deduped.
    const gaps: string[] = [];
    const seen = new Set<string>();
    for (const asset of required) {
      if (seen.has(asset)) continue;
      seen.add(asset);
      if (!cached.has(asset) || missingArt.has(asset)) gaps.push(asset);
    }
    if (!meetsDiscoveries(catalog, game)) {
      // needs-discoveries wins over asset reasons; missing still lists asset gaps.
      out[game] = { available: false, reason: "needs-discoveries", missing: gaps };
      continue;
    }
    if (gaps.length > 0) {
      const anyMissingArt = gaps.some((asset) => missingArt.has(asset));
      out[game] = {
        available: false,
        reason: anyMissingArt ? "missing-artwork" : "needs-download",
        missing: gaps,
      };
      continue;
    }
    out[game] = { available: true, reason: "ready", missing: [] };
  }
  return out;
}

/**
 * Cold launch, offline, fresh. Restores purely from the seeded storage
 * strings — no fetch, no globals, no prior session. Every failure returns
 * `ok:false` with nothing from the book leaked, and never throws.
 */
export function coldLaunchOffline(
  storage: OfflineStorage,
  options: { heroId?: string; crewId?: string | null; householdId?: string } = {},
): ColdLaunchResult {
  try {
    // Missing assets key ⇒ not-prepared, even if a book is present.
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    if (assetsRaw === undefined) return failedLaunch("not-prepared");
    const assetsParsed = parseJson(assetsRaw);
    if (!assetsParsed.ok) return failedLaunch("corrupt-storage");
    const manifestRaw = assetsParsed.value;
    if (!isRecord(manifestRaw)) return failedLaunch("corrupt-storage");
    const manifest: AssetManifest = {
      cachedAssets: asArray(manifestRaw["cachedAssets"]).filter((a): a is string => typeof a === "string"),
      requiredAssets: isRecord(manifestRaw["requiredAssets"])
        ? (manifestRaw["requiredAssets"] as Partial<Record<Game, string[]>>)
        : {},
      ...(Array.isArray(manifestRaw["missingArt"])
        ? { missingArt: manifestRaw["missingArt"].filter((a): a is string => typeof a === "string") }
        : {}),
    };
    const missingArt = new Set(manifest.missingArt ?? []);

    // Assets present but book key missing ⇒ no-saved-book.
    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    if (bookRaw === undefined) return failedLaunch("no-saved-book");
    const bookParsed = parseJson(bookRaw);
    if (!bookParsed.ok) return failedLaunch("corrupt-storage");
    const book = bookParsed.value;
    if (!isRecord(book)) return failedLaunch("corrupt-storage");

    // Queued camp edits: corrupt JSON here is corrupt-storage too.
    const editsRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    let queuedCampEdits: QueuedCampEdit[] = [];
    if (editsRaw !== undefined) {
      const editsParsed = parseJson(editsRaw);
      if (!editsParsed.ok) return failedLaunch("corrupt-storage");
      queuedCampEdits = restoreQueuedEdits(editsParsed.value);
    }

    const householdId = asString(book["householdId"]);
    // options.householdId given and different from the book's ⇒ household-changed.
    if (options.householdId !== undefined && options.householdId !== householdId) {
      return failedLaunch("household-changed");
    }

    const crews = asArray(book["crews"]).filter(isRecord);
    const selectedCrewId = options.crewId !== undefined
      ? options.crewId
      : (book["selectedCrewId"] === null || book["selectedCrewId"] === undefined
          ? null
          : asString(book["selectedCrewId"]));
    const selectedHeroId = options.heroId !== undefined
      ? options.heroId
      : asString(book["selectedHeroId"]);

    // Find the selected crew. Unknown crew borrows nothing.
    const crew = crews.find((c) => c["crewId"] === selectedCrewId) ?? null;

    let catalog = emptyCatalog();
    let xp = 0;
    let campLayout: Record<string, unknown> = {};
    let heroId: string | null = selectedHeroId;
    let crewId: string | null = selectedCrewId ?? null;

    if (crew) {
      crewId = asString(crew["crewId"]);
      // heroId stays the selected one (options.heroId ?? book.selectedHeroId);
      // the contract pins the default selection to the book's selectedHeroId.
      xp = typeof crew["xp"] === "number" ? crew["xp"] : 0;
      campLayout = isRecord(crew["campLayout"]) ? (crew["campLayout"] as Record<string, unknown>) : {};
      catalog = restoreCatalog(crew["catalog"], missingArt);
    } else {
      // Unknown crew: empty catalog, buddy null, xp 0, games needs-discoveries.
      // Launch is still "restored"; requested hero/crew echoed.
      catalog = emptyCatalog();
      xp = 0;
      campLayout = {};
    }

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
    return failedLaunch("corrupt-storage");
  }
}

const KID_FRIENDLY_UNAVAILABLE: Record<Game, string> = {
  "hide-and-seek": "Visit a place and make a friend first, then come back to play!",
  "who-am-i": "Discover two creatures first, then come back to play!",
  "whats-missing": "Put something in your camp first, then come back to play!",
  concentration: "Discover a few more pictures first, then come back to play!",
};

/**
 * The session journey, pure. The input session is never mutated and no
 * writes of any kind happen here. The session never carries catalog or
 * answer content.
 */
export function offlineSessionReduce(session: Session, action: Action): Session {
  switch (action.type) {
    case "open-picker":
      return session.screen === "camp" ? { ...session, screen: "picker", message: null } : session;
    case "start": {
      if (session.screen === "playing") return session; // already playing: no-op
      if (session.screen !== "picker") return session;
      if (!session.available.includes(action.game)) {
        return { ...session, message: KID_FRIENDLY_UNAVAILABLE[action.game] };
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
      if (session.screen === "playing" && session.gameId === "hide-and-seek") {
        return { ...session, handoff: true };
      }
      return session;
    case "habitat-match":
      if (session.screen === "playing" && session.gameId === "concentration") {
        return { ...session, habitatMatched: true };
      }
      return session;
    case "back":
      if (session.screen === "playing") {
        return { ...session, screen: "picker", gameId: null, message: null };
      }
      if (session.screen === "picker") {
        return { ...session, screen: "camp", message: null };
      }
      return session;
    case "exit":
      return { ...session, screen: "camp", gameId: null, message: null };
  }
}

/**
 * The only write path, and only for legitimate camp edits made outside
 * play. Returns a new storage with the edit appended; the original is
 * unmutated. Re-queueing the same id is idempotent. An edit whose kind
 * starts with "gameplay:" is refused.
 */
export function queueOfflineCampEdit(
  storage: OfflineStorage,
  edit: QueuedCampEdit,
): { storage: OfflineStorage; queued: boolean; reason?: "gameplay-write-refused" | "duplicate" } {
  if (edit.kind.startsWith("gameplay:")) {
    return { storage: { ...storage }, queued: false, reason: "gameplay-write-refused" };
  }
  const raw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
  let existing: QueuedCampEdit[] = [];
  if (raw !== undefined) {
    const parsed = parseJson(raw);
    if (parsed.ok) existing = restoreQueuedEdits(parsed.value);
  }
  if (existing.some((e) => e.id === edit.id)) {
    return { storage: { ...storage }, queued: false, reason: "duplicate" };
  }
  const next: OfflineStorage = {
    ...storage,
    [OFFLINE_STORAGE_KEYS.queuedCampEdits]: JSON.stringify([...existing, edit]),
  };
  return { storage: next, queued: true };
}

/**
 * Deep compare, key-order-insensitive at every nesting level. Array order
 * is content: a reordered array flags.
 */
function deepEqualIgnoringKeyOrder(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualIgnoringKeyOrder(a[i], b[i])) return false;
    }
    return true;
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!(key in b)) return false;
      if (!deepEqualIgnoringKeyOrder(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Reconnect verification. Re-reads storage after play/reconnect and
 * compares against the launch result. Never throws.
 */
export function verifyReconnect(
  before: ColdLaunchResult,
  storage: OfflineStorage,
): { ok: boolean; violations: string[]; queuedCampEdits: QueuedCampEdit[] } {
  const violations: string[] = [];
  try {
    const bookRaw = storage[OFFLINE_STORAGE_KEYS.book];
    const assetsRaw = storage[OFFLINE_STORAGE_KEYS.assets];
    if (bookRaw === undefined || assetsRaw === undefined) {
      violations.push("saved-book-lost");
      return { ok: false, violations, queuedCampEdits: [] };
    }
    const bookParsed = parseJson(bookRaw);
    const assetsParsed = parseJson(assetsRaw);
    if (!bookParsed.ok || !assetsParsed.ok || !isRecord(bookParsed.value)) {
      violations.push("saved-book-lost");
      return { ok: false, violations, queuedCampEdits: [] };
    }
    const book = bookParsed.value;

    // Stored queued edits.
    const editsRaw = storage[OFFLINE_STORAGE_KEYS.queuedCampEdits];
    let storedEdits: QueuedCampEdit[] = [];
    if (editsRaw !== undefined) {
      const editsParsed = parseJson(editsRaw);
      if (editsParsed.ok) storedEdits = restoreQueuedEdits(editsParsed.value);
    }

    // crew-isolation: the launched crew is gone from the stored book or its hero changed.
    const crews = asArray(book["crews"]).filter(isRecord);
    const launchedCrewId = before.crewId;
    const storedCrew = launchedCrewId !== null
      ? crews.find((c) => c["crewId"] === launchedCrewId) ?? null
      : null;
    if (launchedCrewId !== null && !storedCrew) {
      violations.push("crew-isolation");
    } else if (storedCrew && before.heroId !== null) {
      const storedHeroId = asString(storedCrew["heroId"]);
      if (storedHeroId !== before.heroId) violations.push("crew-isolation");
    }

    // xp-changed.
    if (storedCrew) {
      const storedXp = typeof storedCrew["xp"] === "number" ? storedCrew["xp"] : 0;
      if (storedXp !== before.xp) violations.push("xp-changed");
    }

    // camp-layout-changed: deep compare, key-order-insensitive.
    if (storedCrew) {
      const storedLayout = isRecord(storedCrew["campLayout"])
        ? (storedCrew["campLayout"] as Record<string, unknown>)
        : {};
      if (!deepEqualIgnoringKeyOrder(storedLayout, before.campLayout)) {
        violations.push("camp-layout-changed");
      }
    }

    // queued-camp-edits-lost: any launch-time edit id absent from stored edits.
    const storedEditIds = new Set(storedEdits.map((e) => e.id));
    for (const edit of before.queuedCampEdits) {
      if (!storedEditIds.has(edit.id)) {
        violations.push("queued-camp-edits-lost");
        break;
      }
    }

    // gameplay-writes-queued: any stored edit with a gameplay: kind.
    if (storedEdits.some((e) => e.kind.startsWith("gameplay:"))) {
      violations.push("gameplay-writes-queued");
    }

    return { ok: violations.length === 0, violations, queuedCampEdits: storedEdits };
  } catch {
    return { ok: false, violations: ["saved-book-lost"], queuedCampEdits: [] };
  }
}

/**
 * Record which checks actually ran. Absent checks are not-run, never
 * passed. Output order is pinned to OFFLINE_CHECKS order regardless of
 * input key order. `complete` only when every check passed.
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
  return { passed, failed, notRun, complete: failed.length === 0 && notRun.length === 0 };
}
