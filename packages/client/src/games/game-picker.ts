/**
 * The Camp Games picker and its shared round controls (#803, epic #801).
 *
 * Pure: the four games, whether each can be played with what the catalog
 * (camp-game-catalog.ts, #802) holds, and the little state machine every game
 * shares for start, replay, back and exit. Nothing here fetches, writes or
 * mutates the catalog; play never touches the real camp (epic #801).
 *
 * The games themselves plug in through camp-game-modules.ts.
 */

import hideAndSeekArt from "../assets/painted/eye.webp";
import whoAmIArt from "../assets/painted/griffin.webp";
import whatsMissingArt from "../assets/painted/lantern.webp";
import concentrationArt from "../assets/painted/star.webp";

export type CampGameId = "hide-and-seek" | "who-am-i" | "whats-missing" | "concentration";

export interface CampGame {
  id: CampGameId;
  title: string;
  blurb: string;
  art: string;
}

export const CAMP_GAMES: readonly CampGame[] = [
  { id: "hide-and-seek", title: "Hide and Seek", blurb: "Find your friend's hiding spot.", art: hideAndSeekArt },
  { id: "who-am-i", title: "Who Am I?", blurb: "Guess the creature from its clues.", art: whoAmIArt },
  { id: "whats-missing", title: "What's Missing?", blurb: "Spot what left the camp.", art: whatsMissingArt },
  { id: "concentration", title: "Matching Pairs", blurb: "Flip cards and find the twins.", art: concentrationArt },
];

interface PickerEntry {
  id: string;
  name: string;
  art: string | null;
  icon?: string;
}

/** The parts of the #802 catalog the picker reads; `CampGameCatalog` fits it. */
export interface GamePickerCatalog {
  creatures: readonly PickerEntry[];
  settings: readonly PickerEntry[];
  friends: readonly PickerEntry[];
  campPieces: readonly PickerEntry[];
  pictures?: readonly PickerEntry[];
  buddy: PickerEntry | null;
}

export type CampGameReason = "ready" | "needs-discoveries" | "needs-download" | "unfinished";

export interface CampGameAvailability extends CampGame {
  available: boolean;
  reason: CampGameReason;
  /** For the kid. Never names anything they have not found. */
  message: string;
}

export interface GameAvailabilityOptions {
  /**
   * The games that are built: their ids, or `{ id: true }`. Left out, every
   * game counts as built, except in production, where none does.
   */
  finished?: readonly string[] | Readonly<Record<string, boolean | undefined>>;
  /** A production build: unbuilt games are left out altogether. */
  production?: boolean;
  /** No signal. */
  offline?: boolean;
  /** `false` for a game whose pieces are not saved on this device. */
  downloaded?: Readonly<Record<string, boolean | undefined>>;
}

function distinctPictures(catalog: GamePickerCatalog): number {
  const pool = catalog.pictures?.length ? catalog.pictures : [...catalog.creatures, ...catalog.friends];
  return new Set(pool.map((e) => e.art ?? (e.icon ? `icon:${e.icon}` : null)).filter((p) => p !== null)).size;
}

/** What each game needs found before it can be played, and how to say so. */
const NEEDS: Record<CampGameId, { met: (catalog: GamePickerCatalog) => boolean; message: string }> = {
  "hide-and-seek": {
    met: (c) => c.settings.length >= 1 && c.friends.length >= 1,
    message: "Visit a place and make a friend on your adventures. Then you can play!",
  },
  "who-am-i": {
    met: (c) => c.creatures.length >= 2,
    message: "Meet two creatures on your adventures. Then you can play!",
  },
  "whats-missing": {
    met: (c) => c.campPieces.length >= 1,
    message: "Get something new for your camp. Then you can play!",
  },
  concentration: {
    met: (c) => distinctPictures(c) >= 3,
    message: "Find three different things on your adventures. Then you can play!",
  },
};

export function gameAvailability(catalog: GamePickerCatalog, options: GameAvailabilityOptions = {}): CampGameAvailability[] {
  const { finished, production = false, offline = false, downloaded } = options;
  const isFinished = (id: CampGameId): boolean => {
    if (finished === undefined) return !production;
    return Array.isArray(finished) ? finished.includes(id) : (finished as Readonly<Record<string, boolean>>)[id] === true;
  };
  const result = (game: CampGame, reason: CampGameReason, message: string): CampGameAvailability => ({
    ...game,
    available: reason === "ready",
    reason,
    message,
  });
  return CAMP_GAMES.flatMap((game) => {
    if (!isFinished(game.id)) {
      return production ? [] : [result(game, "unfinished", "We're still building this game. Check back soon!")];
    }
    // Before the discoveries: what is not saved here cannot be counted.
    if (offline && downloaded?.[game.id] === false) {
      return [result(game, "needs-download", "This game isn't saved here yet. Find a signal and try again.")];
    }
    const need = NEEDS[game.id];
    return [need.met(catalog) ? result(game, "ready", "Ready to play!") : result(game, "needs-discoveries", need.message)];
  });
}

/** Whose camp the games are being played from. `crewId` null is the first crew. */
export interface GameShellContext {
  heroId: string | null;
  crewId: string | null;
}

export interface GameShellState {
  screen: "camp" | "picker" | "playing";
  gameId: string | null;
  /** Goes up with every start and replay, so each round is a fresh one. */
  round: number;
  context: GameShellContext;
  /** Actions this round has waiting; emptied whenever the round ends. */
  pending: string[];
  message: string | null;
}

export type GameShellAction =
  | { type: "open-picker" }
  | { type: "start"; availability: Pick<CampGameAvailability, "id" | "available" | "message"> }
  /** The same game again, as a new round. */
  | { type: "replay" }
  /** One step: from a game to the picker, from the picker to camp. */
  | { type: "back" }
  /** Out of the games altogether, back to camp. */
  | { type: "exit" }
  | { type: "crew-changed"; context: GameShellContext }
  | { type: "pending"; id: string }
  | { type: "pending-done"; id: string };

export function initialGameShell(context: GameShellContext = { heroId: null, crewId: null }): GameShellState {
  return { screen: "camp", gameId: null, round: 0, context: { ...context }, pending: [], message: null };
}

/** The state with no round under way, on `screen`. */
function leaveRound(state: GameShellState, screen: "camp" | "picker", message: string | null = null): GameShellState {
  return { ...state, screen, gameId: null, pending: [], message };
}

export function gameShellReduce(state: GameShellState, action: GameShellAction): GameShellState {
  switch (action.type) {
    case "open-picker":
      return state.screen === "camp" ? leaveRound(state, "picker") : state;
    case "start": {
      const { id, available, message } = action.availability;
      // A second tap on the game already going is not a new round.
      if (state.screen === "playing" && state.gameId === id) return state;
      if (!available) return leaveRound(state, "picker", message);
      return { ...state, screen: "playing", gameId: id, round: state.round + 1, pending: [], message: null };
    }
    case "replay":
      return state.screen === "playing" ? { ...state, round: state.round + 1, pending: [], message: null } : state;
    case "back":
      if (state.screen === "playing") return leaveRound(state, "picker");
      return state.screen === "picker" ? leaveRound(state, "camp") : state;
    case "exit":
      return state.screen === "camp" ? state : leaveRound(state, "camp");
    case "crew-changed": {
      const { heroId, crewId } = action.context;
      if (heroId === state.context.heroId && crewId === state.context.crewId) return state;
      const next = leaveRound(state, state.screen === "camp" ? "camp" : "picker");
      return { ...next, context: { heroId, crewId } };
    }
    case "pending":
      if (state.screen !== "playing" || state.pending.includes(action.id)) return state;
      return { ...state, pending: [...state.pending, action.id] };
    case "pending-done":
      if (!state.pending.includes(action.id)) return state;
      return { ...state, pending: state.pending.filter((id) => id !== action.id) };
  }
}
