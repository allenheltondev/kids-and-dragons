/**
 * The Camp Games picker and the shared round controls (#803, epic #801).
 *
 * Two pure pieces, so the shell can land before any game does:
 *
 * - `gameAvailability` reads the spoiler-safe catalog (#802) and says, for each
 *   of the four games, whether a child can play it now, and if not, why, in
 *   words a child can read that never name something she has not found.
 * - `gameShellReduce` is the state machine every game shares: declare
 *   availability, start, replay and exit, with back navigation, repeated starts,
 *   a crew changing mid-round and round actions still pending.
 *
 * Nothing here fetches or writes, and the catalog is never mutated.
 */

export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export interface CampGame {
  id: CampGameId;
  title: string;
  blurb: string;
  /** Site-absolute picture on the picker card. */
  art: string;
}

export const CAMP_GAMES: CampGame[] = [
  { id: "hide-and-seek", title: "Hide and Seek", blurb: "Find your friends hiding in places you have visited.", art: "/assets/camp-games/hide-and-seek.webp" },
  { id: "who-am-i", title: "Who Am I?", blurb: "Guess the creature from a peek at its shape.", art: "/assets/camp-games/who-am-i.webp" },
  { id: "whats-missing", title: "What's Missing?", blurb: "Look at your camp, then spot what moved away.", art: "/assets/camp-games/whats-missing.webp" },
  { id: "concentration", title: "Concentration", blurb: "Flip cards and find the matching pairs.", art: "/assets/camp-games/concentration.webp" },
];

export type GameReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface GameAvailability extends CampGame {
  available: boolean;
  reason: GameReason;
  message: string;
}

/** The part of the #802 catalog the picker reads. */
interface CatalogEntry {
  id: string;
  name?: string;
  art?: string | null;
}
export interface PickerCatalog {
  creatures?: readonly CatalogEntry[];
  settings?: readonly CatalogEntry[];
  friends?: readonly CatalogEntry[];
  campPieces?: readonly CatalogEntry[];
  pictures?: readonly CatalogEntry[];
  buddy?: CatalogEntry | null;
}

export interface GameAvailabilityOptions {
  /** Which games are finished: all (boolean), the listed ids, or per id. Unset: all are finished. */
  finished?: boolean | readonly string[] | Readonly<Record<string, boolean>>;
  /** Production hides unfinished games; otherwise they show as unavailable. */
  production?: boolean;
  /** The device has no signal. */
  offline?: boolean;
  /** Whether a game's pieces are saved on the device; only `false` blocks a game, and only offline. */
  downloaded?: Readonly<Record<string, boolean>>;
}

const MESSAGES: Record<GameReason, Record<CampGameId, string>> = {
  ready: {
    "hide-and-seek": "Ready to play!",
    "who-am-i": "Ready to play!",
    "whats-missing": "Ready to play!",
    concentration: "Ready to play!",
  },
  "needs-discoveries": {
    "hide-and-seek": "Visit a new place and make a friend on an adventure, then come back to play!",
    "who-am-i": "Meet more creatures on your adventures, then come back to play!",
    "whats-missing": "Add something to your camp, then come back to play!",
    concentration: "Find a few more creatures and friends on your adventures, then come back to play!",
  },
  "needs-download": {
    "hide-and-seek": "This game needs a signal to get ready. Try again when you are online!",
    "who-am-i": "This game needs a signal to get ready. Try again when you are online!",
    "whats-missing": "This game needs a signal to get ready. Try again when you are online!",
    concentration: "This game needs a signal to get ready. Try again when you are online!",
  },
  unfinished: {
    "hide-and-seek": "This game is still being made. Check back soon!",
    "who-am-i": "This game is still being made. Check back soon!",
    "whats-missing": "This game is still being made. Check back soon!",
    concentration: "This game is still being made. Check back soon!",
  },
};

const list = (value: readonly CatalogEntry[] | undefined): readonly CatalogEntry[] => (Array.isArray(value) ? value : []);

function isFinished(id: string, finished: GameAvailabilityOptions["finished"]): boolean {
  if (finished === undefined) return true;
  if (typeof finished === "boolean") return finished;
  if (Array.isArray(finished)) return finished.includes(id);
  return (finished as Readonly<Record<string, boolean>>)[id] === true;
}

function distinctPictures(entries: readonly CatalogEntry[]): number {
  return new Set(entries.map((e) => e.art).filter((art): art is string => typeof art === "string" && art.length > 0)).size;
}

function enough(id: CampGameId, catalog: PickerCatalog): boolean {
  switch (id) {
    case "hide-and-seek":
      return list(catalog.settings).length >= 1 && list(catalog.friends).length >= 1;
    case "who-am-i":
      return list(catalog.creatures).length >= 2;
    case "whats-missing":
      return list(catalog.campPieces).length >= 1;
    case "concentration": {
      const pool = list(catalog.pictures).length > 0 ? list(catalog.pictures) : [...list(catalog.creatures), ...list(catalog.friends)];
      return distinctPictures(pool) >= 3;
    }
  }
}

export function gameAvailability(catalog: PickerCatalog | null | undefined, options: GameAvailabilityOptions = {}): GameAvailability[] {
  const book = catalog ?? {};
  const out: GameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    const finished = isFinished(game.id, options.finished);
    if (!finished && options.production) continue;
    let reason: GameReason;
    if (!finished) reason = "unfinished";
    else if (options.offline === true && options.downloaded?.[game.id] === false) reason = "needs-download";
    else if (!enough(game.id, book)) reason = "needs-discoveries";
    else reason = "ready";
    out.push({ ...game, available: reason === "ready", reason, message: MESSAGES[reason][game.id] });
  }
  return out;
}

// ---- The shared round controls --------------------------------------------

export interface GameContext {
  heroId: string | null;
  crewId: string | null;
}

export interface GameShellState {
  screen: "camp" | "picker" | "playing";
  gameId: CampGameId | null;
  /** How many rounds of this game have started (1 on the first start, +1 on each replay). */
  round: number;
  context: GameContext;
  /** Round actions in flight (a timer, a reveal); cleared whenever the round ends. */
  pending: string[];
  message: string;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; gameId?: string; availability: GameAvailability | readonly GameAvailability[] }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

export function initialGameShell(context?: Partial<GameContext>): GameShellState {
  return {
    screen: "camp",
    gameId: null,
    round: 0,
    context: { heroId: context?.heroId ?? null, crewId: context?.crewId ?? null },
    pending: [],
    message: "",
  };
}

const CREW_CHANGED = "Your crew changed, so pick a game to play with them!";

export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      if (state.screen === "playing") return state;
      return { ...state, screen: "picker", gameId: null, round: 0, pending: [], message: "" };
    case "start": {
      if (state.screen === "camp") return state;
      const options = Array.isArray(action.availability) ? action.availability : [action.availability as GameAvailability];
      const wanted = action.gameId ?? (Array.isArray(action.availability) ? undefined : (action.availability as GameAvailability).id);
      const entry = options.find((o) => o.id === wanted);
      if (!entry) return state;
      if (!entry.available) return { ...state, screen: "picker", gameId: null, round: 0, pending: [], message: entry.message };
      if (state.screen === "playing" && state.gameId === entry.id) return state;
      return { ...state, screen: "playing", gameId: entry.id, round: 1, pending: [], message: "" };
    }
    case "replay":
      if (state.screen !== "playing") return state;
      return { ...state, round: state.round + 1, pending: [], message: "" };
    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker", gameId: null, round: 0, pending: [], message: "" };
      if (state.screen === "picker") return { ...state, screen: "camp", gameId: null, round: 0, pending: [], message: "" };
      return state;
    case "exit":
      return { ...state, screen: "camp", gameId: null, round: 0, pending: [], message: "" };
    case "crew-changed": {
      const context = { heroId: action.context?.heroId ?? null, crewId: action.context?.crewId ?? null };
      if (state.screen === "playing") return { ...state, screen: "picker", gameId: null, round: 0, context, pending: [], message: CREW_CHANGED };
      return { ...state, context, pending: [] };
    }
    case "pending":
      if (state.screen !== "playing" || state.pending.includes(action.id)) return state;
      return { ...state, pending: [...state.pending, action.id] };
    case "pending-done":
      if (!state.pending.includes(action.id)) return state;
      return { ...state, pending: state.pending.filter((id) => id !== action.id) };
  }
}
