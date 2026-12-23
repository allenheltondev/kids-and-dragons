/**
 * The Camp Games picker as the child sees it (#803): a Games entry in Camp,
 * four illustrated choices, and the shared round controls (play, play again,
 * back, exit) over the pure shell in game-picker.ts.
 *
 * The component owns the shell reducer and reads everything else from props,
 * so a test can drive it with a fixture catalog and a sample finished game.
 * The catalog and the availability options come from the camp pane, which
 * builds the catalog from the saved book (#802) and loads the field guide
 * content only once the picker is first opened.
 *
 * Unavailable games are shown with their kid-friendly message instead of a
 * play button; in production an unfinished game is not listed at all, and
 * when no game is listed the Games entry itself stays hidden. Normal camp
 * editing above this section is untouched, outside play and during it.
 */

import { useEffect, useId, useReducer } from "react";
import type { ReactElement } from "react";
import { Icon } from "../screens/icons";
import {
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type GameAvailabilityCatalog,
  type GameAvailabilityOptions,
  type GameShellContext,
  type GameShellScreen,
} from "./game-picker";
import "./CampGames.css";

export interface CampGamesProps {
  /** The #802 catalog shape: the pools the games may deal from. */
  catalog: GameAvailabilityCatalog;
  /** The book context to return to: whose book, which crew's camp. */
  context: GameShellContext;
  /** Availability options (finished games, production, offline, downloads). */
  options?: GameAvailabilityOptions;
  /** Called with the shell's screen whenever it changes. */
  onScreen?: (screen: GameShellScreen) => void;
}

export function CampGames({ catalog, context, options, onScreen }: CampGamesProps): ReactElement | null {
  const base = useId();
  const [state, dispatch] = useReducer(gameShellReduce, context, initialGameShell);
  const availability = gameAvailability(catalog, options);
  const game = availability.find((g) => g.id === state.gameId) ?? null;

  // The book context moved under the shell (another hero or crew): follow it,
  // and a round in flight returns to the picker with the new context.
  useEffect(() => {
    if (state.context.heroId !== context.heroId || state.context.crewId !== context.crewId) {
      dispatch({ type: "crew-changed", context });
    }
  }, [context, state.context]);

  useEffect(() => {
    onScreen?.(state.screen);
  }, [state.screen, onScreen]);

  if (state.screen === "camp") {
    // Nothing listed (production, no finished game): no Games entry at all.
    if (availability.length === 0) return null;
    return (
      <section className="camp-games" aria-labelledby={`${base}-title`} data-testid="camp-games">
        <h2 className="camp-games__title" id={`${base}-title`}>
          <Icon name="shuffle" />
          <span>Games</span>
        </h2>
        <button
          type="button"
          className="camp-games__open kad-tap kad-focusable"
          onClick={() => dispatch({ type: "open-picker" })}
        >
          <Icon name="forward" />
          <span>Choose a camp game</span>
        </button>
      </section>
    );
  }

  if (state.screen === "picker") {
    return (
      <section className="camp-games" aria-labelledby={`${base}-title`} data-testid="camp-games-picker">
        <h2 className="camp-games__title" id={`${base}-title`}>
          <Icon name="shuffle" />
          <span>Camp Games</span>
        </h2>
        <button
          type="button"
          className="camp-games__back kad-tap kad-focusable"
          onClick={() => dispatch({ type: "back" })}
        >
          <Icon name="back" />
          <span>Back to camp</span>
        </button>
        {state.message ? (
          <p className="camp-games__message" role="status">
            {state.message}
          </p>
        ) : null}
        <ul className="camp-games__list">
          {availability.map((g) => (
            <li key={g.id} className="camp-games__game" data-game={g.id}>
              <img className="camp-games__art" src={g.art} alt="" />
              <h3 className="camp-games__game-title">{g.title}</h3>
              <p className="camp-games__blurb">{g.blurb}</p>
              {g.available ? (
                <button
                  type="button"
                  className="camp-games__play kad-tap kad-focusable"
                  onClick={() => dispatch({ type: "start", availability: g })}
                >
                  {`Play ${g.title}`}
                </button>
              ) : (
                <p className="camp-games__why">{g.message}</p>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="camp-games" aria-labelledby={`${base}-title`} data-testid="camp-games-playing">
      <h2 className="camp-games__title" id={`${base}-title`}>
        <Icon name="shuffle" />
        <span>{game ? game.title : "Camp game"}</span>
      </h2>
      {game ? <img className="camp-games__art" src={game.art} alt="" /> : null}
      <p className="camp-games__round">{`Round ${state.round}`}</p>
      {state.pending.length > 0 ? (
        <p className="camp-games__message" role="status">
          {`${state.pending.length} move${state.pending.length === 1 ? "" : "s"} still coming back…`}
        </p>
      ) : null}
      <div className="camp-games__controls">
        <button
          type="button"
          className="camp-games__play kad-tap kad-focusable"
          onClick={() => dispatch({ type: "replay" })}
        >
          Play again
        </button>
        <button
          type="button"
          className="camp-games__back kad-tap kad-focusable"
          onClick={() => dispatch({ type: "back" })}
        >
          <Icon name="back" />
          <span>Back to games</span>
        </button>
        <button
          type="button"
          className="camp-games__back kad-tap kad-focusable"
          onClick={() => dispatch({ type: "exit" })}
        >
          <Icon name="close" />
          <span>Exit to camp</span>
        </button>
      </div>
    </section>
  );
}
