/**
 * The shared way a Camp Game plugs into the picker (#803, epic #801).
 *
 * A game is built once it is listed in `CAMP_GAME_MODULES` under its id; until
 * then the picker shows it as unfinished, and a production build leaves it out.
 * What it needs found is declared with the other games in game-picker.ts.
 *
 * The shell (screens/CampGames.tsx) starts a round by mounting `Play`, and ends
 * it by unmounting: on replay, on back or exit, and when the hero or crew
 * changes. So a game keeps its round in its own state, and does anything
 * delayed through `later`, which the shell cancels with the round.
 */

import type { ComponentType } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameId } from "./game-picker";

export interface CampGameRoundProps {
  /** As it was when the round started. */
  catalog: CampGameCatalog;
  round: number;
  /** Start a new round of this game. */
  replay: () => void;
  /** Leave the games and go back to camp. */
  exit: () => void;
  /** Run `action` after `ms`, unless the round has ended by then. */
  later: (action: () => void, ms: number) => void;
}

export interface CampGameModule {
  Play: ComponentType<CampGameRoundProps>;
  /** Whether what the game shows is saved on this device; left out, it is. */
  downloaded?: (catalog: CampGameCatalog) => boolean;
}

export type CampGameModules = Partial<Record<CampGameId, CampGameModule>>;

/** The games that are built. None yet: each arrives with its own issue (#801). */
export const CAMP_GAME_MODULES: CampGameModules = {};
