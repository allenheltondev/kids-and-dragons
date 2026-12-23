/**
 * The Camp Games picker and its shared round shell (#803, epic #801, on the
 * #802 catalog).
 *
 * Four games are declared here (`CAMP_GAMES`), each with the words and the
 * picture the picker shows. None of them has its play screen yet — the shell
 * lands first, and a sample game in the tests stands in for one, so this file
 * deliberately contains no game logic of its own. What it provides is the
 * shared way every game declares itself:
 *
 *   - **Availability** (`gameAvailability`): a pure projection of the #802
 *     catalog into per-game `{...game, available, reason, message}`. Each game
 *     has a minimum pool it needs (a visited setting and a friend, two
 *     creatures, a camp piece, three distinct pictures); when the pool is
 *     short the reason is `needs-discoveries` and the message says so in a
 *     kid's words, naming no undiscovered content. Offline, a game whose art
 *     was never saved says `needs-download` instead. A game whose play is not
 *     finished is omitted in production and shown unavailable elsewhere, so
 *     the shell can land before any game does.
 *   - **The round shell** (`initialGameShell` / `gameShellReduce`): a pure
 *     reducer holding which screen the child is on (camp, picker, playing),
 *     which game and round, the book context (hero and crew) to return to,
 *     the round actions still pending, and a message. Back walks
 *     playing→picker→camp without losing the context; a repeated start of the
 *     playing game is a no-op; exit, replay and a crew change clear the
 *     pending round actions so nothing leaks into the next round.
 *
 * Nothing here fetches, writes or mutates: the catalog is read, never
 * changed, and the reducer is a pure function of state and action.
 */

import hideAndSeekArt from "../assets/painted/play_tiptoe_thorns.webp";
import whoAmIArt from "../assets/painted/play_stroke_nose.webp";
import whatsMissingArt from "../assets/painted/trophy.webp";
import concentrationArt from "../assets/painted/play_pinecones.webp";

/** One camp game as the picker declares it: the words and picture a child sees. */
export interface CampGame {
  id: string;
  title: string;
  blurb: string;
  /** The illustrated choice's picture (a bundled painted asset). */
  art: string;
}

/**
 * The four camp games, in the order the picker shows them. Their play screens
 * land in later issues; until then they are declared here so the shell, the
 * picker and the availability words can land first.
 */
export const CAMP_GAMES: readonly CampGame[] = [
  {
    id: "hide-and-seek",
    title: "Hide and Seek",
    blurb: "Someone is hiding near the camp. Can you find them?",
    art: hideAndSeekArt,
  },
  {
    id: "who-am-i",
    title: "Who Am I?",
    blurb: "A creature gives you clues. Guess who it is!",
    art: whoAmIArt,
  },
  {
    id: "whats-missing",
    title: "What's Missing?",
    blurb: "Look at your camp treasures. One has gone missing!",
    art: whatsMissingArt,
  },
  {
    id: "concentration",
    title: "Concentration",
    blurb: "Turn over two pictures at a time. Find the pairs!",
    art: concentrationArt,
  },
];

/**
 * Ids of the games whose play is finished and may be offered in production.
 * Empty while the shell lands first (#803): every game is unfinished, so
 * production hides them all and elsewhere they show as still being built.
 * A game is added here by the issue that finishes its play screen.
 */
export const FINISHED_CAMP_GAMES: readonly string[] = [];

/** Why a game can or cannot be played right now. */
export type GameAvailabilityReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

/** A game together with whether it can be played now, and the words that say why. */
export interface CampGameAvailability extends CampGame {
  available: boolean;
  reason: GameAvailabilityReason;
  /** Kid-friendly words; never names content the household has not found. */
  message: string;
}

/** One entry of the catalog a game reads: anything with an id and a picture. */
export interface GameCatalogEntry {
  id: string;
  name?: string;
  art?: string | null;
}

/**
 * The #802 catalog shape, read structurally: every pool is optional, so a
 * partial or stale catalog reads as empty rather than failing. `pictures` may
 * be absent altogether; the picture pool then falls back to the creatures and
 * friends themselves.
 */
export interface GameAvailabilityCatalog {
  creatures?: readonly GameCatalogEntry[];
  settings?: readonly GameCatalogEntry[];
  friends?: readonly GameCatalogEntry[];
  campPieces?: readonly GameCatalogEntry[];
  pictures?: readonly GameCatalogEntry[];
  buddy?: GameCatalogEntry | null;
}

export interface GameAvailabilityOptions {
  /**
   * Which games are finished. Absent: every game counts as finished (the
   * minima below decide). An array is the complete list of finished ids — a
   * game not listed is unfinished. A record marks a game unfinished with
   * `false` (`true` or an absent key leaves it finished). A boolean marks all
   * games finished (`true`) or none (`false`).
   */
  finished?: boolean | readonly string[] | Readonly<Record<string, boolean>>;
  /** Production hides unfinished games entirely; elsewhere they show unavailable. */
  production?: boolean;
  /** No signal: a game whose art was not saved cannot be played. */
  offline?: boolean;
  /** Per game id, whether its art is saved on this device (`false`: not saved). */
  downloaded?: Readonly<Record<string, boolean>>;
}

const READY_MESSAGE = "Ready to play!";
const UNFINISHED_MESSAGE = "This game is still being built. Check back soon!";
const DOWNLOAD_MESSAGE =
  "This game is not saved on your device yet. Open your book while you have a signal, then come back!";

/** The kid-friendly words when a game's pool is short. Names no undiscovered content. */
const DISCOVERIES_MESSAGES: Readonly<Record<string, string>> = {
  "hide-and-seek": "Visit a place and make a friend on your next adventure, then come back to play!",
  "who-am-i": "Meet more creatures on your adventures — this game needs two — then come back!",
  "whats-missing": "Find a treasure for your camp on your next adventure, then come back to play!",
  concentration: "Find three different pictures on your adventures, then come back to play!",
};

const asEntries = (value: unknown): readonly GameCatalogEntry[] =>
  Array.isArray(value) ? (value.filter((entry) => entry !== null && typeof entry === "object") as GameCatalogEntry[]) : [];

/** A picture key for distinct-picture counting: entries with no picture count for nothing. */
const pictureOf = (entry: GameCatalogEntry): string | null => {
  const art = entry.art;
  return typeof art === "string" && art.length > 0 ? art : null;
};

/** Whether the game id counts as finished under the `finished` option. */
function isFinished(id: string, finished: GameAvailabilityOptions["finished"]): boolean {
  if (finished === undefined) return true;
  if (typeof finished === "boolean") return finished;
  if (Array.isArray(finished)) return finished.includes(id);
  return (finished as Readonly<Record<string, boolean>>)[id] !== false;
}

/**
 * Each game's minimum pool, read from the catalog. `true` means the game has
 * what it needs to deal a round.
 */
function poolReady(id: string, catalog: GameAvailabilityCatalog): boolean {
  const creatures = asEntries(catalog.creatures);
  const settings = asEntries(catalog.settings);
  const friends = asEntries(catalog.friends);
  const campPieces = asEntries(catalog.campPieces);
  switch (id) {
    case "hide-and-seek":
      return settings.length >= 1 && friends.length >= 1;
    case "who-am-i":
      return creatures.length >= 2;
    case "whats-missing":
      return campPieces.length >= 1;
    case "concentration": {
      // The picture pool is the catalog's own distinct pictures when it has
      // any, else the creatures and friends themselves (a catalog with no
      // `pictures` field at all reads this way too).
      const pictures = asEntries(catalog.pictures);
      const pool = pictures.length > 0 ? pictures : [...creatures, ...friends];
      const distinct = new Set<string>();
      for (const entry of pool) {
        const picture = pictureOf(entry);
        if (picture !== null) distinct.add(picture);
      }
      return distinct.size >= 3;
    }
    default:
      return false;
  }
}

/**
 * Per-game availability for the picker, in `CAMP_GAMES` order. Pure: the
 * catalog and the options are read, never mutated, and every call returns
 * fresh objects.
 *
 * Reasons, in the order they are decided: an unfinished game is omitted in
 * production and shown unavailable (`unfinished`) elsewhere; offline, a game
 * whose art was not saved (`downloaded[id] === false`) says `needs-download`;
 * a short pool says `needs-discoveries`; otherwise the game is `ready`.
 */
export function gameAvailability(
  catalog: GameAvailabilityCatalog | null | undefined,
  options: GameAvailabilityOptions = {},
): CampGameAvailability[] {
  const read: GameAvailabilityCatalog = catalog ?? {};
  const out: CampGameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    if (!isFinished(game.id, options.finished)) {
      if (options.production === true) continue; // hidden in production
      out.push({ ...game, available: false, reason: "unfinished", message: UNFINISHED_MESSAGE });
      continue;
    }
    if (options.offline === true && options.downloaded?.[game.id] === false) {
      out.push({ ...game, available: false, reason: "needs-download", message: DOWNLOAD_MESSAGE });
      continue;
    }
    if (!poolReady(game.id, read)) {
      out.push({
        ...game,
        available: false,
        reason: "needs-discoveries",
        message: DISCOVERIES_MESSAGES[game.id] ?? "Come back after your next adventure!",
      });
      continue;
    }
    out.push({ ...game, available: true, reason: "ready", message: READY_MESSAGE });
  }
  return out;
}

/** The book context a game round belongs to: whose book, which crew's camp. */
export interface GameShellContext {
  heroId: string | null;
  crewId: string | null;
}

export type GameShellScreen = "camp" | "picker" | "playing";

/** The shared round shell's state, whatever game is being played. */
export interface GameShellState {
  screen: GameShellScreen;
  /** The game being played or last played, or null before any start. */
  gameId: string | null;
  /** Rounds started of the current game; 0 before the first start. */
  round: number;
  /** The book context to return to; back and exit never lose it. */
  context: GameShellContext;
  /** Ids of round actions taken but not yet done; cleared when a round ends. */
  pending: string[];
  /** A kid-friendly word to show (an unavailable game's message), or null. */
  message: string | null;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: CampGameAvailability }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameShellContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

/** The shell before anything is opened: at camp, no game, no round. */
export function initialGameShell(context?: Partial<GameShellContext> | null): GameShellState {
  return {
    screen: "camp",
    gameId: null,
    round: 0,
    context: { heroId: context?.heroId ?? null, crewId: context?.crewId ?? null },
    pending: [],
    message: null,
  };
}

const withContext = (context: Partial<GameShellContext> | null | undefined): GameShellContext => ({
  heroId: context?.heroId ?? null,
  crewId: context?.crewId ?? null,
});

/**
 * The shared round controls, as a pure reducer. No fetch, no writes; the state
 * it is given is never mutated.
 *
 * - `open-picker` walks camp→picker (elsewhere it changes nothing).
 * - `start` with an available game begins a round: a repeated start of the
 *   game already being played is a no-op, a different game starts at round 1,
 *   and the previous round's pending actions are cleared. Starting a game
 *   that is not available stays in the picker with its message.
 * - `replay` begins the next round of the current game and clears pending.
 * - `back` walks playing→picker→camp, preserving the context (and the game
 *   and round, so the picker can offer the game again).
 * - `exit` leaves games entirely: back to camp, no game, no round, no
 *   pending actions, context preserved.
 * - `crew-changed` moves the shell to the new book context and clears
 *   pending; mid-round (while playing) it returns to the picker, because the
 *   round was dealt for the old crew.
 * - `pending` / `pending-done` add and resolve round action ids.
 */
export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      if (state.screen !== "camp") return state;
      return { ...state, screen: "picker", message: null };
    case "start": {
      const game = action.availability;
      if (!game || game.available !== true) {
        // Not available: stay in the picker and say why, in its own words.
        return { ...state, screen: "picker", message: game?.message ?? null };
      }
      if (state.screen === "playing" && state.gameId === game.id) return state; // repeated start
      return {
        ...state,
        screen: "playing",
        gameId: game.id,
        round: state.gameId === game.id ? state.round + 1 : 1,
        pending: [],
        message: null,
      };
    }
    case "replay":
      if (state.gameId === null) return state;
      return { ...state, screen: "playing", round: state.round + 1, pending: [], message: null };
    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker" };
      if (state.screen === "picker") return { ...state, screen: "camp" };
      return state;
    case "exit":
      return { ...state, screen: "camp", gameId: null, round: 0, pending: [], message: null };
    case "crew-changed":
      return {
        ...state,
        screen: state.screen === "playing" ? "picker" : state.screen,
        context: withContext(action.context),
        pending: [],
        message: null,
      };
    case "pending":
      if (state.pending.includes(action.id)) return state;
      return { ...state, pending: [...state.pending, action.id] };
    case "pending-done":
      if (!state.pending.includes(action.id)) return state;
      return { ...state, pending: state.pending.filter((id) => id !== action.id) };
    default:
      return state;
  }
}
