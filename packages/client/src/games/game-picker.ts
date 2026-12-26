/**
 * The Camp Games picker and the shared round controls (#803, epic #801).
 *
 * Pure: which of the four games may be shown and played (`gameAvailability`,
 * read off the spoiler-safe catalog of #802, camp-game-catalog.ts), and where
 * a child is between Camp, the picker and a round (`gameShellReduce`). Nothing
 * here fetches, writes or mutates what it is given: play never edits the real
 * camp. The screens are CampGames.tsx; what a game brings to them is
 * camp-game.ts.
 */

import concentrationArt from "../assets/games/concentration.svg";
import hideAndSeekArt from "../assets/games/hide-and-seek.svg";
import whatsMissingArt from "../assets/games/whats-missing.svg";
import whoAmIArt from "../assets/games/who-am-i.svg";

export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export interface CampGameInfo {
  id: CampGameId;
  title: string;
  blurb: string;
  /** The picture on the game's card. */
  art: string;
}

export const CAMP_GAMES: readonly CampGameInfo[] = [
  { id: "hide-and-seek", title: "Hide and Seek", blurb: "Find a friend who is hiding.", art: hideAndSeekArt },
  { id: "who-am-i", title: "Who Am I?", blurb: "Guess the creature from its clues.", art: whoAmIArt },
  { id: "whats-missing", title: "What's Missing?", blurb: "Spot what left the camp.", art: whatsMissingArt },
  { id: "concentration", title: "Concentration", blurb: "Flip cards and find the pairs.", art: concentrationArt },
];

/** One thing in a catalog, as far as availability reads it. */
export interface GameCatalogEntry {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

/** The part of the #802 catalog (`CampGameCatalog`) that availability reads. */
export interface GameCatalogShape {
  creatures: readonly GameCatalogEntry[];
  settings: readonly GameCatalogEntry[];
  friends: readonly GameCatalogEntry[];
  campPieces: readonly GameCatalogEntry[];
  pictures?: readonly GameCatalogEntry[];
  buddy: GameCatalogEntry | null;
}

export type GameReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface GameAvailability extends CampGameInfo {
  available: boolean;
  reason: GameReason;
  /** Kid-friendly words for the card. Never names anything from the catalog. */
  message: string;
}

export interface GameAvailabilityOptions {
  /** Ids of the games that are built. Omitted: every game is taken as built. */
  finished?: readonly string[];
  /** A production build: unfinished games are left out altogether. */
  production?: boolean;
  offline?: boolean;
  /** `false` for a game whose files are not on this device; only matters offline. */
  downloaded?: Readonly<Partial<Record<CampGameId, boolean>>>;
}

const distinct = (values: readonly string[]): number => new Set(values).size;
const count = (entries: readonly GameCatalogEntry[]): number => distinct(entries.map((e) => e.id));

/** Different pictures a matching game could deal: two names for one image are one picture. */
function pictureCount(catalog: GameCatalogShape): number {
  const pool = catalog.pictures?.length ? catalog.pictures : [...catalog.creatures, ...catalog.friends];
  return distinct(pool.flatMap((e) => e.art ?? (e.icon ? `icon:${e.icon}` : [])));
}

/** What each game needs from the household's adventures, and how to say so. */
const NEEDS: Record<CampGameId, { met: (catalog: GameCatalogShape) => boolean; message: string }> = {
  "hide-and-seek": {
    met: (c) => count(c.settings) >= 1 && count(c.friends) >= 1,
    message: "Visit a place and make a friend on your adventures, then come back to play!",
  },
  "who-am-i": {
    met: (c) => count(c.creatures) >= 2,
    message: "Meet two creatures on your adventures, then come back to play!",
  },
  "whats-missing": {
    met: (c) => count(c.campPieces) >= 1,
    message: "Get something for your camp on an adventure, then come back to play!",
  },
  concentration: {
    met: (c) => pictureCount(c) >= 3,
    message: "Find three different things on your adventures, then come back to play!",
  },
};

const READY = "Ready to play!";
const NEEDS_DOWNLOAD = "This game is not on this device yet. Ask a grown-up to get online, then try again.";
const UNFINISHED = "We are still building this game. Come back soon!";

/**
 * Each game, in the picker's order, with whether it can be played. An unbuilt
 * game says so; then a missing download, since without the files there may be
 * nothing to count; then what is still to be discovered.
 */
export function gameAvailability(catalog: GameCatalogShape, options: GameAvailabilityOptions = {}): GameAvailability[] {
  return CAMP_GAMES.flatMap((game): GameAvailability[] => {
    const as = (reason: GameReason, message: string): GameAvailability[] => [
      { ...game, available: reason === "ready", reason, message },
    ];
    if (options.finished && !options.finished.includes(game.id)) {
      return options.production ? [] : as("unfinished", UNFINISHED);
    }
    if (options.offline && options.downloaded?.[game.id] === false) return as("needs-download", NEEDS_DOWNLOAD);
    const need = NEEDS[game.id];
    return need.met(catalog) ? as("ready", READY) : as("needs-discoveries", need.message);
  });
}

/** Whose book the games are played from: the camp a child came from, and goes back to. */
export interface GameContext {
  heroId: string | null;
  crewId: string | null;
}

export interface GameShellState {
  screen: "camp" | "picker" | "playing";
  gameId: CampGameId | null;
  /** Counts every round started, so nothing from an earlier round can pass for this one's. */
  round: number;
  context: GameContext;
  /** Ids of the round's delayed actions that have not happened yet. */
  pending: string[];
  /** Why the game just asked for cannot be played. */
  message: string | null;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: Pick<GameAvailability, "id" | "available" | "message"> }
  | { type: "replay" }
  | { type: "back" }
  | { type: "exit" }
  | { type: "crew-changed"; context: GameContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

export function initialGameShell(context: GameContext = { heroId: null, crewId: null }): GameShellState {
  return { screen: "camp", gameId: null, round: 0, context: { ...context }, pending: [], message: null };
}

/** Leave whatever round is on: its pending actions go with it. */
function leave(state: GameShellState, screen: "camp" | "picker"): GameShellState {
  return { ...state, screen, gameId: null, pending: [], message: null };
}

export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "camp" ? leave(state, "picker") : state;
    case "start": {
      const { id, available, message } = action.availability;
      // A second tap on the game being played changes nothing.
      if (state.screen === "playing" && (state.gameId === id || !available)) return state;
      if (!available) return { ...leave(state, "picker"), message };
      return { ...state, screen: "playing", gameId: id, round: state.round + 1, pending: [], message: null };
    }
    case "replay":
      return state.screen === "playing" ? { ...state, round: state.round + 1, pending: [], message: null } : state;
    case "back":
      if (state.screen === "camp") return state;
      return leave(state, state.screen === "playing" ? "picker" : "camp");
    case "exit":
      return state.screen === "camp" ? state : leave(state, "camp");
    case "crew-changed": {
      const { heroId, crewId } = action.context;
      if (heroId === state.context.heroId && crewId === state.context.crewId) return state;
      const next = { ...state, context: { heroId, crewId }, pending: [], message: null };
      return state.screen === "playing" ? leave(next, "picker") : next;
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
