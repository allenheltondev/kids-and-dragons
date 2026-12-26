/**
 * The Camp Games picker and the round controls every game shares (#803, epic #801).
 *
 * Two pure halves, both read-only: which of the four games can be played from
 * the spoiler-safe catalog (camp-game-catalog.ts, #802), and the small state
 * machine that walks camp → picker → a round and back. Nothing here fetches,
 * writes or queues anything for the table: play never edits the real camp.
 *
 * A game plugs in through camp-game-modules.ts; the screen is
 * screens/CampGames.tsx.
 */

import eyeArt from "../assets/painted/eye.webp";
import earArt from "../assets/painted/ear.webp";
import lanternArt from "../assets/painted/lantern.webp";
import storybookArt from "../assets/painted/storybook.webp";

export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export interface CampGame {
  id: CampGameId;
  title: string;
  blurb: string;
  /** A painted picture, bundled with the client. */
  art: string;
}

/** The four choices, in the order the picker shows them. */
export const CAMP_GAMES: readonly CampGame[] = [
  { id: "hide-and-seek", title: "Hide and seek", blurb: "Find a friend who is hiding.", art: eyeArt },
  { id: "who-am-i", title: "Who am I?", blurb: "Listen to clues and guess the creature.", art: earArt },
  { id: "whats-missing", title: "What's missing?", blurb: "Spot what slipped away from camp.", art: lanternArt },
  { id: "concentration", title: "Matching pairs", blurb: "Flip cards and find two the same.", art: storybookArt },
];

/** One thing from the catalog, as far as the picker reads it. */
export interface PickerEntry {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

/** The part of `CampGameCatalog` (#802) that decides availability. */
export interface PickerCatalog {
  creatures: readonly PickerEntry[];
  settings: readonly PickerEntry[];
  friends: readonly PickerEntry[];
  campPieces: readonly PickerEntry[];
  pictures?: readonly PickerEntry[];
  buddy?: PickerEntry | null;
}

export type CampGameReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface CampGameAvailability extends CampGame {
  available: boolean;
  reason: CampGameReason;
  /** Kid-friendly words for the card. Fixed text: it never names anything undiscovered. */
  message: string;
}

export interface CampGameAvailabilityOptions {
  /** The games that are built, as a list of ids or an id → true record. Left out: all of them. */
  finished?: readonly string[] | Readonly<Record<string, boolean>>;
  /** A production build: unfinished games are left out rather than shown. */
  production?: boolean;
  /** The phone has no signal, so what is not saved on it cannot be fetched. */
  offline?: boolean;
  /** `false` for a game whose things are not saved on this phone. */
  downloaded?: Readonly<Partial<Record<string, boolean>>>;
}

/** How many different pictures there are, by painting (or icon, for a thing with no painting). */
function distinctPictures(catalog: PickerCatalog): number {
  const pool = catalog.pictures?.length ? catalog.pictures : [...catalog.creatures, ...catalog.friends];
  return new Set(pool.flatMap((entry) => entry.art ?? (entry.icon ? `icon:${entry.icon}` : []))).size;
}

/** What each game needs before it can be dealt, and how to say so without naming anything. */
const NEEDS: Record<CampGameId, { met: (catalog: PickerCatalog) => boolean; message: string }> = {
  "hide-and-seek": {
    met: (c) => c.settings.length >= 1 && c.friends.length >= 1,
    message: "Visit a new place and make a friend on your adventures. Then you can play!",
  },
  "who-am-i": {
    met: (c) => c.creatures.length >= 2,
    message: "Discover two creatures on your adventures. Then you can play!",
  },
  "whats-missing": {
    met: (c) => c.campPieces.length >= 1,
    message: "Get something for your camp first. Then you can play!",
  },
  concentration: {
    met: (c) => distinctPictures(c) >= 3,
    message: "Find three different things on your adventures. Then you can play!",
  },
};

const MESSAGES: Record<Exclude<CampGameReason, "needs-discoveries">, string> = {
  ready: "Ready to play!",
  "needs-download": "This game is not saved on your phone yet. Open your book with a signal, then try again.",
  unfinished: "We are still making this game. Come back soon!",
};

export function gameAvailability(
  catalog: PickerCatalog,
  options: CampGameAvailabilityOptions = {},
): CampGameAvailability[] {
  const { finished, production = false, offline = false, downloaded } = options;
  const isFinished = (id: CampGameId): boolean =>
    finished === undefined ||
    (Array.isArray(finished) ? finished.includes(id) : (finished as Readonly<Record<string, boolean>>)[id] === true);

  return CAMP_GAMES.flatMap((game) => {
    if (production && !isFinished(game.id)) return [];
    const reason: CampGameReason = !isFinished(game.id)
      ? "unfinished"
      : offline && downloaded?.[game.id] === false
        ? "needs-download"
        : NEEDS[game.id].met(catalog)
          ? "ready"
          : "needs-discoveries";
    const message = reason === "needs-discoveries" ? NEEDS[game.id].message : MESSAGES[reason];
    return [{ ...game, available: reason === "ready", reason, message }];
  });
}

/** Whose book the games are played from. */
export interface GameContext {
  heroId: string | null;
  crewId: string | null;
}

export interface GameShellState {
  screen: "camp" | "picker" | "playing";
  gameId: CampGameId | null;
  /** Counts every round started or replayed, so a new round never passes for an old one. */
  round: number;
  context: GameContext;
  /** Ids of the current round's actions still waiting to happen. */
  pending: string[];
  /** Why the last start did not happen. */
  message: string | null;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: Pick<CampGameAvailability, "id" | "available" | "message"> }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

export function initialGameShell(context: GameContext = { heroId: null, crewId: null }): GameShellState {
  return { screen: "camp", gameId: null, round: 0, context: { ...context }, pending: [], message: null };
}

/** Leave whatever round there is: its waiting actions go with it. */
function leave(state: GameShellState, screen: "camp" | "picker"): GameShellState {
  return { ...state, screen, gameId: null, pending: [], message: null };
}

export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "camp" ? leave(state, "picker") : state;
    case "start": {
      const { id, available, message } = action.availability;
      if (state.screen === "playing" && state.gameId === id) return state; // a second tap
      if (!available) return { ...leave(state, "picker"), message };
      return { ...state, screen: "playing", gameId: id, round: state.round + 1, pending: [], message: null };
    }
    case "replay":
      return state.screen === "playing" ? { ...state, round: state.round + 1, pending: [] } : state;
    case "back":
      if (state.screen === "camp") return state;
      return leave(state, state.screen === "playing" ? "picker" : "camp");
    case "exit":
      return state.screen === "camp" ? state : leave(state, "camp");
    case "crew-changed": {
      const { heroId, crewId } = action.context;
      if (heroId === state.context.heroId && crewId === state.context.crewId) return state;
      const context = { heroId, crewId };
      // Another crew's things: a round dealt from the old ones ends.
      return state.screen === "camp"
        ? { ...state, context, pending: [], message: null }
        : { ...leave(state, "picker"), context };
    }
    case "pending":
      return state.screen === "playing" && !state.pending.includes(action.id)
        ? { ...state, pending: [...state.pending, action.id] }
        : state;
    case "pending-done":
      return state.pending.includes(action.id)
        ? { ...state, pending: state.pending.filter((id) => id !== action.id) }
        : state;
  }
}
