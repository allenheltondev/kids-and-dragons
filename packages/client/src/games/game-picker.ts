/**
 * The Camp Games picker and the shared round controls (#803, epic #801).
 *
 * Everything here is pure: no fetch, no writes, and the catalog (#802) is only
 * read. `gameAvailability` says which of the four games a child can open now
 * and, if not, why in words a child can read. `gameShellReduce` is the shell's
 * state machine (camp, picker, playing) that every game shares: start, replay,
 * back and exit, with the crew changing underneath and any action a round has
 * queued cleaned up whenever the round ends.
 */

export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export interface CampGame {
  id: CampGameId;
  title: string;
  blurb: string;
  /** Site-absolute picture on the picker's card. */
  art: string;
}

export const CAMP_GAMES: CampGame[] = [
  { id: "hide-and-seek", title: "Hide and Seek", blurb: "Find your friend hiding in a place you have been.", art: "/assets/camp-games/hide-and-seek.webp" },
  { id: "who-am-i", title: "Who Am I?", blurb: "Guess the creature from a few clues.", art: "/assets/camp-games/who-am-i.webp" },
  { id: "whats-missing", title: "What's Missing?", blurb: "Spot the camp piece that went away.", art: "/assets/camp-games/whats-missing.webp" },
  { id: "concentration", title: "Concentration", blurb: "Flip cards and match the pictures.", art: "/assets/camp-games/concentration.webp" },
];

/** The part of the #802 catalog a game reads. */
export interface PickerEntry {
  id: string;
  name: string;
  art: string | null;
}
export interface PickerCatalog {
  creatures: readonly PickerEntry[];
  settings: readonly PickerEntry[];
  friends: readonly PickerEntry[];
  campPieces: readonly PickerEntry[];
  pictures?: readonly PickerEntry[];
  buddy?: PickerEntry | null;
}

export type GameReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface GameAvailability extends CampGame {
  available: boolean;
  reason: GameReason;
  message: string;
}

export interface GameAvailabilityOptions {
  /** Which games are finished: one answer for all, or per game (only `false` means unfinished). Default: finished. */
  finished?: boolean | Partial<Record<CampGameId, boolean>>;
  /** Production hides unfinished games; elsewhere they show as unavailable. */
  production?: boolean;
  offline?: boolean;
  /** A game's pieces are saved on this phone; only `false` means they are not. */
  downloaded?: Partial<Record<string, boolean>>;
}

const MESSAGES: Record<Exclude<GameReason, "ready">, Record<CampGameId, string>> = {
  "needs-discoveries": {
    "hide-and-seek": "Visit a new place and make a friend, then come back to play.",
    "who-am-i": "Meet more creatures on your adventures, then come back to play.",
    "whats-missing": "Add something to your camp, then come back to play.",
    concentration: "Collect a few more pictures on your adventures, then come back to play.",
  },
  "needs-download": {
    "hide-and-seek": "This game is not on your phone yet. Connect to the internet once to get it.",
    "who-am-i": "This game is not on your phone yet. Connect to the internet once to get it.",
    "whats-missing": "This game is not on your phone yet. Connect to the internet once to get it.",
    concentration: "This game is not on your phone yet. Connect to the internet once to get it.",
  },
  unfinished: {
    "hide-and-seek": "This game is still being made. Check back soon!",
    "who-am-i": "This game is still being made. Check back soon!",
    "whats-missing": "This game is still being made. Check back soon!",
    concentration: "This game is still being made. Check back soon!",
  },
};

const distinctPictures = (entries: readonly PickerEntry[]): number =>
  new Set(entries.flatMap((e) => (e && e.art ? [e.art] : []))).size;

function enough(id: CampGameId, c: Partial<PickerCatalog>): boolean {
  const list = (v: readonly PickerEntry[] | undefined): readonly PickerEntry[] => (Array.isArray(v) ? v : []);
  switch (id) {
    case "hide-and-seek":
      return list(c.settings).length >= 1 && list(c.friends).length >= 1;
    case "who-am-i":
      return list(c.creatures).length >= 2;
    case "whats-missing":
      return list(c.campPieces).length >= 1;
    case "concentration": {
      const pool = list(c.pictures).length > 0 ? list(c.pictures) : [...list(c.creatures), ...list(c.friends)];
      return distinctPictures(pool) >= 3;
    }
  }
}

export function gameAvailability(catalog: Partial<PickerCatalog> | null | undefined, options: GameAvailabilityOptions = {}): GameAvailability[] {
  const finishedOf = (id: CampGameId): boolean =>
    typeof options.finished === "object" && options.finished !== null ? options.finished[id] !== false : options.finished !== false;
  const out: GameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    let reason: GameReason = "ready";
    if (!finishedOf(game.id)) {
      if (options.production) continue;
      reason = "unfinished";
    } else if (!enough(game.id, catalog ?? {})) reason = "needs-discoveries";
    else if (options.offline === true && options.downloaded?.[game.id] === false) reason = "needs-download";
    out.push({
      ...game,
      available: reason === "ready",
      reason,
      message: reason === "ready" ? `Play ${game.title}!` : MESSAGES[reason][game.id],
    });
  }
  return out;
}

/**
 * What a game declares so the shell can run it. Start returns a stop function
 * the shell calls on replay, exit or a crew change; a game never reaches past it.
 */
export interface CampGameDeclaration {
  id: CampGameId;
  finished: boolean;
  /** Begin a round for this hero and crew. */
  start(context: GameContext, round: number): void | (() => void);
}

/** A registry's availability options: which games have declared themselves finished. */
export function declaredFinished(games: readonly CampGameDeclaration[]): Partial<Record<CampGameId, boolean>> {
  const out: Partial<Record<CampGameId, boolean>> = {};
  for (const game of CAMP_GAMES) out[game.id] = games.some((g) => g.id === game.id && g.finished);
  return out;
}

export interface GameContext {
  heroId: string | null;
  crewId: string | null;
}

export interface GameShellState {
  screen: "camp" | "picker" | "playing";
  gameId: CampGameId | null;
  round: number;
  context: GameContext;
  /** Ids of actions the current round queued; emptied whenever the round ends. */
  pending: string[];
  message: string | null;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; gameId: CampGameId; availability: readonly GameAvailability[] }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

export function initialGameShell(context: Partial<GameContext> = {}): GameShellState {
  return {
    screen: "camp",
    gameId: null,
    round: 0,
    context: { heroId: context.heroId ?? null, crewId: context.crewId ?? null },
    pending: [],
    message: null,
  };
}

const CREW_CHANGED = "A different crew is at camp now, so your game stopped. Pick a game to play!";

export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "camp" ? { ...state, screen: "picker", message: null } : state;
    case "start": {
      if (state.screen === "playing" && state.gameId === action.gameId) return state;
      if (state.screen === "camp") return state;
      const game = action.availability.find((g) => g.id === action.gameId);
      if (!game) return { ...state, screen: "picker", gameId: null, pending: [], message: "Pick a game from the list." };
      if (!game.available) return { ...state, screen: "picker", gameId: null, pending: [], message: game.message };
      return { ...state, screen: "playing", gameId: game.id, round: state.round + 1, pending: [], message: null };
    }
    case "replay":
      return state.screen === "playing" ? { ...state, round: state.round + 1, pending: [], message: null } : state;
    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker", gameId: null, pending: [], message: null };
      if (state.screen === "picker") return { ...state, screen: "camp", message: null };
      return state;
    case "exit":
      return { ...state, screen: "camp", gameId: null, pending: [], message: null };
    case "crew-changed": {
      const context = { heroId: action.context.heroId ?? null, crewId: action.context.crewId ?? null };
      if (state.context.heroId === context.heroId && state.context.crewId === context.crewId) return state;
      if (state.screen === "playing") return { ...state, context, screen: "picker", gameId: null, pending: [], message: CREW_CHANGED };
      return { ...state, context, pending: [] };
    }
    case "pending":
      if (state.screen !== "playing" || state.pending.includes(action.id)) return state;
      return { ...state, pending: [...state.pending, action.id] };
    case "pending-done":
      return state.pending.includes(action.id) ? { ...state, pending: state.pending.filter((id) => id !== action.id) } : state;
  }
}
