/**
 * The Camp Games picker and shared round shell (#803, epic #801, catalog #802).
 *
 * Four illustrated choices a child opens from Camp in the adventure book
 * (`/journal`): Hide and Seek, Who Am I, What's Missing and Concentration.
 * This module is the shared, pure heart of that shell — every game declares
 * its availability, start, replay and exit here, so the shell can land before
 * any one game does (a sample game stands in for them in the tests).
 *
 * Nothing here fetches, writes or mutates: `gameAvailability` reads the #802
 * catalog and returns new objects, and `gameShellReduce` is a pure reducer.
 * The catalog is never written to, so a game can never edit the real camp
 * (epic #801: play never edits the real camp).
 *
 * Spoiler rule: availability comes only from the catalog snapshot. A message
 * names no undiscovered content — it says "find more friends on your
 * adventures", never the name of a creature the household has not met.
 */

/** One entry in the #802 catalog, structurally: what a game may show. */
export interface GameCatalogEntry {
  id: string;
  name: string;
  art: string | null;
}

/**
 * The #802 catalog shape, structurally. `pictures` is optional: an older
 * saved book (reviewer pin Dec 21 2026) has no `pictures` field, and the
 * concentration pool then falls back to creatures and friends.
 */
export interface GameCatalog {
  creatures: GameCatalogEntry[];
  settings: GameCatalogEntry[];
  friends: GameCatalogEntry[];
  campPieces: GameCatalogEntry[];
  pictures?: GameCatalogEntry[];
  buddy: GameCatalogEntry | null;
}

/** A camp game as the picker lists it. */
export interface CampGame {
  id: string;
  title: string;
  blurb: string;
  art: string;
}

/**
 * The four camp games, in the order the picker shows them. `art` is the
 * illustrated choice's picture; the paintings live under `assets/games/`
 * and are declared in the art manifest with the games themselves.
 */
export const CAMP_GAMES: readonly CampGame[] = [
  {
    id: "hide-and-seek",
    title: "Hide and Seek",
    blurb: "Someone is hiding at camp. Can you find them?",
    art: "/assets/games/hide-and-seek.png",
  },
  {
    id: "who-am-i",
    title: "Who Am I?",
    blurb: "Guess the creature from its clues.",
    art: "/assets/games/who-am-i.png",
  },
  {
    id: "whats-missing",
    title: "What's Missing?",
    blurb: "One thing at camp has gone. What is it?",
    art: "/assets/games/whats-missing.png",
  },
  {
    id: "concentration",
    title: "Concentration",
    blurb: "Turn over two cards. Do they match?",
    art: "/assets/games/concentration.png",
  },
] as const;

export type GameAvailabilityReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

/** A game with its availability for this catalog and these options. */
export interface GameAvailability extends CampGame {
  available: boolean;
  reason: GameAvailabilityReason;
  /** Kid-friendly words for why a game cannot start; names no undiscovered content. */
  message: string;
}

export interface GameAvailabilityOptions {
  /**
   * Ids of the games that are finished. Missing: every game is finished.
   * A game not in the list is unfinished: omitted in production, shown
   * unavailable (with its message) anywhere else.
   */
  finished?: readonly string[];
  /** `true` in a production build: unfinished games are omitted entirely. */
  production?: boolean;
  /** `true` when the phone has no signal. */
  offline?: boolean;
  /** Per-game download state; `downloaded[id] === false` means not saved for offline. */
  downloaded?: Record<string, boolean>;
}

/** The distinct pictures a picture-matching game may deal from. */
function picturePool(catalog: GameCatalog): GameCatalogEntry[] {
  if (catalog.pictures && catalog.pictures.length > 0) return catalog.pictures;
  // Older saved book with no `pictures` field: creatures and friends, one per distinct picture.
  const seen = new Set<string>();
  const pool: GameCatalogEntry[] = [];
  for (const entry of [...catalog.creatures, ...catalog.friends]) {
    const picture = entry.art;
    if (!picture || seen.has(picture)) continue;
    seen.add(picture);
    pool.push(entry);
  }
  return pool;
}

/** Whether this game's discovery minima are met by the catalog. */
function meetsMinima(id: string, catalog: GameCatalog): boolean {
  switch (id) {
    case "hide-and-seek":
      return catalog.settings.length >= 1 && catalog.friends.length >= 1;
    case "who-am-i":
      return catalog.creatures.length >= 2;
    case "whats-missing":
      return catalog.campPieces.length >= 1;
    case "concentration":
      return picturePool(catalog).length >= 3;
    default:
      return false;
  }
}

/** Kid-friendly words for each reason a game cannot start. Names no undiscovered content. */
function messageFor(reason: GameAvailabilityReason, game: CampGame): string {
  switch (reason) {
    case "ready":
      return `Ready to play ${game.title}!`;
    case "needs-discoveries":
      return "Find more things on your adventures, and this game will be ready to play!";
    case "needs-download":
      return "This game needs to download first. Connect to the internet, open your book, and try again!";
    case "unfinished":
      return "This game is still being made. Check back soon!";
  }
}

/**
 * Each game's availability for this catalog and these options, in `CAMP_GAMES`
 * order. Unfinished games are omitted when `production` is true, and shown
 * unavailable (reason `unfinished`) anywhere else. Pure: the catalog is read,
 * never mutated, and every returned object is new.
 */
export function gameAvailability(
  catalog: GameCatalog,
  options: GameAvailabilityOptions = {},
): GameAvailability[] {
  const finished = options.finished;
  const out: GameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    const isFinished = finished === undefined || finished.includes(game.id);
    if (!isFinished && options.production) continue; // hidden in production

    let reason: GameAvailabilityReason;
    if (!isFinished) {
      reason = "unfinished";
    } else if (options.offline === true && options.downloaded?.[game.id] === false) {
      reason = "needs-download";
    } else if (!meetsMinima(game.id, catalog)) {
      reason = "needs-discoveries";
    } else {
      reason = "ready";
    }

    out.push({
      ...game,
      available: reason === "ready",
      reason,
      message: messageFor(reason, game),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The shared round shell: camp → picker → playing, and back
// ---------------------------------------------------------------------------

/** Which hero and crew the shell is playing for. */
export interface GameShellContext {
  heroId: string | null;
  crewId: string | null;
}

export type GameShellScreen = "camp" | "picker" | "playing";

export interface GameShellState {
  screen: GameShellScreen;
  /** The game being played or picked, or null at camp. */
  gameId: string | null;
  /** The round within the current game; 0 until a game starts. */
  round: number;
  context: GameShellContext;
  /** Ids of round actions sent and not yet answered. */
  pending: string[];
  /** A kid-friendly message shown in the picker, or null. */
  message: string | null;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: GameAvailability }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameShellContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

/** The shell as Camp opens it: at camp, no game, no pending actions. */
export function initialGameShell(context: GameShellContext = { heroId: null, crewId: null }): GameShellState {
  return {
    screen: "camp",
    gameId: null,
    round: 0,
    context: { ...context },
    pending: [],
    message: null,
  };
}

/**
 * The shell's reducer. Pure: same state and action always give the same next
 * state, with no fetch, no write and no mutation of the old state.
 *
 * - `open-picker`: camp → picker.
 * - `start`: an available game goes picker → playing (round 1, message clear).
 *   Starting the game already playing is a no-op; starting an unavailable game
 *   stays in the picker with its message.
 * - `replay`: playing → playing, next round, pending cleared.
 * - `back`: playing → picker → camp, context preserved.
 * - `exit`: any screen → camp, pending and game cleared.
 * - `crew-changed`: new context, pending cleared; mid-round (playing) it
 *   returns to the picker so the new crew picks again.
 * - `pending` / `pending-done`: add or remove a pending round action id.
 */
export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      if (state.screen !== "camp") return state;
      return { ...state, screen: "picker", message: null };

    case "start": {
      const game = action.availability;
      // Repeated start of the playing game is a no-op.
      if (state.screen === "playing" && state.gameId === game.id) return state;
      if (!game.available) {
        // Stays in the picker with the game's own message.
        return { ...state, screen: "picker", gameId: game.id, message: game.message };
      }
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
      if (state.screen !== "playing" || state.gameId === null) return state;
      return { ...state, round: state.round + 1, pending: [], message: null };

    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker", pending: [], message: null };
      if (state.screen === "picker") return { ...state, screen: "camp", gameId: null, pending: [], message: null };
      return state;

    case "exit":
      if (state.screen === "camp") return state;
      return { ...state, screen: "camp", gameId: null, round: 0, pending: [], message: null };

    case "crew-changed": {
      const context = { ...action.context };
      if (state.screen === "playing") {
        // Mid-round: back to the picker with the new context, pending cleared.
        return { ...state, screen: "picker", context, pending: [], message: null };
      }
      return { ...state, context, pending: [] };
    }

    case "pending":
      if (state.pending.includes(action.id)) return state;
      return { ...state, pending: [...state.pending, action.id] };

    case "pending-done":
      if (!state.pending.includes(action.id)) return state;
      return { ...state, pending: state.pending.filter((id) => id !== action.id) };
  }
}
