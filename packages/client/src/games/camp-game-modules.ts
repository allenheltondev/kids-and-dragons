/**
 * How a Camp Game plugs into the shared shell (#803; screens/CampGames.tsx).
 *
 * A game is finished when it is registered here. Until then the picker shows it
 * as still being made in development and leaves it out of a production build.
 * The shell owns the picker, start, replay, exit and Back; a game only draws
 * one round, from the catalog it is handed.
 *
 *   - **Availability**: what a game needs from the book is `gameAvailability`
 *     (game-picker.ts). A game with things of its own to save for offline play
 *     also says whether they are on this phone (`downloaded`).
 *   - **Start and replay**: each one mounts `Round` afresh, so its own state
 *     starts over.
 *   - **Exit**: `exit` leaves for Camp.
 *   - **Pending actions**: a round schedules anything delayed with `later`,
 *     never `setTimeout`, so a replay, Back, exit or change of crew cancels it.
 */

import type { ComponentType } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameId, GameContext } from "./game-picker";

export interface CampGameRoundProps {
  catalog: CampGameCatalog;
  context: GameContext;
  round: number;
  /** Deal this game again. */
  replay: () => void;
  /** Leave the games for Camp. */
  exit: () => void;
  /** Run `action` after `ms` unless the round ends first; returns a way to cancel it. */
  later: (action: () => void, ms: number) => () => void;
}

export interface CampGameModule {
  Round: ComponentType<CampGameRoundProps>;
  /** Whether what this game draws is saved on this phone; asked with no signal. Left out: nothing extra to save. */
  downloaded?: (catalog: CampGameCatalog) => Promise<boolean>;
}

export type CampGameModules = Partial<Record<CampGameId, CampGameModule>>;

/** The games that are built. Each game's issue adds its own line. */
export const CAMP_GAME_MODULES: CampGameModules = {};
