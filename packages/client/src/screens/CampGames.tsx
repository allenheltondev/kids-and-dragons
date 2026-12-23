/**
 * "Games" in the Camp tray of the adventure book (#803, epic #801; docs/camp.md
 * §7): a child opens the camp games from Camp in /journal, sees the four
 * illustrated choices, and returns to the same book context.
 *
 * The panel is the shell of games/game-picker.ts driven by a reducer: the
 * picker lists every game `gameAvailability` returns for the #802 catalog of
 * the open book, each with its painted art, its title and its blurb; a game
 * that cannot start says why in kid-friendly words (missing discoveries, a
 * download still to finish, a game still being built), and unfinished games
 * are hidden altogether in production. Nothing here edits the camp: play never
 * writes to the book, and the camp's own editing (her kit, her buddy, the
 * friends) stays on the page below, outside play as in play.
 *
 * No camp game is finished yet — this issue lands the shell first — so
 * `FINISHED_GAMES` is empty: in development the four choices show with their
 * kind "still being built" words, and in production they are hidden (and the
 * Games entry with them). Each game's own issue adds its id here as it lands.
 */

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import {
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type GameAvailability,
  type GameAvailabilityCatalog,
  type GameAvailabilityOptions,
} from "../games/game-picker";
import { campGameCatalog } from "../games/camp-game-catalog";
import { loadFieldGuide } from "./content";
import { Icon } from "./icons";
import "./CampGames.css";

/**
 * The camp games with a real screen behind them. Empty until the first game
 * issue lands; unfinished games are hidden in production and shown with a
 * kind word in development.
 */
const FINISHED_GAMES: string[] = [];

export interface CampGamesProps {
  journal: JournalResponse;
  /** The hero the book has open, and the crew whose camp is open. */
  heroId: string;
  crewId: string | null;
  /** Test seam: a ready-made catalog instead of one built from the book. */
  catalog?: GameAvailabilityCatalog;
  /** Test seam: availability options instead of the real ones. */
  options?: GameAvailabilityOptions;
}

/** The real availability options: unfinished games hidden in the production build. */
function realOptions(): GameAvailabilityOptions {
  return {
    finished: FINISHED_GAMES,
    production: import.meta.env.PROD,
    offline: typeof navigator !== "undefined" && !navigator.onLine,
  };
}

/** A game's painted art, with the camp's own icon when the painting is missing. */
function GameArt({ game }: { game: GameAvailability }): ReactElement {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="camp-games__art camp-games__art--fallback" aria-hidden="true">
      <Icon name="play" size="2.4em" />
    </span>
  ) : (
    <img className="camp-games__art" src={game.art} alt="" aria-hidden="true" onError={() => setFailed(true)} />
  );
}

export default function CampGames({ journal, heroId, crewId, catalog: given, options }: CampGamesProps): ReactElement | null {
  const context = useMemo(() => ({ heroId, crewId }), [heroId, crewId]);
  const [shell, dispatch] = useReducer(gameShellReduce, context, initialGameShell);
  // The book context changed under the shell (another hero or crew opened):
  // the shell follows, returning a mid-round game to the picker.
  const previous = useRef(context);
  useEffect(() => {
    if (previous.current.heroId === heroId && previous.current.crewId === crewId) return;
    previous.current = context;
    dispatch({ type: "crew-changed", context });
  }, [heroId, crewId, context]);

  const [guide, setGuide] = useState<FieldGuide | null>(null);
  // The field guide names and pictures the household's finds; without it (no
  // signal yet) those pools read empty, as the #802 catalog rules say. It is
  // asked for only once the picker is open: the Camp page itself fetches
  // nothing, seated at a live game above all (book-table-panes.test.tsx).
  const open = shell.screen !== "camp";
  useEffect(() => {
    if (given || !open) return;
    let live = true;
    loadFieldGuide().then(
      (loaded) => {
        if (live) setGuide(loaded);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [given, open]);

  const catalog = useMemo<GameAvailabilityCatalog>(
    () => given ?? campGameCatalog(journal, { fieldGuide: guide, heroId, crewId }),
    [given, journal, guide, heroId, crewId],
  );
  const games = useMemo(() => gameAvailability(catalog, options ?? realOptions()), [catalog, options]);

  // No game to show (every one unfinished, in production): no Games entry.
  if (games.length === 0 && shell.screen === "camp") return null;

  if (shell.screen === "playing") {
    const game = games.find((g) => g.id === shell.gameId) ?? null;
    return (
      <section className="camp-games" aria-label={game ? game.title : "Camp games"} data-testid="camp-games-playing">
        <h2 className="camp-games__title">{game ? game.title : "Camp games"}</h2>
        <p className="camp-games__round" data-testid="camp-games-round">
          Round {shell.round}
        </p>
        {/* The game's own screen mounts here when its issue lands. */}
        <div className="camp-games__stage" data-testid="camp-games-stage" />
        <div className="camp-games__controls">
          <button
            type="button"
            className="camp-games__button kad-tap kad-focusable"
            aria-label={game ? `Play ${game.title} again` : "Play again"}
            onClick={() => dispatch({ type: "replay" })}
          >
            Play again
          </button>
          <button
            type="button"
            className="camp-games__button kad-tap kad-focusable"
            aria-label="Back to the game picker"
            onClick={() => dispatch({ type: "back" })}
          >
            Back
          </button>
          <button
            type="button"
            className="camp-games__button kad-tap kad-focusable"
            aria-label="Exit games to camp"
            onClick={() => dispatch({ type: "exit" })}
          >
            Exit games
          </button>
        </div>
      </section>
    );
  }

  if (shell.screen === "picker") {
    return (
      <section className="camp-games" aria-label="Camp games" data-testid="camp-games-picker">
        <h2 className="camp-games__title">Camp games</h2>
        {shell.message ? (
          <p className="camp-games__message" role="status" data-testid="camp-games-message">
            {shell.message}
          </p>
        ) : null}
        <ul className="camp-games__list">
          {games.map((game) => (
            <li key={game.id}>
              <button
                type="button"
                className="camp-games__game kad-tap kad-focusable"
                aria-label={game.available ? `Play ${game.title}` : `${game.title}: ${game.message}`}
                data-game={game.id}
                onClick={() => dispatch({ type: "start", availability: game })}
              >
                <GameArt game={game} />
                <span className="camp-games__game-title">{game.title}</span>
                <span className="camp-games__blurb">{game.blurb}</span>
                {!game.available ? <span className="camp-games__note">{game.message}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        <div className="camp-games__controls">
          <button
            type="button"
            className="camp-games__button kad-tap kad-focusable"
            aria-label="Back to camp"
            onClick={() => dispatch({ type: "back" })}
          >
            Back to camp
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="camp-games" aria-label="Camp games" data-testid="camp-games">
      <button
        type="button"
        className="camp-games__button camp-games__open kad-tap kad-focusable"
        aria-label="Open camp games"
        onClick={() => dispatch({ type: "open-picker" })}
      >
        <Icon name="play" />
        <span>Games</span>
      </button>
    </section>
  );
}
