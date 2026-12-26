/**
 * What a Camp Game brings to the shared shell (#803, epic #801).
 *
 * A game declares itself by adding a `CampGame` to `CAMP_GAME_MODULES`; until
 * it does, it is unfinished (shown as such in development, left out in
 * production). Its title, picture and what it needs to be available are its
 * entry in game-picker.ts. The shell (CampGames.tsx) starts it, and hands a
 * round the ways to replay and exit.
 */

import type { ComponentType } from "react";
import type { CampGameCatalog } from "./camp-game-catalog";
import type { CampGameId } from "./game-picker";

export interface CampGameRoundProps {
  /** What this hero and crew may see. Read only: a game never edits the camp. */
  catalog: CampGameCatalog;
  /** This round's number. A replay is a new round, mounted afresh. */
  round: number;
  /**
   * Do something after a pause (turn a card back, reveal a clue). Use this
   * rather than `setTimeout`: the shell drops it when the round is replayed or
   * left, or the crew changes.
   */
  later: (action: () => void, ms: number) => void;
  replay: () => void;
  /** Leave the games and go back to Camp. */
  exit: () => void;
}

export interface CampGame {
  id: CampGameId;
  Play: ComponentType<CampGameRoundProps>;
}

/** The finished games. Each game's own change adds itself here. */
export const CAMP_GAME_MODULES: readonly CampGame[] = [];
