/**
 * Games, from Camp in the adventure book (#803, epic #801).
 *
 * A "Games" button opens four illustrated choices; one starts a round through
 * the shared shell (games/game-picker.ts). Back goes round to choices to camp,
 * on the same crew and hero. Outside play the rest of Camp stays editable:
 * this only takes the page while a child is in the picker or a round.
 *
 * A game supplies its round with `renderGame`; until one lands, a started game
 * shows a short "coming soon" round with replay and exit.
 */

import { useEffect, useMemo, useReducer, useRef } from "react";
import type { ReactElement, ReactNode } from "react";
import { Icon } from "./icons";
import {
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type CampGameId,
  type GameAvailabilityOptions,
  type GameCatalogLike,
  type GameShellContext,
} from "../games/game-picker";
import "./CampGames.css";

export interface CampGameRoundProps {
  gameId: CampGameId;
  round: number;
  context: GameShellContext;
  /** Register a round action (a timer, a reveal) that every way out of the round clears. */
  addPending: (id: string) => void;
  donePending: (id: string) => void;
  replay: () => void;
  exit: () => void;
}

export interface CampGamesProps {
  catalog: GameCatalogLike;
  context: GameShellContext;
  options?: GameAvailabilityOptions;
  renderGame?: (props: CampGameRoundProps) => ReactNode;
  /** Called when a round leaves, so a game can cancel its timers. */
  onCleanup?: (pending: readonly string[]) => void;
  /** Called when the picker or a round opens or closes, so Camp can step aside. */
  onOpenChange?: (open: boolean) => void;
}

export function CampGames({ catalog, context, options, renderGame, onCleanup, onOpenChange }: CampGamesProps): ReactElement | null {
  const [state, dispatch] = useReducer(gameShellReduce, context, initialGameShell);
  const games = useMemo(() => gameAvailability(catalog, options), [catalog, options]);
  const lastContext = useRef(context);
  const cleanup = useRef(onCleanup);
  cleanup.current = onCleanup;
  const pending = useRef(state.pending);
  pending.current = state.pending;

  useEffect(() => {
    if (lastContext.current.heroId === context.heroId && lastContext.current.crewId === context.crewId) return;
    lastContext.current = context;
    if (pending.current.length > 0) cleanup.current?.(pending.current);
    dispatch({ type: "crew-changed", context });
  }, [context]);

  useEffect(() => {
    onOpenChange?.(state.screen !== "camp");
  }, [state.screen, onOpenChange]);

  useEffect(() => () => cleanup.current?.(pending.current), []);

  const leave = (action: "back" | "exit" | "replay"): void => {
    if (pending.current.length > 0) cleanup.current?.(pending.current);
    dispatch({ type: action });
  };

  if (games.length === 0) return null;

  if (state.screen === "camp") {
    return (
      <div className="camp-games__entry">
        <button type="button" className="camp-games__open kad-tap kad-focusable" onClick={() => dispatch({ type: "open-picker" })}>
          <Icon name="star" />
          <span>Games</span>
        </button>
      </div>
    );
  }

  if (state.screen === "playing" && state.gameId) {
    const game = games.find((g) => g.id === state.gameId);
    return (
      <section className="camp-games" aria-label={game?.title ?? "Game"} data-testid="camp-games-round">
        <header className="camp-games__bar">
          <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={() => leave("back")}>
            Back to games
          </button>
          <h2 className="camp-games__title">{game?.title}</h2>
        </header>
        {renderGame ? (
          renderGame({
            gameId: state.gameId,
            round: state.round,
            context: state.context,
            addPending: (id) => dispatch({ type: "pending", id }),
            donePending: (id) => dispatch({ type: "pending-done", id }),
            replay: () => leave("replay"),
            exit: () => leave("exit"),
          })
        ) : (
          <p className="camp-games__soon">This game is on its way. Come back soon!</p>
        )}
        <div className="camp-games__actions">
          <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={() => leave("replay")}>
            Play again
          </button>
          <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={() => leave("exit")}>
            Back to camp
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="camp-games" aria-labelledby="camp-games-title" data-testid="camp-games-picker">
      <header className="camp-games__bar">
        <button type="button" className="camp-games__button kad-tap kad-focusable" onClick={() => leave("back")}>
          Back to camp
        </button>
        <h2 className="camp-games__title" id="camp-games-title">Games</h2>
      </header>
      {state.message ? (
        <p className="camp-games__message" role="status" data-testid="camp-games-message">
          {state.message}
        </p>
      ) : null}
      <ul className="camp-games__list">
        {games.map((game) => (
          <li key={game.id}>
            <button
              type="button"
              className={`camp-games__card kad-tap kad-focusable${game.available ? "" : " is-unavailable"}`}
              aria-disabled={game.available ? undefined : true}
              aria-label={game.available ? `Play ${game.title}` : `${game.title}. ${game.message}`}
              onClick={() => dispatch({ type: "start", availability: games, gameId: game.id })}
            >
              <span className="camp-games__art" aria-hidden="true">
                <Icon name={game.art} size="2.4em" />
              </span>
              <span className="camp-games__name">{game.title}</span>
              <span className="camp-games__blurb">{game.blurb}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
