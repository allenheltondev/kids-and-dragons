/**
 * The Camp Games picker and the shared round controls (#803, epic #801).
 *
 * Two pure pieces, so the shell can land before any game does:
 *
 *   - `gameAvailability` says, for each of the four games, whether the
 *     household's catalog (#802) holds enough to play it, and if not, why, in
 *     words a child can read. Messages never name content the household has
 *     not met.
 *   - `gameShellReduce` is the one way every game declares availability,
 *     start, replay and exit: Camp, the picker or a round in play, plus the
 *     round actions still pending, which every way out of a round clears.
 *
 * Nothing here fetches, writes or mutates the catalog.
 */

export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export interface CampGame {
  id: CampGameId;
  title: string;
  blurb: string;
  /** An icon name (screens/icons.tsx): the picker's illustration until a painting lands. */
  art: string;
}

export const CAMP_GAMES: CampGame[] = [
  { id: "hide-and-seek", title: "Hide and Seek", blurb: "Find your friends hiding around the places you have been.", art: "tent" },
  { id: "who-am-i", title: "Who Am I?", blurb: "Guess the creature from a few little clues.", art: "eye" },
  { id: "whats-missing", title: "What's Missing?", blurb: "Spot the piece that vanished from camp.", art: "rest" },
  { id: "concentration", title: "Concentration", blurb: "Flip cards and match the pairs.", art: "star" },
];

interface Named {
  id: string;
  name?: string;
  art?: string | null;
}

/** The structural slice of the #802 catalog the picker reads. */
export interface GameCatalogLike {
  creatures?: readonly Named[];
  settings?: readonly Named[];
  friends?: readonly Named[];
  campPieces?: readonly Named[];
  pictures?: readonly Named[];
  buddy?: Named | null;
}

export interface GameAvailabilityOptions {
  /** Ids of games that are finished. Missing means every game is. */
  finished?: Partial<Record<CampGameId, boolean>> | readonly CampGameId[];
  /** Production hides unfinished games; elsewhere they show as not ready. */
  production?: boolean;
  offline?: boolean;
  /** Whether each game's pieces are on the phone. Only `false` counts as missing. */
  downloaded?: Partial<Record<CampGameId, boolean>>;
}

export type GameReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface GameAvailability extends CampGame {
  available: boolean;
  reason: GameReason;
  message: string;
}

const MESSAGES: Record<GameReason, string> = {
  ready: "Ready to play!",
  "needs-discoveries": "Keep exploring and finding things on your adventures, then come back to play this one.",
  "needs-download": "This game needs to come to your phone first. Open your book with a signal and it will be ready.",
  unfinished: "This game is still being made. Check back soon!",
};

const SPECIFIC: Record<CampGameId, string> = {
  "hide-and-seek": "Visit a few places and make a friend at camp, then come back to play.",
  "who-am-i": "Meet a couple of creatures on your adventures, then come back to play.",
  "whats-missing": "Add something to your camp, then come back to play.",
  concentration: "Find a few more creatures, friends or camp things, then come back to play.",
};

const list = (items: readonly Named[] | undefined): readonly Named[] => (Array.isArray(items) ? items : []);

function distinctPictures(items: readonly Named[]): number {
  const seen = new Set<string>();
  for (const item of items) {
    const picture = typeof item?.art === "string" && item.art.length > 0 ? item.art : null;
    if (picture) seen.add(picture);
  }
  return seen.size;
}

function hasDiscoveries(id: CampGameId, catalog: GameCatalogLike): boolean {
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

function isFinished(id: CampGameId, finished: GameAvailabilityOptions["finished"]): boolean {
  if (finished === undefined) return true;
  if (Array.isArray(finished)) return (finished as readonly CampGameId[]).includes(id);
  return (finished as Partial<Record<CampGameId, boolean>>)[id] === true;
}

export function gameAvailability(catalog: GameCatalogLike | null | undefined, options: GameAvailabilityOptions = {}): GameAvailability[] {
  const book: GameCatalogLike = catalog ?? {};
  const out: GameAvailability[] = [];
  for (const game of CAMP_GAMES) {
    let reason: GameReason;
    if (!isFinished(game.id, options.finished)) {
      if (options.production) continue;
      reason = "unfinished";
    } else if (options.offline === true && options.downloaded?.[game.id] === false) {
      reason = "needs-download";
    } else if (!hasDiscoveries(game.id, book)) {
      reason = "needs-discoveries";
    } else {
      reason = "ready";
    }
    out.push({
      ...game,
      available: reason === "ready",
      reason,
      message: reason === "needs-discoveries" ? SPECIFIC[game.id] : MESSAGES[reason],
    });
  }
  return out;
}

export interface GameShellContext {
  heroId: string | null;
  crewId: string | null;
}

export interface GameShellState {
  screen: "camp" | "picker" | "playing";
  gameId: CampGameId | null;
  /** How many rounds this game has started since it was picked (replay adds one). */
  round: number;
  context: GameShellContext;
  /** Round actions still waiting (a flip-back timer, a reveal), cleared by every way out. */
  pending: string[];
  message: string;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: readonly GameAvailability[]; gameId?: CampGameId; id?: CampGameId }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameShellContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

export function initialGameShell(context?: Partial<GameShellContext> | null): GameShellState {
  return {
    screen: "camp",
    gameId: null,
    round: 0,
    context: { heroId: context?.heroId ?? null, crewId: context?.crewId ?? null },
    pending: [],
    message: "",
  };
}

export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "camp" ? { ...state, screen: "picker", message: "" } : state;
    case "start": {
      const id = action.gameId ?? action.id;
      if (state.screen === "playing" && state.gameId === id) return state;
      const game = action.availability.find((g) => g.id === id);
      if (!game || !game.available) {
        return { ...state, screen: "picker", gameId: null, pending: [], message: game?.message ?? "That game is not here right now." };
      }
      return { ...state, screen: "playing", gameId: game.id, round: 1, pending: [], message: "" };
    }
    case "replay":
      return state.screen === "playing" ? { ...state, round: state.round + 1, pending: [], message: "" } : state;
    case "back":
      if (state.screen === "playing") return { ...state, screen: "picker", gameId: null, pending: [], message: "" };
      if (state.screen === "picker") return { ...state, screen: "camp", message: "" };
      return state;
    case "exit":
      return { ...state, screen: "camp", gameId: null, round: 0, pending: [], message: "" };
    case "crew-changed": {
      const context = { heroId: action.context?.heroId ?? null, crewId: action.context?.crewId ?? null };
      if (state.screen === "playing") return { ...state, screen: "picker", gameId: null, round: 0, context, pending: [], message: "" };
      return { ...state, context, pending: [] };
    }
    case "pending":
      return state.screen === "playing" && !state.pending.includes(action.id) ? { ...state, pending: [...state.pending, action.id] } : state;
    case "pending-done":
      return state.pending.includes(action.id) ? { ...state, pending: state.pending.filter((p) => p !== action.id) } : state;
  }
}
