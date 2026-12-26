/**
 * Games, from Camp in the adventure book (#803, epic #801): the picker, and the
 * round controls every game shares. The rules of moving between them are
 * games/game-picker.ts; a game plugs in through games/camp-game-modules.ts.
 *
 * Camp itself is the `children`: it is drawn, editing and all, whenever no game
 * screen is open, and is given the way in. Which hero and crew are open stays
 * with Camp, so coming back finds the same book. Nothing here writes anything.
 */

import { Suspense, useCallback, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { Dispatch, ReactElement, ReactNode, RefObject } from "react";
import type { FieldGuide, JournalResponse } from "@kad/shared";
import { campGameCatalog, type CampGameCatalog } from "../games/camp-game-catalog";
import { CAMP_GAME_MODULES, type CampGameModule, type CampGameModules } from "../games/camp-game-modules";
import {
  CAMP_GAMES,
  gameAvailability,
  gameShellReduce,
  initialGameShell,
  type CampGameAvailability,
  type GameShellAction,
  type GameShellState,
} from "../games/game-picker";
import { DETAIL_STEP, useBackStep } from "../store/back-steps";
import { useItems } from "../store";
import { Button } from "../ui/Button";
import { ChunkBoundary } from "../ui/ChunkBoundary";
import { Spinner } from "../ui/Spinner";
import { loadFieldGuide, useEnsureContent } from "./content";
import { Icon } from "./icons";
import "./CampGames.css";

export interface CampGamesProps {
  journal: JournalResponse;
  heroId: string;
  crewId: string | null;
  /** The book has no signal: it is last time's copy. */
  saved: boolean;
  /** Camp. `entry` is the Games button, or null when there is no game to list. */
  children: (entry: ReactNode) => ReactNode;
  /** The built games; a test brings its own. */
  modules?: CampGameModules;
  production?: boolean;
}

function watchSignal(changed: () => void): () => void {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
}

export function CampGames({
  journal,
  heroId,
  crewId,
  saved,
  children,
  modules = CAMP_GAME_MODULES,
  production = import.meta.env.PROD,
}: CampGamesProps): ReactElement {
  const [shell, dispatch] = useReducer(gameShellReduce, { heroId, crewId }, initialGameShell);
  useLayoutEffect(() => dispatch({ type: "crew-changed", context: { heroId, crewId } }), [heroId, crewId]);
  // The corner's back button takes one step, before it leaves the Camp pane.
  useBackStep(shell.screen === "camp" ? null : () => (dispatch({ type: "back" }), true), DETAIL_STEP);

  // Back at camp, the focus returns to the button that was used to leave it.
  const entry = useRef<HTMLButtonElement | null>(null);
  const left = useRef(false);
  useEffect(() => {
    if (shell.screen !== "camp") left.current = true;
    else if (left.current) {
      left.current = false;
      entry.current?.focus();
    }
  }, [shell.screen]);

  if (shell.screen === "camp") {
    const listed = !production || CAMP_GAMES.some((game) => modules[game.id]);
    return (
      <>
        {children(
          listed ? (
            <button ref={entry} type="button" className="camp-games__entry kad-tap kad-focusable" onClick={() => dispatch({ type: "open-picker" })}>
              <Icon name="star" />
              <span>Games</span>
            </button>
          ) : null,
        )}
      </>
    );
  }
  return (
    <GameScreens
      journal={journal}
      heroId={heroId}
      crewId={crewId}
      saved={saved}
      modules={modules}
      production={production}
      shell={shell}
      dispatch={dispatch}
    />
  );
}

/** The picker and the game under way. Mounted only while one of them is open. */
function GameScreens({
  journal,
  heroId,
  crewId,
  saved,
  modules,
  production,
  shell,
  dispatch,
}: Omit<CampGamesProps, "children" | "modules" | "production"> & {
  modules: CampGameModules;
  production: boolean;
  shell: GameShellState;
  dispatch: Dispatch<GameShellAction>;
}): ReactElement {
  useEnsureContent();
  const items = useItems();
  const online = useSyncExternalStore(watchSignal, () => navigator.onLine, () => true);
  const [guide, setGuide] = useState<FieldGuide | "loading" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setGuide("loading");
    loadFieldGuide().then(
      (found) => live && setGuide(found),
      () => live && setGuide("failed"),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => heading.current?.focus(), [shell.screen, guide === "loading"]);

  if (guide === "loading") {
    return (
      <div className="camp-games__busy" role="status">
        <Spinner />
        <span>Getting the games ready…</span>
      </div>
    );
  }

  const failed = guide === "failed";
  const catalog = campGameCatalog(journal, { heroId, crewId, fieldGuide: failed ? null : guide, items });
  // With no guide the finds cannot be counted: that is a download, not a discovery.
  const games = gameAvailability(catalog, {
    finished: CAMP_GAMES.filter((game) => modules[game.id]).map((game) => game.id),
    production,
    offline: failed || saved || !online,
    downloaded: Object.fromEntries(CAMP_GAMES.map((game) => [game.id, !failed && (modules[game.id]?.downloaded?.(catalog) ?? true)])),
  });

  const playing = shell.screen === "playing" ? games.find((game) => game.id === shell.gameId) : undefined;
  const module = playing ? modules[playing.id] : undefined;
  if (playing && module) {
    return (
      <section className="camp-games" aria-label={playing.title}>
        <Heading headingRef={heading}>{playing.title}</Heading>
        <div className="camp-games__controls">
          <Button variant="secondary" icon={<Icon name="back" />} onClick={() => dispatch({ type: "back" })}>
            All games
          </Button>
          <Button variant="secondary" icon={<Icon name="play" />} onClick={() => dispatch({ type: "replay" })}>
            Play again
          </Button>
          <Button variant="secondary" icon={<Icon name="rest" />} onClick={() => dispatch({ type: "exit" })}>
            Back to camp
          </Button>
        </div>
        <ChunkBoundary key={playing.id} inline message="This game couldn’t open.">
          <Round key={shell.round} module={module} catalog={catalog} round={shell.round} dispatch={dispatch} />
        </ChunkBoundary>
      </section>
    );
  }

  return (
    <section className="camp-games" aria-label="Games">
      <Heading headingRef={heading}>Games</Heading>
      <div className="camp-games__controls">
        <Button variant="secondary" icon={<Icon name="rest" />} onClick={() => dispatch({ type: "back" })}>
          Back to camp
        </Button>
        {failed ? (
          <Button variant="secondary" icon={<Icon name="forward" />} onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        ) : null}
      </div>
      <p className="camp-games__said" role="status">{shell.message ?? ""}</p>
      <ul className="camp-games__list">
        {games.map((game) => (
          <li key={game.id}>
            <GameChoice game={game} onPick={() => dispatch({ type: "start", availability: game })} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Heading({ children, headingRef }: { children: ReactNode; headingRef: RefObject<HTMLHeadingElement | null> }): ReactElement {
  return (
    <h2 ref={headingRef} className="camp-games__title" tabIndex={-1}>
      {children}
    </h2>
  );
}

/**
 * One illustrated choice, named by its title. A game that cannot be played yet
 * can still be tapped: that says why.
 */
function GameChoice({ game, onPick }: { game: CampGameAvailability; onPick: () => void }): ReactElement {
  const id = useId();
  return (
    <button
      type="button"
      className={`camp-games__choice kad-tap kad-focusable${game.available ? "" : " is-waiting"}`}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-blurb ${id}-why`}
      aria-disabled={!game.available}
      onClick={onPick}
    >
      <img className="camp-games__art" src={game.art} alt="" aria-hidden="true" />
      <span className="camp-games__name" id={`${id}-title`}>{game.title}</span>
      <span id={`${id}-blurb`}>{game.blurb}</span>
      <span className="camp-games__why" id={`${id}-why`}>
        <Icon name={game.available ? "play" : "waiting"} />
        <span>{game.message}</span>
      </span>
    </button>
  );
}

/** One round of a game. Whatever it left waiting is cancelled when it goes. */
function Round({
  module: { Play },
  catalog,
  round,
  dispatch,
}: {
  module: CampGameModule;
  catalog: CampGameCatalog;
  round: number;
  dispatch: Dispatch<GameShellAction>;
}): ReactElement {
  const [dealt] = useState(catalog);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const over = useRef(false);
  const count = useRef(0);
  // A layout effect, so it is ready before a game's own effects call `later`.
  useLayoutEffect(() => {
    over.current = false;
    const waiting = timers.current;
    return () => {
      over.current = true;
      for (const [id, timer] of waiting) {
        clearTimeout(timer);
        dispatch({ type: "pending-done", id });
      }
      waiting.clear();
    };
  }, [dispatch]);
  const later = useCallback(
    (action: () => void, ms: number): void => {
      if (over.current) return;
      const id = `${round}:${count.current++}`;
      dispatch({ type: "pending", id });
      timers.current.set(
        id,
        setTimeout(() => {
          timers.current.delete(id);
          dispatch({ type: "pending-done", id });
          action();
        }, ms),
      );
    },
    [round, dispatch],
  );
  const replay = useCallback(() => dispatch({ type: "replay" }), [dispatch]);
  const exit = useCallback(() => dispatch({ type: "exit" }), [dispatch]);
  // Inside the round, so a game still loading never hides (and so ends) it.
  return (
    <Suspense fallback={<div className="camp-games__busy" role="status"><Spinner /><span>Opening the game…</span></div>}>
      <Play catalog={dealt} round={round} replay={replay} exit={exit} later={later} />
    </Suspense>
  );
}
